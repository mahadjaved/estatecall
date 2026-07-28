import {
  LayoutDashboard,
  Calendar,
  Users,
  Bot,
  Settings,
  Building2,
  Globe,
  MessageSquare,
  Bell,
  type LucideIcon,
} from 'lucide-react'

export const APP_NAME = 'AI Real Estate Agent'
export const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'

export interface NavLink {
  label: string
  href: string
  icon: LucideIcon
}

export const NAV_LINKS: NavLink[] = [
  {
    label: 'Dashboard',
    href: '/admin',
    icon: LayoutDashboard,
  },
  {
    label: 'Calendar',
    href: '/admin/calendar',
    icon: Calendar,
  },
  {
    label: 'Listings',
    href: '/admin/listings',
    icon: Building2,
  },
  {
    label: 'Appointments',
    href: '/admin/appointments',
    icon: Calendar,
  },
  {
    label: 'Leads',
    href: '/admin/leads',
    icon: Users,
  },
  {
    label: 'Agents',
    href: '/admin/agents',
    icon: Bot,
  },
  {
    label: 'Website',
    href: '/admin/website',
    icon: Globe,
  },
  {
    label: 'Tickets',
    href: '/admin/tickets',
    icon: MessageSquare,
  },
  {
    label: 'Notifications',
    href: '/admin/notifications',
    icon: Bell,
  },
  {
    label: 'Settings',
    href: '/admin/settings',
    icon: Settings,
  },
]
