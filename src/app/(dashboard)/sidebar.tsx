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
  X,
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
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { getAccessibleBusiness } from '@/lib/business/access'
import type { User as SupabaseUser } from '@supabase/supabase-js'
import { cn } from '@/lib/utils'
import { useBusinessAccess } from '@/hooks/use-business-access'
import { useWebsiteEnabled } from '@/hooks/use-website-enabled'
import type { PermissionKey } from '@/lib/permissions'
import { saveDashboardPreference } from '@/components/dashboard-preferences-sync'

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
      { href: '/admin/notifications', label: 'Notifications', icon: Bell, badge: unreadCount, permission: 'notifications' },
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

  // Refresh the badge when the user focuses the window (e.g. after a WhatsApp ping).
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
        // The listing manager is fused with the built-in website: when the
        // builder is off, listings live on the realtor's own site and the
        // module disappears from the dashboard.
        .filter((link) => websiteEnabled || link.href !== '/admin/listings'),
    }))
    .filter((section) => section.links.length > 0)
  const sidebarWidth = collapsed ? 'w-16' : 'w-64'

  const sidebarContent = (
    <div className="flex flex-col h-full bg-background rounded-2xl border border-border shadow-soft overflow-hidden">
      {/* Branding */}
      <div className={cn("p-3.5 px-4 flex items-center justify-between border-b border-border/40", collapsed && "justify-center px-2 py-3.5")}>
        {!collapsed && (
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-primary flex items-center justify-center shrink-0 shadow-soft">
              <Bot className="w-5 h-5 text-primary-foreground" />
            </div>
            <span className="font-bold text-base tracking-tight truncate text-foreground">{displayName}</span>
          </div>
        )}
        {collapsed && (
          <div className="w-10 h-10 rounded-xl bg-primary flex items-center justify-center shrink-0 shadow-soft mx-auto" title={displayName}>
             <Bot className="w-5 h-5 text-primary-foreground" />
          </div>
        )}
      </div>

      {/* Navigation */}
      <nav className={cn("flex-1 space-y-4 overflow-y-auto py-3 no-scrollbar", collapsed ? "px-2" : "px-3")}>
        {sections.map((section) => (
          <div key={section.label} className="space-y-1">
            {!collapsed && (
              <button
                onClick={() => toggleSection(section.label)}
                className="w-full flex items-center justify-between px-3 py-1.5 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider hover:text-foreground transition-colors"
              >
                {section.label}
                <ChevronDown className={cn("w-3 h-3 transition-transform duration-200", !expandedSections[section.label] && "-rotate-90")} />
              </button>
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
                    return (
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
                        title={collapsed ? link.label : undefined}
                      >
                        <Icon className={cn("shrink-0 transition-transform duration-150", collapsed ? "w-5 h-5" : "w-4 h-4")} />
                        {collapsed && link.badge !== undefined && link.badge > 0 && (
                          <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-destructive ring-2 ring-background" />
                        )}
                        {!collapsed && (
                          <span className="flex-1 truncate">{link.label}</span>
                        )}
                        {!collapsed && link.badge !== undefined && link.badge > 0 && (
                          <span className="ml-auto bg-primary text-primary-foreground text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[1.25rem] text-center">
                            {link.badge > 99 ? '99+' : link.badge}
                          </span>
                        )}
                      </Link>
                    )
                  })}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        ))}
      </nav>

      {/* Footer / Collapse Toggle / Logout */}
      <div className={cn("py-3 border-t border-border/40 space-y-1", collapsed ? "px-2" : "px-3")}>
        {!collapsed && (
          <button
            onClick={() => setSidebarCollapsed(true)}
            className="w-full flex items-center gap-3 px-3 py-2 text-sm text-muted-foreground hover:text-foreground hover:bg-muted rounded-xl transition-all"
          >
            <ChevronLeft className="w-4 h-4 shrink-0" />
            <span className="truncate">Collapse Sidebar</span>
          </button>
        )}
        {collapsed && (
           <button
             onClick={() => setSidebarCollapsed(false)}
             className="w-10 h-10 mx-auto flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted rounded-xl transition-all"
             title="Expand sidebar"
           >
             <ChevronRight className="w-5 h-5 shrink-0" />
           </button>
        )}
        <button
          onClick={handleSignOut}
          className={cn(
            "flex items-center text-sm text-destructive hover:bg-destructive/10 rounded-xl transition-all",
            collapsed ? "w-10 h-10 mx-auto justify-center p-0" : "w-full gap-3 px-3 py-2"
          )}
          title={collapsed ? 'Sign Out' : undefined}
        >
          <LogOut className={cn("shrink-0", collapsed ? "w-5 h-5" : "w-4 h-4")} />
          {!collapsed && <span className="truncate">Sign Out</span>}
        </button>
      </div>
    </div>
  )

  return (
    <>
      <button
        onClick={() => setMobileOpen(true)}
        className="lg:hidden fixed bottom-6 right-6 z-50 w-12 h-12 rounded-full bg-primary text-primary-foreground shadow-lg flex items-center justify-center"
      >
        <Menu className="w-6 h-6" />
      </button>

      <aside className={cn(
        "hidden lg:flex flex-col my-3 ml-3 shrink-0 h-[calc(100vh-1.5rem)] z-20 transition-all duration-300 ease-in-out",
        sidebarWidth
      )}>
        {sidebarContent}
      </aside>

      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-background/80 backdrop-blur-sm z-40 lg:hidden"
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="fixed left-0 top-0 bottom-0 w-72 z-50 lg:hidden p-3"
            >
              {sidebarContent}
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  )
}
