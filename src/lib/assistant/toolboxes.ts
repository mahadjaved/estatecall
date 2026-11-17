/**
 * Toolboxes: which of the 13 the caller may use, which one matches the page
 * they are on, and how a list sent by the browser is filtered again
 * (section 5.2). Pure — the "has tools" test lives in `registry.ts`, which
 * knows the catalogue.
 */

import type { PermissionKey } from '@/lib/permissions'
import type { AssistantSession, Toolbox } from './types'
import { requirementSatisfied } from './authorize'

/** How many toolboxes may be open at once (section 5.2). */
export const MAX_OPEN_TOOLBOXES = 4

type ToolboxRequirement = { any: true } | { permission: PermissionKey | PermissionKey[]; level: 'view' }

/**
 * Entry requirement per toolbox: the area's own permission at View. Owners
 * pass everything. `general` is always open, so it is `{ any: true }`.
 */
export const TOOLBOX_REQUIREMENTS: Record<Toolbox, ToolboxRequirement> = {
  general: { any: true },
  clients: { permission: 'clients', level: 'view' },
  viewings: { permission: ['viewings', 'schedule'], level: 'view' },
  listings: { permission: 'listings', level: 'view' },
  whatsapp: { permission: 'whatsapp', level: 'view' },
  tickets: { permission: 'tickets', level: 'view' },
  logs: { permission: 'logs', level: 'view' },
  ai_agent: { permission: 'ai_agent', level: 'view' },
  flows: { permission: 'flows', level: 'view' },
  widget: { permission: 'widget', level: 'view' },
  website: { permission: 'website', level: 'view' },
  team: { permission: 'sales_agents', level: 'view' },
  settings: { permission: 'settings', level: 'view' },
}

/**
 * The toolbox that matches a dashboard pathname. Longest prefix wins, so
 * `/admin/agents?tab=usage` is `ai_agent` and unknown paths are `general`
 * only (the toolbox the prompt always loads).
 */
const PATH_PREFIXES: Array<[string, Toolbox]> = [
  ['/admin/leads', 'clients'],
  ['/admin/appointments', 'viewings'],
  ['/admin/calendar', 'viewings'],
  ['/admin/listings', 'listings'],
  ['/admin/whatsapp', 'whatsapp'],
  ['/admin/tickets', 'tickets'],
  ['/admin/logs', 'logs'],
  ['/admin/agents', 'ai_agent'],
  ['/admin/flows', 'flows'],
  ['/admin/widget', 'widget'],
  ['/admin/website', 'website'],
  ['/admin/team', 'team'],
  ['/admin/sales-agents', 'team'],
  ['/admin/settings', 'settings'],
  ['/admin/notifications', 'general'],
]

export function toolboxForPathname(pathname: string): Toolbox {
  const path = pathname.split('?')[0]
  let match: Toolbox = 'general'
  for (const [prefix, toolbox] of PATH_PREFIXES) {
    if (path === prefix || path.startsWith(`${prefix}/`)) match = toolbox
  }
  return match
}

/** May this user open the toolbox at all? */
export function canOpenToolbox(toolbox: Toolbox, session: AssistantSession): boolean {
  return requirementSatisfied(TOOLBOX_REQUIREMENTS[toolbox], session)
}

/** Every toolbox this user may use (before the "has tools" filter). */
export function permittedToolboxes(session: AssistantSession): Toolbox[] {
  return (Object.keys(TOOLBOX_REQUIREMENTS) as Toolbox[]).filter((toolbox) =>
    canOpenToolbox(toolbox, session)
  )
}

/**
 * The open list for one message: re-checked against permissions, capped, with
 * `general` first and the caller's page toolbox always loaded alongside it.
 * The browser's list is a hint, never a grant (section 5.3).
 */
export function resolveOpenToolboxes(
  requested: readonly string[],
  session: AssistantSession
): Toolbox[] {
  const pageToolbox = toolboxForPathname(session.pathname)
  const open: Toolbox[] = ['general']
  const push = (toolbox: Toolbox) => {
    if (!open.includes(toolbox) && open.length < MAX_OPEN_TOOLBOXES) open.push(toolbox)
  }
  if (canOpenToolbox(pageToolbox, session)) push(pageToolbox)
  for (const value of requested) {
    const known = (Object.keys(TOOLBOX_REQUIREMENTS) as string[]).includes(value)
    if (!known) continue
    if (canOpenToolbox(value as Toolbox, session)) push(value as Toolbox)
  }
  return open
}
