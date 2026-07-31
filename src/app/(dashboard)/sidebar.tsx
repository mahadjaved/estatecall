'use client'

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { motion, AnimatePresence } from 'framer-motion'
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
  Bell,
  Eye,
  ChevronRight,
  ChevronLeft,
  Code,
  MessageSquare,
  ScrollText,
  MessageCircle,
  ChevronDown,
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
import type { PermissionKey } from '@/lib/permissions'
import { saveDashboardPreference } from '@/components/dashboard-preferences-sync'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet'
import { Separator } from '@/components/ui/separator'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'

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
  const pathname = usePathname()
  const router = useRouter()
  const { can } = useBusinessAccess()
  const { websiteEnabled } = useWebsiteEnabled()
  const { resolvedTheme, setTheme } = useTheme()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)
  const [brandName, setBrandName] = useState('')
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    Operations: true,
    Tools: true,
    Administration: false,
  })

  useEffect(() => {
    const saved = localStorage.getItem('estatecall_sidebar_collapsed')
    if (saved === 'true') setCollapsed(true)
    const sync = (event: Event) => setCollapsed(Boolean((event as CustomEvent<boolean>).detail))
    window.addEventListener('estatecall:sidebar-preference', sync)
    return () => window.removeEventListener('estatecall:sidebar-preference', sync)
  }, [])

  useEffect(() => {
    localStorage.setItem('estatecall_sidebar_collapsed', String(collapsed))
  }, [collapsed])

  const setSidebarCollapsed = (next: boolean) => {
    setCollapsed(next)
    saveDashboardPreference({ sidebar_collapsed: next })
  }

  const fetchBusinessData = useCallback(async () => {
    try {
      const supabase = createClient()
      const { data: { user: u }, error: authError } = await supabase.auth.getUser()
      if (authError || !u) return
      const business = await getAccessibleBusiness(supabase, u, 'id, name, slug, brand_name')
      if (business) {
        setBrandName(business.brand_name || '')
        const { count } = await supabase
          .from('notifications')
          .select('*', { count: 'exact', head: true })
          .eq('business_id', business.id)
          .eq('is_read', false)
        setUnreadCount(count || 0)
      }
    } catch {}
  }, [])

  useEffect(() => {
    fetchBusinessData()
    const interval = setInterval(fetchBusinessData, 15000)
    return () => clearInterval(interval)
  }, [fetchBusinessData, pathname])

  useEffect(() => {
    const onFocus = () => { void fetchBusinessData() }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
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
    saveDashboardPreference({ theme: mode } as any)
  }

  const meta = (user.user_metadata ?? {}) as Record<string, any>
  const email = user.email || ''
  const avatarUrl = (meta.avatar_url as string | undefined) || ''
  const initials = ((meta.full_name as string | undefined) || email || '?')
    .trim()
    .slice(0, 2)
    .toUpperCase()

  const userMenuContent = (
    <DropdownMenuContent align="end" className="w-56">
      <div className="flex items-center justify-between px-2 py-1.5">
        <span className="text-sm font-medium">Theme</span>
        <div className="flex rounded-md border overflow-hidden">
          <button
            type="button"
            onClick={() => setThemeMode('light')}
            className={cn(
              'flex items-center gap-1 px-2 py-1 text-xs transition-colors',
              !isDark ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
            )}
          >
            <Sun className="w-3 h-3" /> Light
          </button>
          <button
            type="button"
            onClick={() => setThemeMode('dark')}
            className={cn(
              'flex items-center gap-1 px-2 py-1 text-xs transition-colors border-l',
              isDark ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
            )}
          >
            <Moon className="w-3 h-3" /> Dark
          </button>
        </div>
      </div>
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => router.push('/admin/settings')}>
        <Settings className="w-4 h-4" />
        Settings
      </DropdownMenuItem>
      <DropdownMenuItem onClick={handleSignOut}>
        <LogOut className="w-4 h-4" />
        Log out
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => router.push('/')}>
        <Globe className="w-4 h-4" />
        Back to site
      </DropdownMenuItem>
    </DropdownMenuContent>
  )

  const NotificationButton = (
    <div className="relative">
      <Button variant="ghost" size="icon" className="rounded-full h-9 w-9" asChild>
        <Link href="/admin/notifications" onClick={() => setMobileOpen(false)} aria-label="Notifications">
          <Bell className="w-4 h-4" />
        </Link>
      </Button>
      {unreadCount > 0 && (
        <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] font-semibold flex items-center justify-center ring-2 ring-background">
          {unreadCount > 99 ? '99+' : unreadCount}
        </span>
      )}
    </div>
  )

  const UserMenuTrigger = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="rounded-full h-9 w-9" aria-label="Open menu">
          <MoreVertical className="w-4 h-4" />
        </Button>
      </DropdownMenuTrigger>
      {userMenuContent}
    </DropdownMenu>
  )

  const isActive = (href: string) => {
    if (href === '/admin') return pathname === '/admin'
    return pathname.startsWith(href)
  }

  const toggleSection = (label: string) => {
    if (collapsed) return
    setExpandedSections(prev => ({ ...prev, [label]: !prev[label] }))
  }

  const displayName = brandName || 'Dashboard'
  const sections = getSections(unreadCount)
    .map((section) => ({
      ...section,
      links: section.links
        .filter((link) => can(link.permission))
        .filter((link) => websiteEnabled || link.href !== '/admin/listings'),
    }))
    .filter((section) => section.links.length > 0)
  const sidebarWidth = collapsed ? 'w-16' : 'w-64'

  const sidebarContent = (
    <div className="flex flex-col h-full bg-background rounded-2xl border border-border shadow-soft overflow-hidden">
      <div className={cn("p-3.5 px-4 flex items-center justify-between border-b border-border/40", collapsed && "justify-center px-2 py-3.5")}>
        {!collapsed ? (
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-primary flex items-center justify-center shrink-0 shadow-soft">
              <Bot className="w-5 h-5 text-primary-foreground" />
            </div>
            <span className="font-bold text-base tracking-tight truncate text-foreground">{displayName}</span>
          </div>
        ) : (
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="w-10 h-10 rounded-xl bg-primary flex items-center justify-center shrink-0 shadow-soft mx-auto">
                  <Bot className="w-5 h-5 text-primary-foreground" />
                </div>
              </TooltipTrigger>
              <TooltipContent side="right">{displayName}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        )}
      </div>

      <ScrollArea className="flex-1">
        <nav className={cn("space-y-4 py-3 no-scrollbar", collapsed ? "px-2" : "px-3")}>
          {sections.map((section) => (
            <div key={section.label} className="space-y-1">
              {!collapsed && (
                <Button
                  variant="ghost"
                  onClick={() => toggleSection(section.label)}
                  className="w-full flex items-center justify-between px-3 py-1.5 h-auto text-[11px] font-semibold text-muted-foreground uppercase tracking-wider hover:text-foreground"
                >
                  {section.label}
                  <ChevronDown className={cn("w-3 h-3 transition-transform duration-200", !expandedSections[section.label] && "-rotate-90")} />
                </Button>
              )}

              <AnimatePresence initial={false}>
                {(expandedSections[section.label] || collapsed) && (
                  <motion.div
                    initial={collapsed ? false : { height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="space-y-1 overflow-hidden"
                  >
                    {section.links.map((link) => {
                      const Icon = link.icon
                      const active = isActive(link.href)
                      const content = (
                        <Link
                          key={link.href}
                          href={link.href}
                          onClick={() => setMobileOpen(false)}
                          aria-current={active ? 'page' : undefined}
                          className={cn(
                            "relative flex items-center rounded-xl transition-all text-sm font-medium",
                            collapsed
                              ? "w-10 h-10 mx-auto justify-center p-0 shrink-0"
                              : "gap-3 px-3 py-2",
                            active
                              ? "bg-primary/10 text-primary font-medium shadow-xs"
                              : "text-muted-foreground hover:bg-muted hover:text-foreground"
                          )}
                        >
                          <Icon className={cn("shrink-0", collapsed ? "w-5 h-5" : "w-4 h-4")} />
                          {collapsed && link.badge !== undefined && link.badge > 0 && (
                            <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-destructive ring-2 ring-background" />
                          )}
                          {!collapsed && <span className="flex-1 truncate">{link.label}</span>}
                          {!collapsed && link.badge !== undefined && link.badge > 0 && (
                            <Badge className="ml-auto text-[10px] px-1.5 py-0.5 min-w-[1.25rem] text-center">
                              {link.badge > 99 ? '99+' : link.badge}
                            </Badge>
                          )}
                        </Link>
                      )

                      if (collapsed) {
                        return (
                          <TooltipProvider key={link.href}>
                            <Tooltip>
                              <TooltipTrigger asChild>{content}</TooltipTrigger>
                              <TooltipContent side="right">{link.label}</TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        )
                      }
                      return content
                    })}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ))}
        </nav>
      </ScrollArea>

      <div className={cn("border-t border-border/40 space-y-2", collapsed ? "p-2" : "p-3")}>
        {!collapsed ? (
          <Button variant="ghost" onClick={() => setSidebarCollapsed(true)} className="w-full justify-start gap-3 px-3 text-sm text-muted-foreground hover:text-foreground">
            <ChevronLeft className="w-4 h-4 shrink-0" />
            <span className="truncate">Collapse Sidebar</span>
          </Button>
        ) : (
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" onClick={() => setSidebarCollapsed(false)} className="w-10 h-10 mx-auto flex">
                  <ChevronRight className="w-5 h-5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">Expand sidebar</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        )}

        <Separator className="my-1" />

        {collapsed ? (
          <div className="flex flex-col items-center gap-2">
            {NotificationButton}
            {UserMenuTrigger}
            <Avatar className="h-9 w-9">
              {avatarUrl ? <AvatarImage src={avatarUrl} alt={email || 'User'} /> : null}
              <AvatarFallback className="text-xs">{initials}</AvatarFallback>
            </Avatar>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              {NotificationButton}
              {UserMenuTrigger}
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <span className="truncate text-xs text-muted-foreground">{email}</span>
              <Avatar className="h-8 w-8 shrink-0">
                {avatarUrl ? <AvatarImage src={avatarUrl} alt={email || 'User'} /> : null}
                <AvatarFallback className="text-xs">{initials}</AvatarFallback>
              </Avatar>
            </div>
          </div>
        )}
      </div>
    </div>
  )

  return (
    <>
      {/* Mobile trigger — floating button using shadcn Button */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetTrigger asChild>
          <Button
            size="icon"
            className="lg:hidden fixed bottom-6 right-6 z-50 w-12 h-12 rounded-full shadow-lg"
          >
            <Menu className="w-6 h-6" />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="p-3 w-72 bg-background [&>button]:hidden">
          {sidebarContent}
        </SheetContent>
      </Sheet>

      <aside className={cn(
        "hidden lg:flex flex-col my-3 ml-3 shrink-0 h-[calc(100vh-1.5rem)] z-20 transition-all duration-300 ease-in-out",
        sidebarWidth
      )}>
        {sidebarContent}
      </aside>
    </>
  )
}
