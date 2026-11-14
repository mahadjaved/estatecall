import {
  Bot,
  LayoutDashboard,
  Calendar,
  Users,
  Settings,
  Building2,
  Globe,
  Eye,
  Code,
  MessageSquare,
  ScrollText,
  MessageCircle,
  Workflow,
  UsersRound,
  Settings2,
  Sparkles,
  BookOpen,
  BarChart3,
  Globe2,
} from 'lucide-react'
import type { PermissionKey } from '@/lib/permissions'

export interface SubNavLink {
  label: string
  href: string
  icon?: React.ElementType
}

export interface NavLink {
  href: string
  label: string
  icon: React.ElementType
  permission: PermissionKey
  badge?: number
  subLinks?: SubNavLink[]
}

export interface NavSection {
  label: string
  links: NavLink[]
}

export function getDashboardSections(_unreadCount: number): NavSection[] {
  return [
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
        {
          href: '/admin/agents',
          label: 'AI Agent',
          icon: Bot,
          permission: 'ai_agent',
          subLinks: [
            { label: 'Setup', href: '/admin/agents?tab=setup', icon: Settings2 },
            { label: 'Playground', href: '/admin/agents?tab=playground', icon: Sparkles },
            { label: 'Knowledge', href: '/admin/agents?tab=knowledge', icon: BookOpen },
            { label: 'Website Import', href: '/admin/agents?tab=website-import', icon: Globe2 },
            { label: 'Usage', href: '/admin/agents?tab=usage', icon: BarChart3 },
            { label: 'Saved Agents', href: '/admin/agents?tab=agents', icon: Bot },
          ],
        },
        {
          href: '/admin/whatsapp',
          label: 'WhatsApp',
          icon: MessageCircle,
          permission: 'whatsapp',
          subLinks: [
            { label: 'Inbox', href: '/admin/whatsapp' },
            { label: 'New chat', href: '/admin/whatsapp?action=compose' },
            { label: 'Settings', href: '/admin/whatsapp?action=settings' },
          ],
        },
        { href: '/admin/flows', label: 'Flows', icon: Workflow, permission: 'flows' },
        {
          href: '/admin/widget',
          label: 'Widget',
          icon: Code,
          permission: 'widget',
          subLinks: [
            { label: 'Customize', href: '/admin/widget' },
            { label: 'Code', href: '/admin/widget?tab=html' },
            { label: 'HTML', href: '/admin/widget?tab=html' },
            { label: 'React', href: '/admin/widget?tab=react' },
            { label: 'Next.js', href: '/admin/widget?tab=nextjs' },
            { label: 'Vue', href: '/admin/widget?tab=vue' },
            { label: 'Preview', href: '/admin/widget?tab=preview' },
          ],
        },
        { href: '/admin/website', label: 'Website', icon: Globe, permission: 'website' },
        { href: '/admin/tickets', label: 'Tickets', icon: MessageSquare, permission: 'tickets' },
      ],
    },
    {
      label: 'Administration',
      links: [
        { href: '/admin/sales-agents', label: 'Sales Agents', icon: UsersRound, permission: 'sales_agents' },
        {
          href: '/admin/settings',
          label: 'Settings',
          icon: Settings,
          permission: 'settings',
          subLinks: [
            { label: 'Overview', href: '/admin/settings?tab=overview' },
            { label: 'Your profile', href: '/admin/settings?tab=profile' },
            { label: 'Login & security', href: '/admin/settings?tab=security' },
            { label: 'Appearance', href: '/admin/settings?tab=appearance' },
            { label: 'Branding', href: '/admin/settings?tab=branding' },
            { label: 'WhatsApp', href: '/admin/settings?tab=whatsapp' },
            { label: 'Fields & tags', href: '/admin/settings?tab=fields' },
            { label: 'Team members', href: '/admin/settings?tab=members' },
            { label: 'Created accounts', href: '/admin/settings?tab=accounts' },
            { label: 'Experimental', href: '/admin/settings?tab=experimental' },
          ],
        },
      ],
    },
  ]
}

export function isRouteActive(pathname: string, href: string): boolean {
  return href === '/admin' ? pathname === '/admin' : pathname.startsWith(href)
}

export function isSubRouteActive(
  pathname: string,
  searchParams: { get(key: string): string | null },
  href: string
): boolean {
  try {
    const url = new URL(href, 'http://dummy')
    const base = url.pathname
    if (!pathname.startsWith(base)) return false
    const tab = url.searchParams.get('tab')
    const action = url.searchParams.get('action')
    if (tab) return searchParams.get('tab') === tab
    if (action) return searchParams.get('action') === action
    if (!url.search) {
      const curTab = searchParams.get('tab')
      const curAction = searchParams.get('action')
      if (curTab || curAction) return false
      return pathname === base
    }
    return false
  } catch {
    return pathname === href
  }
}
