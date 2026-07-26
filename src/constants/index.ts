import { PlanTier } from '@/types'
import {
  LayoutDashboard,
  Calendar,
  Users,
  Bot,
  Settings,
  CreditCard,
  Building2,
  Globe,
  MessageSquare,
  Bell,
  type LucideIcon,
} from 'lucide-react'

export const APP_NAME = 'AI Real Estate Agent'
export const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'

export interface PlanConfig {
  name: string
  price: number
  agent_limit: number
  booking_limit: number
  features: string[]
}

export const PLANS: Record<PlanTier, PlanConfig> = {
  free: {
    name: 'Free',
    price: 0,
    agent_limit: 1,
    booking_limit: 10,
    features: [
      '1 AI Agent',
      '10 Bookings per month',
      'Basic call analytics',
      'Email support',
    ],
  },
  pro: {
    name: 'Pro',
    price: 49,
    agent_limit: 5,
    booking_limit: 100,
    features: [
      '5 AI Agents',
      '100 Bookings per month',
      'Advanced call analytics',
      'Priority support',
      'Lead management',
    ],
  },
  business: {
    name: 'Business',
    price: 149,
    agent_limit: 25,
    booking_limit: 500,
    features: [
      '25 AI Agents',
      '500 Bookings per month',
      'Full call analytics & transcripts',
      'Dedicated support',
      'Advanced lead management',
      'API access',
      'White-label options',
    ],
  },
}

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
    label: 'Billing',
    href: '/admin/billing',
    icon: CreditCard,
  },
  {
    label: 'Settings',
    href: '/admin/settings',
    icon: Settings,
  },
]
