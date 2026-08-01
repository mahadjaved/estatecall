'use client'

/**
 * Dashboard navigation.
 *
 * Built on the shadcn Sidebar primitives in `@/components/ui/sidebar`. Things
 * preserved deliberately from the previous hand-rolled version:
 *
 *  - the panel floats by default (inset margin, rounded, bordered, soft
 *    shadow), but Settings → Experimental's "Sticky sidebar" toggle switches
 *    it to a normal full-height sidebar stuck to the viewport edge,
 *  - the scroll fades at the top and bottom of the link list,
 *  - collapsed state round-trips through `estatecall_sidebar_collapsed` +
 *    `estatecall:sidebar-preference` so the header and content column follow.
 *
 * The collapse control now lives inside the sidebar as a shadcn menu button at
 * the top of the nav (a `SidebarTrigger`), rather than next to the brand in the
 * header.
 *
 * The group headings changed: they were uppercase, letter-spaced, and each one
 * was a button that collapsed its own section. Three collapsible groups inside
 * an already-collapsible sidebar is a lot of state for eleven links, and the
 * uppercase treatment is not how shadcn labels groups. They are now plain
 * sentence-case headings.
 */

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
  Bot,
  LayoutDashboard,
  Calendar,
  Users,
  Settings,
  LogOut,
  Menu,
  Building2,
  Globe,
  Eye,
  PanelLeftClose,
  PanelLeftOpen,
  Code,
  MessageSquare,
  ScrollText,
  MessageCircle,
  Workflow,
  UsersRound,
  MoreVertical,
  Sun,
  Moon,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { getAccessibleBusiness } from '@/lib/business/access'
import type { User as SupabaseUser } from '@supabase/supabase-js'
import { useTheme } from 'next-themes'
import { cn } from '@/lib/utils'
import { useBusinessAccess } from '@/hooks/use-business-access'
import { useWebsiteEnabled } from '@/hooks/use-website-enabled'
import { useUnreadNotifications } from '@/hooks/use-unread-notifications'
import { useSidebarSticky } from '@/hooks/use-sidebar-sticky'
import type { PermissionKey } from '@/lib/permissions'
import { saveDashboardPreference } from '@/components/dashboard-preferences-sync'
import { Button } from '@/components/ui/button'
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
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar'

const STORAGE_KEY = 'estatecall_sidebar_collapsed'

interface NavLink {
  href: string
  label: string
  icon: React.ElementType
  permission: PermissionKey
  badge?: number
}

interface NavSection {
  label: string
  links: NavLink[]
}

const getSections = (unreadCount: number): NavSection[] => [
  {
    label: 'Operations',
    links: [
      { href: '/admin', label: 'Overview', icon: LayoutDashboard, permission: 'overview' },
      { href: '/admin/listings', label: 'Listings', icon: Building2, permission: 'listings' },
      { href: '/admin/appointments', label: 'Viewings', icon: Eye, permission: 'viewings' },
      { href: '/admin/calendar', label: 'Schedule', icon: Calendar, permission: 'schedule' },
      { href: '/admin/leads', label: 'Clients', icon: Users, permission: 'clients' },
      { href: '/admin/logs', label: 'Logs', icon: ScrollText, permission: 'logs' },
    ],
  },
  {
    label: 'Tools',
    links: [
      { href: '/admin/agents', label: 'AI Agent', icon: Bot, permission: 'ai_agent' },
      { href: '/admin/whatsapp', label: 'WhatsApp', icon: MessageCircle, permission: 'whatsapp' },
      { href: '/admin/flows', label: 'Flows', icon: Workflow, permission: 'flows' },
      { href: '/admin/widget', label: 'Widget', icon: Code, permission: 'widget' },
      { href: '/admin/website', label: 'Website', icon: Globe, permission: 'website' },
      { href: '/admin/tickets', label: 'Tickets', icon: MessageSquare, permission: 'tickets' },
    ],
  },
  {
    label: 'Administration',
    links: [
      { href: '/admin/sales-agents', label: 'Sales Agents', icon: UsersRound, permission: 'sales_agents' },
      { href: '/admin/settings', label: 'Settings', icon: Settings, permission: 'settings' },
    ],
  },
]

interface DashboardSidebarProps {
  user: SupabaseUser
}

export default function DashboardSidebar({ user }: DashboardSidebarProps) {
  // Collapsed state is read once here and mirrored to localStorage + a window
  // event, which is the contract `useSidebarCollapsed()` consumers rely on.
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
    <SidebarProvider
      open={open}
      onOpenChange={handleOpenChange}
      className="contents"
    >
      <SidebarBody user={user} />
    </SidebarProvider>
  )
}

/** Split out so it can call `useSidebar()` from inside the provider. */
function SidebarBody({ user }: DashboardSidebarProps) {
  const pathname = usePathname()
  const router = useRouter()
  const { can } = useBusinessAccess()
  const { websiteEnabled } = useWebsiteEnabled()
  const { resolvedTheme, setTheme } = useTheme()
  const unreadCount = useUnreadNotifications()
  const [brandName, setBrandName] = useState('')
  const { state, isMobile, setOpenMobile } = useSidebar()
  const collapsed = state === 'collapsed'
  // Experimental "Sticky sidebar" — see Settings → Experimental. When on, the
  // panel renders flush and full-height instead of as a floating card.
  const sticky = useSidebarSticky()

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

  const isActive = (href: string) =>
    href === '/admin' ? pathname === '/admin' : pathname.startsWith(href)

  const displayName = brandName || 'Dashboard'
  const sections = getSections(unreadCount)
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
      <DropdownMenuItem onClick={() => router.push('/admin/settings')}>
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
      {/* Mobile launcher. The sidebar itself renders as a Sheet below `lg`. */}
      <Button
        size="icon"
        onClick={() => setOpenMobile(true)}
        className="fixed bottom-6 right-6 z-50 size-12 rounded-full shadow-lg lg:hidden"
        aria-label="Open navigation"
      >
        <Menu className="size-6" />
      </Button>

      <Sidebar variant={sticky ? 'sidebar' : 'floating'}>
        <SidebarHeader>
          {collapsed && !isMobile ? (
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary shadow-soft">
              <Bot className="size-5 text-primary-foreground" />
            </div>
          ) : (
            <div className="flex w-full items-center gap-2.5">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary shadow-soft">
                <Bot className="size-5 text-primary-foreground" />
              </div>
              <span className="truncate text-base font-bold tracking-tight text-foreground">
                {displayName}
              </span>
            </div>
          )}
        </SidebarHeader>

        <SidebarContent className={collapsed ? 'px-2 py-3' : 'px-3 py-3'}>
          <div className="space-y-4">
            {/* Collapse / expand control — a shadcn sidebar menu button at the
                top of the nav (replacing the old header button next to the
                brand). `SidebarTrigger` toggles the panel; it also closes the
                mobile Sheet. */}
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  asChild
                  tooltip={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                  className="gap-2.5"
                >
                  <SidebarTrigger aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
                    {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
                    <span className="flex-1 truncate text-left group-data-[state=collapsed]/sidebar:hidden">
                      Collapse
                    </span>
                  </SidebarTrigger>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
            {sections.map((section) => (
              <SidebarGroup key={section.label}>
                <SidebarGroupLabel>{section.label}</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {section.links.map((link) => {
                      const Icon = link.icon
                      const active = isActive(link.href)
                      return (
                        <SidebarMenuItem key={link.href}>
                          <SidebarMenuButton asChild isActive={active} tooltip={link.label}>
                            <Link
                              href={link.href}
                              onClick={() => setOpenMobile(false)}
                              aria-current={active ? 'page' : undefined}
                            >
                              <Icon />
                              <span className="flex-1 truncate group-data-[state=collapsed]/sidebar:hidden">
                                {link.label}
                              </span>
                              {link.badge !== undefined && link.badge > 0 && (
                                <SidebarMenuBadge>
                                  {link.badge > 99 ? '99+' : link.badge}
                                </SidebarMenuBadge>
                              )}
                            </Link>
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
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-9 rounded-full"
                    aria-label="Open menu"
                  >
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
