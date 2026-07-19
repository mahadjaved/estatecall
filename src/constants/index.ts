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
    href: '/dashboard',
    icon: LayoutDashboard,
  },
  {
    label: 'Calendar',
    href: '/dashboard/calendar',
    icon: Calendar,
  },
  {
    label: 'Listings',
    href: '/dashboard/listings',
    icon: Building2,
  },
  {
    label: 'Appointments',
    href: '/dashboard/appointments',
    icon: Calendar,
  },
  {
    label: 'Leads',
    href: '/dashboard/leads',
    icon: Users,
  },
  {
    label: 'Agents',
    href: '/dashboard/agents',
    icon: Bot,
  },
  {
    label: 'Website',
    href: '/dashboard/website',
    icon: Globe,
  },
  {
    label: 'Tickets',
    href: '/dashboard/tickets',
    icon: MessageSquare,
  },
  {
    label: 'Notifications',
    href: '/dashboard/notifications',
    icon: Bell,
  },
  {
    label: 'Billing',
    href: '/dashboard/billing',
    icon: CreditCard,
  },
  {
    label: 'Settings',
    href: '/dashboard/settings',
    icon: Settings,
  },
]
