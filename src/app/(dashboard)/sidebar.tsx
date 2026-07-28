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

interface NavLink {
  href: string
  label: string
  icon: React.ElementType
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
      { href: '/admin', label: 'Overview', icon: LayoutDashboard },
      { href: '/admin/listings', label: 'Listings', icon: Building2 },
      { href: '/admin/appointments', label: 'Viewings', icon: Eye },
      { href: '/admin/calendar', label: 'Schedule', icon: Calendar },
      { href: '/admin/leads', label: 'Clients', icon: Users },
      { href: '/admin/logs', label: 'Logs', icon: ScrollText },
    ],
  },
  {
    label: 'Tools',
    links: [
      { href: '/admin/agents', label: 'AI Agent', icon: Bot },
      { href: '/admin/whatsapp', label: 'WhatsApp', icon: MessageCircle },
      { href: '/admin/flows', label: 'Flows', icon: Workflow },
      { href: '/admin/widget', label: 'Widget', icon: Code },
      { href: '/admin/website', label: 'Website', icon: Globe },
      { href: '/admin/tickets', label: 'Tickets', icon: MessageSquare },
    ],
  },
  {
    label: 'Settings',
    links: [
      { href: '/admin/notifications', label: 'Notifications', icon: Bell, badge: unreadCount },
      { href: '/admin/team', label: 'Team', icon: UsersRound },
      { href: '/admin/settings', label: 'Settings', icon: Settings },
    ],
  },
]

interface DashboardSidebarProps {
  user: SupabaseUser
}

export default function DashboardSidebar({ user }: DashboardSidebarProps) {
  const pathname = usePathname()
  const router = useRouter()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)
  const [businessName, setBusinessName] = useState('EstateCall')
  const [apiConnected, setApiConnected] = useState(true)
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    Operations: true,
    Tools: true,
    Settings: true,
  })

  useEffect(() => {
    const saved = localStorage.getItem('estatecall_sidebar_collapsed')
    if (saved === 'true') setCollapsed(true)
  }, [])

  useEffect(() => {
    localStorage.setItem('estatecall_sidebar_collapsed', String(collapsed))
  }, [collapsed])

  const fetchBusinessData = useCallback(async () => {
    try {
      const supabase = createClient()
      const { data: { user: u }, error: authError } = await supabase.auth.getUser()
      if (authError || !u) return
      const business = await getAccessibleBusiness(supabase, u, 'id, name, slug')
      if (business) {
        setBusinessName(business.name || 'EstateCall')
        const { count } = await supabase
          .from('notifications')
          .select('*', { count: 'exact', head: true })
          .eq('business_id', business.id)
          .eq('is_read', false)
        setUnreadCount(count || 0)
      }
      try {
        const res = await fetch('/api/ai/config')
        if (res.ok) {
          const cfg = await res.json()
          setApiConnected(!!cfg?.config?.has_api_key)
        }
      } catch {}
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

  const sections = getSections(unreadCount)
  const sidebarWidth = collapsed ? 'w-20' : 'w-64'

  const sidebarContent = (
    <div className="flex flex-col h-full bg-background border-r">
      {/* Branding */}
      <div className={cn("p-6 flex items-center justify-between", collapsed && "justify-center px-2")}>
        {!collapsed && (
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center">
              <Bot className="w-5 h-5 text-primary-foreground" />
            </div>
            <span className="font-bold text-lg tracking-tight">EstateCall</span>
          </div>
        )}
        {collapsed && (
          <div className="w-10 h-10 rounded-lg bg-foreground flex items-center justify-center shrink-0">
             <Bot className="w-5 h-5 text-background" />
          </div>
        )}
      </div>

      {/* Business Info */}
      {!collapsed && (
        <div className="px-4 mb-6">
          <div className="p-3 rounded-lg border bg-muted/50 flex items-center gap-3">
             <div className="w-8 h-8 rounded bg-primary/10 flex items-center justify-center text-primary font-bold text-xs">
                {businessName.charAt(0).toUpperCase()}
             </div>
             <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate">{businessName}</p>
                <div className="flex items-center gap-1">
                  <span className={cn("w-1.5 h-1.5 rounded-full", apiConnected ? "bg-emerald-500" : "bg-red-500")} />
                  <span className="text-[10px] text-muted-foreground uppercase">Live</span>
                </div>
             </div>
          </div>
        </div>
      )}

      {/* Navigation */}
      <nav className={cn("flex-1 space-y-6 overflow-y-auto", collapsed ? "px-2" : "px-3")}>
        {sections.map((section) => (
          <div key={section.label} className="space-y-1">
            {!collapsed && (
              <button
                onClick={() => toggleSection(section.label)}
                className="w-full flex items-center justify-between px-3 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider"
              >
                {section.label}
                <ChevronDown className={cn("w-3 h-3 transition-transform", !expandedSections[section.label] && "-rotate-90")} />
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
                          "relative flex items-center rounded-lg transition-all text-sm",
                          collapsed
                            ? "w-10 h-10 mx-auto justify-center p-0 shrink-0"
                            : "gap-3 px-3 py-2",
                          active
                            ? "bg-primary/10 text-primary font-medium"
                            : "text-muted-foreground hover:bg-muted hover:text-foreground"
                        )}
                        title={collapsed ? link.label : undefined}
                      >
                        <Icon className={cn("shrink-0", collapsed ? "w-[18px] h-[18px]" : "w-4 h-4")} />
                        {collapsed && link.badge !== undefined && link.badge > 0 && (
                          <span className="absolute translate-x-3 -translate-y-3 w-2 h-2 rounded-full bg-red-500 ring-2 ring-background" />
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
      <div className={cn("mt-3 py-4 border-t space-y-2", collapsed ? "px-2" : "px-4")}>
        {!collapsed && (
          <button
            onClick={() => setCollapsed(true)}
            className="w-full flex items-center gap-3 px-3 py-2 text-sm text-muted-foreground hover:text-foreground hover:bg-muted rounded-md transition-all"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Collapse Sidebar</span>
          </button>
        )}
        {collapsed && (
           <button
             onClick={() => setCollapsed(false)}
             className="w-10 h-10 mx-auto flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-all"
             title="Expand sidebar"
           >
             <ChevronRight className="w-[18px] h-[18px]" />
           </button>
        )}
        <button
          onClick={handleSignOut}
          className={cn(
            "flex items-center text-sm text-destructive hover:bg-destructive/10 rounded-lg transition-all",
            collapsed ? "w-10 h-10 mx-auto justify-center p-0" : "w-full gap-3 px-3 py-2"
          )}
          title={collapsed ? 'Sign Out' : undefined}
        >
          <LogOut className={cn(collapsed ? "w-[18px] h-[18px]" : "w-4 h-4")} />
          {!collapsed && <span>Sign Out</span>}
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
        "hidden lg:flex flex-col h-screen transition-all duration-300 ease-in-out",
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
              className="fixed left-0 top-0 bottom-0 w-72 z-50 lg:hidden"
            >
              {sidebarContent}
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  )
}
