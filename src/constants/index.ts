import { type LucideIcon } from 'lucide-react'
import { PERMISSION_DEFINITIONS } from '@/lib/permissions'

export const APP_NAME = 'AI Real Estate Agent'
export const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'

export interface NavLink {
  label: string
  href: string
  icon: LucideIcon
}

export const NAV_LINKS: NavLink[] = PERMISSION_DEFINITIONS.map(({ label, href, icon }) => ({ label, href, icon }))
