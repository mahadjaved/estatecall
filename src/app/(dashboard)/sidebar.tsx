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
  CreditCard,
  Eye,
  BarChart3,
  ChevronRight,
  ChevronLeft,
  Code,
  MessageSquare,
  ScrollText,
  MessageCircle,
  Workflow,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { getAccessibleBusiness } from '@/lib/business/access'
import type { User as SupabaseUser } from '@supabase/supabase-js'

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
    label: 'OPERATIONS',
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
    label: 'TOOLS',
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
    label: 'ACCOUNT',
    links: [
      { href: '/admin/notifications', label: 'Notifications', icon: Bell, badge: unreadCount },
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
  const [businessName, setBusinessName] = useState('My Business')
  const [apiConnected, setApiConnected] = useState(true)
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    OPERATIONS: true,
    TOOLS: true,
    ACCOUNT: true,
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
      if (authError || !u) {
        setBusinessName('My Business')
        return
      }
      const business = await getAccessibleBusiness(supabase, u, 'id, name, slug')
      if (business) {
        setBusinessName(business.name || 'My Business')
        const { count } = await supabase
          .from('notifications')
          .select('*', { count: 'exact', head: true })
          .eq('business_id', business.id)
          .eq('is_read', false)
        setUnreadCount(count || 0)
      }
      // Check AI config for API key status (used by the sidebar indicator)
      try {
        const res = await fetch('/api/ai/config')
        if (res.ok) {
          const cfg = await res.json()
          setApiConnected(!!cfg?.config?.has_api_key)
        } else {
          setApiConnected(false)
        }
      } catch {
        setApiConnected(false)
      }
    } catch {
      setBusinessName('My Business')
    }
  }, [])

  useEffect(() => {
    fetchBusinessData()
    const interval = setInterval(fetchBusinessData, 30000)
    return () => clearInterval(interval)
  }, [fetchBusinessData, pathname])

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
  const sidebarWidth = collapsed ? 'w-[68px]' : 'w-[272px]'

  const sidebarContent = (
    <div className="flex flex-col h-full">
      {/* Branding + Collapse Toggle */}
      <div className={collapsed ? 'px-2 pt-4 pb-3' : 'px-4 pt-5 pb-4'}>
        <div className={`flex items-center mb-4 ${collapsed ? 'justify-center' : 'gap-2.5'}`}>
          <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: 'rgba(99,102,241,0.2)' }}>
            <Bot className="w-4.5 h-4.5" style={{ color: '#818cf8' }} />
          </div>
          {!collapsed && (
            <div className="flex-1 min-w-0">
              <div className="text-[14px] font-bold text-white leading-tight">EstateCall</div>
            </div>
          )}
          {!collapsed && (
            <button
              onClick={() => setCollapsed(!collapsed)}
              className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-all duration-200 hover:bg-white/10"
              style={{ border: '1px solid rgba(255,255,255,0.08)' }}
              title="Collapse sidebar"
            >
              <ChevronLeft className="w-4 h-4" style={{ color: 'rgba(255,255,255,0.6)' }} />
            </button>
          )}
        </div>
        {collapsed && (
          <div className="flex justify-center mb-4">
            <button
              onClick={() => setCollapsed(false)}
              className="w-8 h-8 rounded-lg flex items-center justify-center transition-all duration-200 hover:bg-white/10"
              style={{ border: '1px solid rgba(255,255,255,0.08)' }}
              title="Expand sidebar"
            >
              <ChevronRight className="w-4 h-4" style={{ color: 'rgba(255,255,255,0.6)' }} />
            </button>
          </div>
        )}

        {/* Business Selector */}
        <Link
          href="/admin/settings"
          className={`flex items-center rounded-xl transition-all duration-150 hover:bg-white/10 ${collapsed ? 'px-2 py-2 justify-center' : 'gap-2.5 px-3 py-2.5'}`}
          style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.1)' }}
          title={collapsed ? businessName : undefined}
        >
          <div className="w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0" style={{ background: 'linear-gradient(135deg, #4f46e5, #6366f1)', color: '#fff' }}>
            {businessName.charAt(0).toUpperCase()}
          </div>
          {!collapsed && (
            <div className="flex-1 min-w-0">
              <div className="text-[12px] font-semibold text-white truncate">{businessName}</div>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded uppercase" style={{ background: 'rgba(99,102,241,0.25)', color: '#a5b4fc' }}>API</span>
                <span className={`w-1.5 h-1.5 rounded-full ${apiConnected ? 'bg-[#22c55e]' : 'bg-red-500'}`}></span>
              </div>
            </div>
          )}
        </Link>
      </div>

      {/* Navigation Sections */}
      <nav className={`flex-1 overflow-y-auto ${collapsed ? 'px-2 space-y-3' : 'px-3 space-y-4'}`}>
        {sections.map((section, sectionIndex) => {
          const isExpanded = expandedSections[section.label]
          return (
            <div key={section.label}>
              {!collapsed && (
                <button
                  onClick={() => toggleSection(section.label)}
                  className="w-full flex items-center justify-between px-2 mb-1.5 cursor-pointer"
                >
                  <span className="section-label">{section.label}</span>
                </button>
              )}
              {collapsed && sectionIndex > 0 && (
                <div className="border-t mx-2 mb-2" style={{ borderColor: 'rgba(255,255,255,0.06)' }}></div>
              )}
              {(isExpanded || collapsed) && (
                <div className={collapsed ? 'space-y-1' : 'space-y-1'}>
                  {section.links.map((link) => {
                    const Icon = link.icon
                    const active = isActive(link.href)
                    return (
                      <Link
                        key={link.href}
                        href={link.href}
                        onClick={() => setMobileOpen(false)}
                        title={collapsed ? link.label : undefined}
                        className={collapsed
                          ? `flex items-center justify-center w-full py-2.5 rounded-lg transition-all duration-100 cursor-pointer relative ${
                              active
                                ? ''
                                : 'text-white/45 hover:text-white/90 hover:bg-white/8'
                            }`
                          : active
                          ? 'sidebar-link-active'
                          : 'sidebar-link'
                        }
                        style={collapsed && active ? { background: 'rgba(255,255,255,0.10)', boxShadow: 'inset 0 0 0 1px rgba(165,180,252,0.20)', color: '#a5b4fc' } : undefined}
                      >
                        <span className="relative">
                          <Icon className={collapsed ? 'w-5 h-5' : 'w-4 h-4'} />
                          {link.badge !== undefined && link.badge > 0 && (
                            <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-bold flex items-center justify-center bg-emerald-500 text-white leading-none">
                              {link.badge > 99 ? '99+' : link.badge}
                            </span>
                          )}
                        </span>
                        {!collapsed && link.label}
                      </Link>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </nav>

      {/* Sign Out */}
      <div className={collapsed ? 'px-2 pb-3 mt-auto' : 'px-3 pb-4 mt-auto'}>
        <div className="border-t pt-2.5 mb-2" style={{ borderColor: 'rgba(255,255,255,0.06)' }}></div>
        {collapsed ? (
          <button
            onClick={handleSignOut}
            className="w-full flex items-center justify-center py-2.5 rounded-lg transition-all duration-150 cursor-pointer group hover:bg-white/8"
            title="Sign Out"
          >
            <div className="w-9 h-9 rounded-lg flex items-center justify-center transition-colors group-hover:bg-red-500/15" style={{ background: 'rgba(239,68,68,0.1)' }}>
              <LogOut className="w-4.5 h-4.5" style={{ color: '#f87171' }} />
            </div>
          </button>
        ) : (
          <button
            onClick={handleSignOut}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 text-[13px] font-medium rounded-lg transition-all duration-150 cursor-pointer group"
            style={{ color: 'rgba(255,255,255,0.45)' }}
          >
            <div className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors group-hover:bg-red-500/15" style={{ background: 'rgba(239,68,68,0.1)' }}>
              <LogOut className="w-4 h-4" style={{ color: '#f87171' }} />
            </div>
            <span className="group-hover:text-red-300 transition-colors">Sign Out</span>
          </button>
        )}
      </div>
    </div>
  )

  return (
    <>
      <button
        onClick={() => setMobileOpen(true)}
        className="lg:hidden fixed top-3 left-3 z-50 w-10 h-10 rounded-lg flex items-center justify-center"
        style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)' }}
      >
        <Menu className="w-5 h-5" style={{ color: 'var(--text-1)' }} />
      </button>

      <aside className={`hidden lg:flex shrink-0 gradient-sidebar flex-col h-screen overflow-y-auto transition-all duration-200 ${sidebarWidth}`}>
        {sidebarContent}
      </aside>

      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/50 z-40 lg:hidden"
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="fixed left-0 top-0 bottom-0 w-[272px] gradient-sidebar z-50 lg:hidden flex flex-col overflow-y-auto"
            >
              <button
                onClick={() => setMobileOpen(false)}
                className="absolute top-4 right-4 text-white/50 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
              {sidebarContent}
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  )
}
