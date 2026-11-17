/**
 * The `general` toolbox — always loaded (section 6.3, "Everywhere" row).
 *
 * Phase 2 ships six of its seven tools; `mark_notifications_read` is a change
 * tool and arrives with phase 3's confirmation boxes. Every tool here either
 * reads through the caller's own session or returns a browser effect — none
 * of them writes.
 */

import { z } from 'zod'
import { SchemaType, type FunctionDeclaration } from '@google/generative-ai'
import {
  PERMISSION_DEFINITIONS,
  permissionForHref,
  permissionLabel,
  type PermissionAccess,
} from '@/lib/permissions'
import { COMMANDS, type CommandItem } from '@/lib/search/registry'
import { ACCENT_IDS, normalizeHex } from '@/lib/themes'
import { isFontId } from '@/lib/fonts'
import { dayRangeFor, loadDashboardBrief } from '@/lib/crm/brief'
import { requirementSatisfied } from '../authorize'
import { MAX_OPEN_TOOLBOXES } from '../toolboxes'
import type { AssistantTool, PreferenceKey, Toolbox } from '../types'

const TOOLBOX_IDS = [
  'clients',
  'viewings',
  'listings',
  'whatsapp',
  'tickets',
  'logs',
  'ai_agent',
  'flows',
  'widget',
  'website',
  'team',
  'settings',
] as const

/** Registry destinations the assistant may navigate to (section 5.4). */
function navigableCommands(session: Parameters<typeof requirementSatisfied>[1]): CommandItem[] {
  return COMMANDS.filter((item) => {
    if (!item.href?.startsWith('/')) return false
    // Mirrors global-search.tsx: owner-only entries and the area's permission.
    if ((item.id === 'invite-member' || item.id === 'team-members') && !session.isOwner) return false
    const permission = permissionForHref(item.href)
    if (!permission) return true
    return requirementSatisfied(
      { permission, level: item.kind === 'action' ? 'full' : 'view' },
      session
    )
  })
}

/** A boolean display preference arrives as a string; normalise it. */
function parseBooleanValue(value: string): string | null {
  const lower = value.trim().toLowerCase()
  if (['true', 'on', 'yes', '1'].includes(lower)) return 'true'
  if (['false', 'off', 'no', '0'].includes(lower)) return 'false'
  return null
}

function validPreferenceValue(key: string, raw: string): string | null {
  const value = raw.trim()
  switch (key) {
    case 'theme':
      return value === 'light' || value === 'dark' ? value : null
    case 'font':
      return isFontId(value) ? value : null
    case 'accent': {
      if (value === 'monochrome') return value
      if (ACCENT_IDS.includes(value)) return value
      if (value.startsWith('custom:') && normalizeHex(value.slice('custom:'.length))) return value
      return normalizeHex(value) ? value : null
    }
    case 'compact_mode':
    case 'dock_navigation':
    case 'sticky_sidebar':
    case 'sidebar_collapsed':
      return parseBooleanValue(value)
    default:
      return null
  }
}

export type OpenToolboxArgs = { toolbox: (typeof TOOLBOX_IDS)[number] }

export const openToolbox: AssistantTool<OpenToolboxArgs> = {
  name: 'open_toolbox',
  toolbox: 'general',
  description:
    'Open another toolbox for the rest of this conversation. Its tools become available from the next round.',
  declaration: (ctx) => ({
    name: 'open_toolbox',
    description: 'Open another toolbox so its tools can be used from the next round.',
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        toolbox: {
          type: SchemaType.STRING,
          format: 'enum',
          enum: ctx.openableToolboxes.filter(
            (toolbox) => toolbox !== 'general' && !ctx.openToolboxes.includes(toolbox)
          ),
          description: 'The toolbox to open.',
        },
      },
      required: ['toolbox'],
    },
  }) as FunctionDeclaration,
  schema: z.object({ toolbox: z.enum(TOOLBOX_IDS) }),
  requires: { any: true },
  kind: 'read',
  async run(ctx, args) {
    const toolbox: Toolbox = args.toolbox
    if (!ctx.openableToolboxes.includes(toolbox)) {
      return { ok: false, message: `You do not have access to the ${toolbox} toolbox.` }
    }
    if (ctx.openToolboxes.includes(toolbox)) {
      return { ok: true, message: `The ${toolbox} toolbox is already open.` }
    }
    if (ctx.openToolboxes.length >= MAX_OPEN_TOOLBOXES) {
      return {
        ok: false,
        message: `Four toolboxes are already open; close one before opening ${toolbox}.`,
      }
    }
    ctx.openToolboxes.push(toolbox)
    return { ok: true, message: `The ${toolbox} toolbox is open from this round on.`, data: { toolbox } }
  },
}

export const navigate: AssistantTool<{ destination: string }> = {
  name: 'navigate',
  toolbox: 'general',
  description: 'Open a dashboard page, tab or "new …" form in the user’s browser.',
  declaration: (ctx) => ({
    name: 'navigate',
    description: 'Open a dashboard page, tab or form. The destination is one of the listed ids.',
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        destination: {
          type: SchemaType.STRING,
          format: 'enum',
          enum: navigableCommands(ctx.session).map((item) => item.id),
          description: navigableCommands(ctx.session)
            .map((item) => `${item.id} → ${item.label}`)
            .join('; '),
        },
      },
      required: ['destination'],
    },
  }) as FunctionDeclaration,
  schema: z.object({ destination: z.string().min(1).max(80) }),
  requires: { any: true },
  kind: 'client',
  async run(ctx, args) {
    const item = navigableCommands(ctx.session).find((command) => command.id === args.destination)
    if (!item) {
      return { ok: false, message: `There is no page with the id "${args.destination}".` }
    }
    ctx.effects.push({ type: 'navigate', href: item.href })
    return { ok: true, message: `Opening ${item.label}.` }
  },
}

export const setDisplayPreference: AssistantTool<{ key: PreferenceKey; value: string }> = {
  name: 'set_display_preference',
  toolbox: 'general',
  description:
    'Change how the dashboard looks for this user: theme, accent colour, font, compact mode, bottom dock, sticky or collapsed sidebar. Saved to their settings.',
  declaration: {
    name: 'set_display_preference',
    description: 'Set a display preference. Values are exact: theme light|dark; booleans true|false.',
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        key: {
          type: SchemaType.STRING,
          format: 'enum',
          enum: ['theme', 'accent', 'font', 'compact_mode', 'dock_navigation', 'sticky_sidebar', 'sidebar_collapsed'],
          description: 'Which preference to set.',
        },
        value: { type: SchemaType.STRING, description: 'The new value, e.g. "dark", "true", "custom:#7c3aed".' },
      },
      required: ['key', 'value'],
    },
  },
  schema: z.object({
    key: z.enum(['theme', 'accent', 'font', 'compact_mode', 'dock_navigation', 'sticky_sidebar', 'sidebar_collapsed']),
    value: z.string().min(1).max(64),
  }),
  requires: { any: true },
  kind: 'client',
  async run(ctx, args) {
    const value = validPreferenceValue(args.key, args.value)
    if (value === null) {
      return { ok: false, message: `"${args.value}" is not a valid value for ${args.key}.` }
    }
    ctx.effects.push({ type: 'preference', key: args.key, value })
    return { ok: true, message: `${args.key} is now ${value}.` }
  },
}

export const getMyAccess: AssistantTool<Record<string, never>> = {
  name: 'get_my_access',
  toolbox: 'general',
  description: 'What the person asking can see and do in this workspace, page by page.',
  declaration: {
    name: 'get_my_access',
    description: 'List the caller’s access level for every area of the CRM.',
    parameters: { type: SchemaType.OBJECT, properties: {} },
  },
  schema: z.object({}).strict(),
  requires: { any: true },
  kind: 'read',
  async run(ctx) {
    const { permissions, isOwner } = ctx.session
    if (isOwner) {
      return { ok: true, message: 'Owner: full access everywhere.', data: { isOwner: true } }
    }
    const groups: Record<PermissionAccess, string[]> = { none: [], view: [], full: [] }
    for (const definition of PERMISSION_DEFINITIONS) {
      groups[permissions[definition.key]].push(definition.label)
    }
    const lines = (['full', 'view', 'none'] as PermissionAccess[])
      .filter((level) => groups[level].length)
      .map((level) => `${permissionLabel(level)}: ${groups[level].join(', ')}`)
    return {
      ok: true,
      message: lines.join('; ') + '.',
      data: { isOwner: false, permissions },
    }
  },
}

export const getTodayBrief: AssistantTool<Record<string, never>> = {
  name: 'get_today_brief',
  toolbox: 'general',
  description:
    'Today’s brief: viewings today, completed, unread messages, follow-ups, unpublished listings, and yesterday’s numbers.',
  declaration: {
    name: 'get_today_brief',
    description: 'Fetch the dashboard’s Today’s Brief counts for the caller.',
    parameters: { type: SchemaType.OBJECT, properties: {} },
  },
  schema: z.object({}).strict(),
  requires: { permission: 'overview', level: 'view' },
  kind: 'read',
  async run(ctx) {
    const { businessId, userId, isOwner, timezone } = ctx.session
    const range = dayRangeFor(ctx.now, timezone)
    const brief = await loadDashboardBrief(ctx.session.db, { businessId, userId, isOwner }, range)
    const { today, yesterday } = brief
    const message = [
      `Today: ${today.viewings} viewing(s) scheduled, ${today.viewings_completed} completed, ${today.unread_messages} unread message(s), ${today.follow_ups} follow-up(s), ${today.unpublished_listings} unpublished listing(s).`,
      `Yesterday: ${yesterday.viewings_completed} viewing(s) completed, ${yesterday.new_leads} new lead(s)` +
        (yesterday.avg_response_minutes === null
          ? '.'
          : `, ${yesterday.avg_response_minutes} min average first response.`),
    ].join(' ')
    return { ok: true, message, data: brief as unknown as Record<string, unknown> }
  },
}

export const listNotifications: AssistantTool<{ unread_only?: boolean }> = {
  name: 'list_notifications',
  toolbox: 'general',
  description: 'The workspace’s recent notifications, newest first.',
  declaration: {
    name: 'list_notifications',
    description: 'List recent notifications for this workspace.',
    parameters: {
      type: SchemaType.OBJECT,
      properties: {
        unread_only: { type: SchemaType.BOOLEAN, description: 'Only notifications not yet read (default true).' },
      },
    },
  },
  schema: z.object({ unread_only: z.boolean().optional() }),
  requires: { permission: 'notifications', level: 'view' },
  kind: 'read',
  async run(ctx, args) {
    const unreadOnly = args.unread_only !== false
    let query = ctx.session.db
      .from('notifications')
      .select('id, type, title, description, is_read, created_at')
      .eq('business_id', ctx.session.businessId)
      .order('created_at', { ascending: false })
      .limit(20)
    if (unreadOnly) query = query.eq('is_read', false)
    const { data, error } = await query
    if (error) return { ok: false, message: `Notifications could not be read: ${error.message}` }
    const rows = (data || []) as Array<{
      id: string
      type: string
      title: string | null
      description: string | null
      is_read: boolean
      created_at: string
    }>
    if (!rows.length) return { ok: true, message: 'No unread notifications.', data: { count: 0 } }
    const message = rows
      .slice(0, 10)
      .map((row) => `${row.title || row.type}${row.description ? ` — ${row.description}` : ''}`)
      .join('; ')
    return {
      ok: true,
      message: `${rows.length} notification(s): ${message}${rows.length > 10 ? '; …' : ''}`,
      data: { count: rows.length, notifications: rows.slice(0, 10) },
    }
  },
}

/** The six phase-2 tools of the always-loaded toolbox. */
export const generalTools: AssistantTool[] = [
  openToolbox,
  navigate,
  setDisplayPreference,
  getMyAccess,
  getTodayBrief,
  listNotifications,
]
