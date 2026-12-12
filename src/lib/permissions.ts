import type { LucideIcon } from 'lucide-react'
import {
  BarChart3,
  Bell,
  Bot,
  Building2,
  Calendar,
  Code,
  Eye,
  Globe,
  LayoutDashboard,
  MessageCircle,
  MessageSquare,
  ScrollText,
  Settings,
  Users,
  UsersRound,
  Workflow,
} from 'lucide-react'

export type PermissionAccess = 'none' | 'view' | 'full'

export type PermissionKey =
  | 'overview'
  | 'listings'
  | 'viewings'
  | 'schedule'
  | 'clients'
  | 'logs'
  | 'ai_agent'
  | 'whatsapp'
  | 'flows'
  | 'widget'
  | 'website'
  | 'tickets'
  | 'notifications'
  | 'sales_agents'
  | 'settings'

export type PermissionSet = Record<PermissionKey, PermissionAccess>

export interface PermissionDefinition {
  key: PermissionKey
  label: string
  description: string
  href: string
  section: 'Operations' | 'Tools' | 'Administration'
  icon: LucideIcon
}

/**
 * The complete dashboard permission registry. Navigation, invitation cards,
 * direct-route guards and API checks all consume these same keys so a new page
 * cannot accidentally be hidden in one place but exposed in another.
 */
export const PERMISSION_DEFINITIONS: readonly PermissionDefinition[] = [
  { key: 'overview', label: 'Dashboard', description: 'Overview and performance metrics', href: '/admin', section: 'Operations', icon: LayoutDashboard },
  { key: 'listings', label: 'Listings', description: 'Property inventory and listing details', href: '/admin/listings', section: 'Operations', icon: Building2 },
  { key: 'viewings', label: 'Viewings', description: 'Appointment records and requests', href: '/admin/appointments', section: 'Operations', icon: Eye },
  { key: 'schedule', label: 'Schedule', description: 'Calendar and upcoming viewings', href: '/admin/calendar', section: 'Operations', icon: Calendar },
  { key: 'clients', label: 'Clients', description: 'Leads, contacts and client activity', href: '/admin/leads', section: 'Operations', icon: Users },
  { key: 'logs', label: 'Logs', description: 'Chat transcripts and activity history', href: '/admin/logs', section: 'Operations', icon: ScrollText },
  { key: 'ai_agent', label: 'AI Agent', description: 'AI setup, knowledge and usage', href: '/admin/agents', section: 'Tools', icon: Bot },
  { key: 'whatsapp', label: 'WhatsApp', description: 'Assigned inbox conversations', href: '/admin/whatsapp', section: 'Tools', icon: MessageCircle },
  { key: 'flows', label: 'Flows', description: 'Conversation automations and runs', href: '/admin/flows', section: 'Tools', icon: Workflow },
  { key: 'widget', label: 'Widget', description: 'Website chat widget and embed code', href: '/admin/widget', section: 'Tools', icon: Code },
  { key: 'website', label: 'Website', description: 'Public website builder', href: '/admin/website', section: 'Tools', icon: Globe },
  { key: 'tickets', label: 'Tickets', description: 'Support tickets and replies', href: '/admin/tickets', section: 'Tools', icon: MessageSquare },
  { key: 'notifications', label: 'Notifications', description: 'Workspace alerts and updates', href: '/admin/notifications', section: 'Administration', icon: Bell },
  { key: 'sales_agents', label: 'Sales Agents', description: 'Agent roster and performance', href: '/admin/sales-agents', section: 'Administration', icon: UsersRound },
  { key: 'settings', label: 'Settings', description: 'Account and workspace settings', href: '/admin/settings', section: 'Administration', icon: Settings },
] as const

export const PERMISSION_KEYS = PERMISSION_DEFINITIONS.map((item) => item.key) as PermissionKey[]

export const EMPTY_PERMISSIONS = Object.freeze(
  Object.fromEntries(PERMISSION_KEYS.map((key) => [key, 'none'])) as PermissionSet
)

export const FULL_PERMISSIONS = Object.freeze(
  Object.fromEntries(PERMISSION_KEYS.map((key) => [key, 'full'])) as PermissionSet
)

export function isPermissionAccess(value: unknown): value is PermissionAccess {
  return value === 'none' || value === 'view' || value === 'full'
}

export function normalizePermissions(value: unknown, owner = false): PermissionSet {
  if (owner) return { ...FULL_PERMISSIONS }
  const source = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  return Object.fromEntries(
    PERMISSION_KEYS.map((key) => [key, isPermissionAccess(source[key]) ? source[key] : 'none'])
  ) as PermissionSet
}

export function accessRank(access: PermissionAccess | null | undefined): number {
  return access === 'full' ? 2 : access === 'view' ? 1 : 0
}

export function hasPermission(
  permissions: Partial<PermissionSet> | null | undefined,
  key: PermissionKey,
  minimum: Exclude<PermissionAccess, 'none'> = 'view'
): boolean {
  return accessRank(permissions?.[key] ?? 'none') >= accessRank(minimum)
}

/** Longest-prefix route lookup. Query strings are ignored. */
export function permissionForHref(href: string): PermissionKey | null {
  const path = (href || '').split('?')[0].split('#')[0]
  if (!path.startsWith('/admin')) return null
  if (path === '/admin' || path === '/admin/' || path === '/admin/flow-mode') return 'overview'

  const match = [...PERMISSION_DEFINITIONS]
    .filter((definition) => definition.href !== '/admin' && path.startsWith(definition.href))
    .sort((a, b) => b.href.length - a.href.length)[0]

  // Backward-compatible route retained as a redirect/alias.
  if (path.startsWith('/admin/team')) return 'sales_agents'
  return match?.key ?? null
}

export function firstAccessibleHref(permissions: Partial<PermissionSet>): string | null {
  return PERMISSION_DEFINITIONS.find((definition) => hasPermission(permissions, definition.key))?.href ?? null
}

/** For old role-based rows while the migration is rolling out. */
export function legacyPermissionsForRole(role: string | null | undefined): PermissionSet {
  if (role === 'owner' || role === 'admin') return { ...FULL_PERMISSIONS }
  if (role === 'viewer') {
    return Object.fromEntries(PERMISSION_KEYS.map((key) => [key, 'view'])) as PermissionSet
  }
  if (role === 'agent') {
    return normalizePermissions({
      overview: 'view',
      listings: 'full',
      viewings: 'full',
      schedule: 'full',
      clients: 'full',
      logs: 'view',
      whatsapp: 'full',
      flows: 'full',
      tickets: 'full',
      notifications: 'view',
      sales_agents: 'view',
      settings: 'view',
    })
  }
  return { ...EMPTY_PERMISSIONS }
}

export function permissionLabel(access: PermissionAccess): string {
  if (access === 'full') return 'Full Access'
  if (access === 'view') return 'View only'
  return 'No access'
}
