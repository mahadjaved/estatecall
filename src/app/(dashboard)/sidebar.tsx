'use client'

/**
 * Dashboard navigation.
 *
 * Built on the shadcn Sidebar primitives in `@/components/ui/sidebar`. Three
 * things are preserved deliberately from the previous hand-rolled version:
 *
 *  - the panel floats (inset margin, rounded, bordered, no shadow),
 *  - the scroll fades at the top and bottom of the link list,
 *  - the collapse control stays in the header next to the brand, and collapsed
 *    state still round-trips through `estatecall_sidebar_collapsed` +
 *    `estatecall:sidebar-preference` so the header and content column follow.
 */

import { useState, useEffect, useCallback } from 'react'
import { DashboardLink, useDashboardNavigation } from '@/components/dashboard-navigation-progress'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import {
  Bot,
  Settings,
  LogOut,
  Menu,
  Globe,
  PanelLeftClose,
  MoreVertical,
  Sun,
  Moon,
  ChevronRight,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { getAccessibleBusiness } from '@/lib/business/access'
import type { User as SupabaseUser } from '@supabase/supabase-js'
import { useTheme } from 'next-themes'
import { cn } from '@/lib/utils'
import { useBusinessAccess } from '@/hooks/use-business-access'
import { useWebsiteEnabled } from '@/hooks/use-website-enabled'
import { useUnreadNotifications } from '@/hooks/use-unread-notifications'
import { useStickySidebar } from '@/hooks/use-sticky-sidebar'
import { useDockMode } from '@/hooks/use-dock-mode'
import { saveDashboardPreference } from '@/components/dashboard-preferences-sync'
import {
  getDashboardSections,
  isRouteActive,
  isSubRouteActive,
  type SubNavLink,
} from './navigation'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  useSidebar,
} from '@/components/ui/sidebar'

const STORAGE_KEY = 'estatecall_sidebar_collapsed'

interface DashboardSidebarProps {
  user: SupabaseUser
}

export default function DashboardSidebar({ user }: DashboardSidebarProps) {
  const dockMode = useDockMode()
  if (dockMode) return null
  return <DashboardSidebarProvider user={user} />
}

function DashboardSidebarProvider({ user }: DashboardSidebarProps) {
  const [open, setOpenState] = useState(true)

  useEffect(() => {
    try {
      setOpenState(localStorage.getItem(STORAGE_KEY) !== 'true')
    } catch {
      /* storage blocked — stay expanded */
    }
    const sync = (event: Event) => {
      setOpenState(!(event as CustomEvent<boolean>).detail)
    }
    window.addEventListener('estatecall:sidebar-preference', sync)
    return () => window.removeEventListener('estatecall:sidebar-preference', sync)
  }, [])

  const handleOpenChange = useCallback((next: boolean) => {
    setOpenState(next)
    const collapsed = !next
    try {
      localStorage.setItem(STORAGE_KEY, String(collapsed))
    } catch {
      /* ignore */
    }
    window.dispatchEvent(
      new CustomEvent('estatecall:sidebar-preference', { detail: collapsed })
    )
    saveDashboardPreference({ sidebar_collapsed: collapsed })
  }, [])

  return (
    <SidebarProvider open={open} onOpenChange={handleOpenChange} className="contents">
      <SidebarBody user={user} />
    </SidebarProvider>
  )
}

/** Split out so it can call `useSidebar()` from inside the provider. */
function SidebarBody({ user }: DashboardSidebarProps) {
  const committedPathname = usePathname()
  const committedSearchParams = useSearchParams()
  const { destination, navigate } = useDashboardNavigation()
  const pathname = destination?.pathname ?? committedPathname
  const searchParams = destination?.searchParams ?? committedSearchParams
  const router = useRouter()
  const { can } = useBusinessAccess()
  const { websiteEnabled } = useWebsiteEnabled()
  const { resolvedTheme, setTheme } = useTheme()
  const unreadCount = useUnreadNotifications()
  const sticky = useStickySidebar()
  const [brandName, setBrandName] = useState('')
  const { state, isMobile, setOpen, setOpenMobile } = useSidebar()
  const collapsed = state === 'collapsed'
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})

  const fetchBusinessData = useCallback(async () => {
    try {
      const supabase = createClient()
      const { data: { user: u }, error: authError } = await supabase.auth.getUser()
      if (authError || !u) return
      const business = await getAccessibleBusiness(supabase, u, 'id, name, slug, brand_name')
      if (business) setBrandName(business.brand_name || '')
    } catch {
      /* branding is decorative — fall back to "Dashboard" */
    }
  }, [])

  useEffect(() => {
    fetchBusinessData()
  }, [fetchBusinessData])

  const handleSignOut = async () => {
    const supabase = createClient()
    await supabase.auth.signOut()
    router.push('/login')
    router.refresh()
  }

  const isDark = resolvedTheme === 'dark'
  const setThemeMode = (mode: 'light' | 'dark') => {
    setTheme(mode)
    saveDashboardPreference({ theme: mode })
  }

  const meta = (user.user_metadata ?? {}) as Record<string, unknown>
  const email = user.email || ''
  const avatarUrl = (meta.avatar_url as string | undefined) || ''
  const initials = ((meta.full_name as string | undefined) || email || '?')
    .trim()
    .slice(0, 2)
    .toUpperCase()

  const isActive = useCallback(
    (href: string) => isRouteActive(pathname, href),
    [pathname]
  )

  const isSubActive = useCallback(
    (href: string) => isSubRouteActive(pathname, searchParams, href),
    [pathname, searchParams]
  )

  const isExpanded = useCallback((href: string, hasSub: boolean, subLinks?: SubNavLink[]) => {
    if (!hasSub) return false
    if (expanded[href] !== undefined) return expanded[href]
    if (isActive(href)) return true
    if (subLinks?.some(sl => isSubActive(sl.href))) return true
    return false
  }, [expanded, isActive, isSubActive])

  const toggleExpanded = (href: string) => {
    setExpanded(prev => {
      const currently = prev[href] ?? isActive(href)
      return { ...prev, [href]: !currently }
    })
  }

  const displayName = brandName || 'Dashboard'
  const sections = getDashboardSections(unreadCount)
    .map((section) => ({
      ...section,
      links: section.links
        .filter((link) => can(link.permission))
        .filter((link) => websiteEnabled || link.href !== '/admin/listings'),
    }))
    .filter((section) => section.links.length > 0)

  const userMenuContent = (
    <DropdownMenuContent align="end" className="w-56">
      <div className="flex items-center justify-between px-2 py-1.5">
        <span className="text-sm font-medium">Theme</span>
        <div className="flex overflow-hidden rounded-md border">
          <button
            type="button"
            onClick={() => setThemeMode('light')}
            className={cn(
              'flex items-center gap-1 px-2 py-1 text-xs transition-colors',
              !isDark ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
            )}
          >
            <Sun className="size-3" /> Light
          </button>
          <button
            type="button"
            onClick={() => setThemeMode('dark')}
            className={cn(
              'flex items-center gap-1 border-l px-2 py-1 text-xs transition-colors',
              isDark ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
            )}
          >
            <Moon className="size-3" /> Dark
          </button>
        </div>
      </div>
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => navigate('/admin/settings')}>
        <Settings className="size-4" />
        Settings
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => router.push('/')}>
        <Globe className="size-4" />
        Back to site
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        onClick={handleSignOut}
        className="text-destructive focus:bg-destructive/10 focus:text-destructive"
      >
        <LogOut className="size-4" />
        Log out
      </DropdownMenuItem>
    </DropdownMenuContent>
  )

  const avatarTrigger = (size: string) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Avatar className={cn('cursor-pointer', size)}>
          {avatarUrl ? <AvatarImage src={avatarUrl} alt={email || 'User'} /> : null}
          <AvatarFallback className="text-xs">{initials}</AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      {userMenuContent}
    </DropdownMenu>
  )

  return (
    <>
      {isMobile && (
        <Button
          size="icon"
          data-slot="mobile-sidebar-trigger"
          onClick={() => setOpenMobile(true)}
          className="fixed bottom-6 right-6 z-50 size-12 rounded-full shadow-lg lg:hidden"
          aria-label="Open navigation"
        >
          <Menu className="size-6" />
        </Button>
      )}

      <Sidebar>
        <SidebarHeader>
          {collapsed && !isMobile ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setOpen(true)}
                  className="size-10 cursor-col-resize rounded-xl bg-primary text-primary-foreground hover:bg-primary/90"
                  aria-label="Expand sidebar"
                >
                  <Bot className="size-5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">Expand sidebar</TooltipContent>
            </Tooltip>
          ) : (
            <div className="flex w-full items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary">
                  <Bot className="size-5 text-primary-foreground" />
                </div>
                <span className="truncate text-base font-bold tracking-tight text-foreground">
                  {displayName}
                </span>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => (isMobile ? setOpenMobile(false) : setOpen(false))}
                className="size-9 shrink-0 rounded-xl"
                aria-label={isMobile ? 'Close navigation' : 'Collapse sidebar'}
              >
                <PanelLeftClose className="size-4" />
              </Button>
            </div>
          )}
        </SidebarHeader>

        <SidebarContent className={collapsed ? 'px-2 py-3' : 'px-3 py-3'}>
          <div className="space-y-4">
            {sections.map((section) => (
              <SidebarGroup key={section.label}>
                <SidebarGroupLabel>{section.label}</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {section.links.map((link) => {
                      const Icon = link.icon
                      const active = isActive(link.href)
                      const hasSub = !!link.subLinks && link.subLinks.length > 0
                      const expandedState = isExpanded(link.href, hasSub, link.subLinks)

                      if (hasSub && !collapsed) {
                        return (
                          <SidebarMenuItem key={link.href}>
                            <div
                              className={cn(
                                'group flex w-full items-center rounded-xl text-sm font-medium transition-colors',
                                'overflow-hidden',
                                active
                                  ? 'bg-primary/10 text-primary'
                                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                                sticky
                                  ? active
                                    ? 'bg-primary/10 text-primary'
                                    : 'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                                  : '',
                                sticky ? 'px-2.5 py-1.5 gap-1 text-[13px] rounded-lg' : 'px-3 py-2 gap-2',
                                'focus-visible:ring-2 focus-visible:ring-ring'
                              )}
                            >
                              <DashboardLink
                                href={link.href}
                                onClick={() => setOpenMobile(false)}
                                aria-current={active ? 'page' : undefined}
                                className="flex flex-1 items-center gap-3 min-w-0"
                              >
                                <Icon className={cn(sticky ? 'size-3.5' : 'size-4', 'shrink-0')} />
                                <span className="flex-1 truncate">{link.label}</span>
                                {link.badge !== undefined && link.badge > 0 && (
                                  <SidebarMenuBadge>{link.badge > 99 ? '99+' : link.badge}</SidebarMenuBadge>
                                )}
                              </DashboardLink>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.preventDefault()
                                  toggleExpanded(link.href)
                                }}
                                aria-label={`Toggle ${link.label} sub menu`}
                                className={cn(
                                  'flex size-6 shrink-0 items-center justify-center rounded-md transition-colors',
                                  'hover:bg-transparent focus-visible:outline-none',
                                  'text-muted-foreground/60 hover:text-foreground',
                                  sticky && 'size-5'
                                )}
                              >
                                <ChevronRight
                                  className={cn(
                                    'size-3.5 transition-transform',
                                    expandedState && 'rotate-90',
                                    sticky && 'size-3'
                                  )}
                                />
                              </button>
                            </div>
                            {expandedState ? (
                              <div className={cn('mt-1 space-y-1 border-l pl-2', sticky ? 'ml-3.5 border-sidebar-border' : 'ml-3.5 border-border')}>
                                {link.subLinks!.map((sub) => {
                                  const SubIcon = sub.icon
                                  const subActive = isSubActive(sub.href)
                                  return (
                                    <SidebarMenuButton
                                      key={sub.href}
                                      asChild
                                      isActive={subActive}
                                      className={cn(
                                        'h-7 px-2 text-[13px] gap-2 rounded-md',
                                        sticky && 'h-6 text-[12px] px-2'
                                      )}
                                    >
                                      <DashboardLink href={sub.href} onClick={() => setOpenMobile(false)} aria-current={subActive ? 'page' : undefined}>
                                        {SubIcon ? <SubIcon className="size-3.5" /> : <span className="size-3.5" />}
                                        <span className="truncate">{sub.label}</span>
                                      </DashboardLink>
                                    </SidebarMenuButton>
                                  )
                                })}
                              </div>
                            ) : null}
                          </SidebarMenuItem>
                        )
                      }

                      return (
                        <SidebarMenuItem key={link.href}>
                          <SidebarMenuButton
                            asChild
                            isActive={active}
                            tooltip={link.label}
                            className={cn(sticky && 'h-8')}
                          >
                            <DashboardLink
                              href={link.href}
                              onClick={() => setOpenMobile(false)}
                              aria-current={active ? 'page' : undefined}
                            >
                              <Icon />
                              <span className="flex-1 truncate group-data-[state=collapsed]/sidebar:hidden">
                                {link.label}
                              </span>
                              {link.badge !== undefined && link.badge > 0 && (
                                <SidebarMenuBadge>{link.badge > 99 ? '99+' : link.badge}</SidebarMenuBadge>
                              )}
                            </DashboardLink>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      )
                    })}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            ))}
          </div>
        </SidebarContent>

        <SidebarFooter>
          {collapsed && !isMobile ? (
            <div className="flex justify-center">{avatarTrigger('size-9')}</div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                {avatarTrigger('size-8 shrink-0')}
                <span className="truncate text-xs text-muted-foreground">{email}</span>
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="size-9 rounded-full" aria-label="Open menu">
                    <MoreVertical className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                {userMenuContent}
              </DropdownMenu>
            </div>
          )}
        </SidebarFooter>
      </Sidebar>
    </>
  )
}
