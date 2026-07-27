/**
 * Per-node-type and per-trigger metadata, plus the default config a
 * freshly-added node starts with.
 *
 * Ported from wacrm's `src/components/flows/shared.tsx` and
 * `src/lib/automations/trigger-meta.ts`, merged into one module and
 * moved to `lib/` because both the builder and the flow list read it.
 *
 * Kept in lockstep with `FlowNodeType` / `FlowTriggerType` in
 * `./types.ts` — a divergence between the two is always a bug, so the
 * records below are typed as exhaustive `Record<…>` and TypeScript
 * fails the build if a type is added without its metadata.
 */

import {
  Bot,
  CalendarClock,
  Clock,
  FileText,
  Flag,
  GitFork,
  Hand,
  Image as ImageIcon,
  Inbox,
  KeyRound,
  LifeBuoy,
  ListChecks,
  ListPlus,
  MessageCircle,
  MousePointerClick,
  PlayCircle,
  Tag,
  UserPlus,
  Webhook,
  type LucideIcon,
} from 'lucide-react'

import type { FlowNodeType, FlowTriggerType } from './types'

export type NodeCategory = 'messaging' | 'logic' | 'flow'

/** Category labels and the order the add-node menu renders them in. */
export const NODE_CATEGORIES: { id: NodeCategory; label: string }[] = [
  { id: 'messaging', label: 'Messaging' },
  { id: 'logic', label: 'Logic & data' },
  { id: 'flow', label: 'Flow control' },
]

export interface NodeMeta {
  label: string
  icon: LucideIcon
  blurb: string
  category: NodeCategory
  /** Tailwind text colour for the node's icon chip. */
  color: string
  /** Tailwind classes for the node card's tinted surface. */
  tint: string
}

export const NODE_META: Record<FlowNodeType, NodeMeta> = {
  start: {
    label: 'Start',
    icon: PlayCircle,
    blurb: 'Entry point of the flow',
    category: 'flow',
    color: 'text-emerald-500',
    tint: 'bg-emerald-500/10 border-emerald-500/30',
  },
  send_message: {
    label: 'Send message',
    icon: MessageCircle,
    blurb: 'Sends a WhatsApp text message',
    category: 'messaging',
    color: 'text-sky-500',
    tint: 'bg-sky-500/10 border-sky-500/30',
  },
  send_buttons: {
    label: 'Send buttons',
    icon: ListChecks,
    blurb: 'Sends up to 3 quick-reply buttons',
    category: 'messaging',
    color: 'text-primary',
    tint: 'bg-primary/10 border-primary/30',
  },
  send_list: {
    label: 'Send list',
    icon: ListPlus,
    blurb: 'Sends a tappable list of options',
    category: 'messaging',
    color: 'text-indigo-500',
    tint: 'bg-indigo-500/10 border-indigo-500/30',
  },
  send_media: {
    label: 'Send media',
    icon: ImageIcon,
    blurb: 'Sends an image, video, or document',
    category: 'messaging',
    color: 'text-cyan-500',
    tint: 'bg-cyan-500/10 border-cyan-500/30',
  },
  send_template: {
    label: 'Send template',
    icon: FileText,
    blurb: 'Sends an approved Meta template',
    category: 'messaging',
    color: 'text-violet-500',
    tint: 'bg-violet-500/10 border-violet-500/30',
  },
  collect_input: {
    label: 'Collect input',
    icon: Inbox,
    blurb: 'Asks a question and saves the reply',
    category: 'logic',
    color: 'text-teal-500',
    tint: 'bg-teal-500/10 border-teal-500/30',
  },
  condition: {
    label: 'If / else',
    icon: GitFork,
    blurb: 'Branches on a rule',
    category: 'logic',
    color: 'text-fuchsia-500',
    tint: 'bg-fuchsia-500/10 border-fuchsia-500/30',
  },
  set_tag: {
    label: 'Tag contact',
    icon: Tag,
    blurb: 'Adds or removes a contact tag',
    category: 'logic',
    color: 'text-pink-500',
    tint: 'bg-pink-500/10 border-pink-500/30',
  },
  wait: {
    label: 'Wait',
    icon: Clock,
    blurb: 'Pauses the flow for a delay',
    category: 'logic',
    color: 'text-amber-500',
    tint: 'bg-amber-500/10 border-amber-500/30',
  },
  webhook: {
    label: 'Webhook',
    icon: Webhook,
    blurb: 'POSTs to an external URL',
    category: 'logic',
    color: 'text-orange-500',
    tint: 'bg-orange-500/10 border-orange-500/30',
  },
  create_ticket: {
    label: 'Create ticket',
    icon: LifeBuoy,
    blurb: 'Opens a support ticket for the contact',
    category: 'logic',
    color: 'text-rose-500',
    tint: 'bg-rose-500/10 border-rose-500/30',
  },
  handoff: {
    label: 'Handoff to agent',
    icon: UserPlus,
    blurb: 'Hands the conversation to a human',
    category: 'flow',
    color: 'text-amber-600',
    tint: 'bg-amber-500/10 border-amber-500/30',
  },
  end: {
    label: 'End',
    icon: Flag,
    blurb: 'Ends the flow',
    category: 'flow',
    color: 'text-muted-foreground',
    tint: 'bg-muted border-border',
  },
}

export interface TriggerMeta {
  label: string
  icon: LucideIcon
  blurb: string
  /** Tailwind classes for the pill on the flow list row. */
  pillClass: string
}

export const TRIGGER_META: Record<FlowTriggerType, TriggerMeta> = {
  inbound_message: {
    label: 'Any message',
    icon: MessageCircle,
    blurb: 'Runs when a contact sends any message and no other flow is running',
    pillClass: 'border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-300',
  },
  first_inbound_message: {
    label: 'First message',
    icon: Bot,
    blurb: "Runs on a contact's very first inbound message",
    pillClass: 'border-teal-500/30 bg-teal-500/10 text-teal-600 dark:text-teal-300',
  },
  keyword: {
    label: 'Keyword',
    icon: KeyRound,
    blurb: 'Runs when a message matches one of your keywords',
    pillClass: 'border-purple-500/30 bg-purple-500/10 text-purple-600 dark:text-purple-300',
  },
  new_contact: {
    label: 'New contact',
    icon: UserPlus,
    blurb: 'Runs when a contact is created',
    pillClass: 'border-primary/30 bg-primary/10 text-primary',
  },
  schedule: {
    label: 'Schedule',
    icon: CalendarClock,
    blurb: 'Runs on a recurring schedule',
    pillClass: 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300',
  },
  manual: {
    label: 'Manual',
    icon: MousePointerClick,
    blurb: 'Only runs when you start it for a contact',
    pillClass: 'border-slate-500/30 bg-slate-500/10 text-muted-foreground',
  },
}

export function triggerMeta(t: FlowTriggerType | string): TriggerMeta {
  return (
    TRIGGER_META[t as FlowTriggerType] ?? {
      label: t,
      icon: Hand,
      blurb: '',
      pillClass: 'border-slate-500/30 bg-slate-500/10 text-muted-foreground',
    }
  )
}

export const RUN_STATUS_META: Record<string, { label: string; pillClass: string }> = {
  active: { label: 'Active', pillClass: 'border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-300' },
  completed: {
    label: 'Completed',
    pillClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300',
  },
  handed_off: {
    label: 'Handed off',
    pillClass: 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300',
  },
  timed_out: { label: 'Timed out', pillClass: 'border-border bg-muted text-muted-foreground' },
  failed: {
    label: 'Failed',
    pillClass: 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-300',
  },
}

/**
 * Bucket node types by category, preserving both the category order and
 * the within-category order of the input. Empty categories are dropped.
 */
export function groupNodeTypesByCategory(
  types: readonly FlowNodeType[]
): { id: NodeCategory; label: string; types: FlowNodeType[] }[] {
  return NODE_CATEGORIES.map(({ id, label }) => ({
    id,
    label,
    types: types.filter((t) => NODE_META[t].category === id),
  })).filter((group) => group.types.length > 0)
}

/**
 * The config a newly added node of each type starts with. Empty-string
 * `next_node_key` is the "no target picked yet" sentinel the validator
 * and the canvas both understand.
 */
export function defaultConfigFor(type: FlowNodeType): Record<string, unknown> {
  switch (type) {
    case 'start':
      return { next_node_key: '' }
    case 'send_message':
      return { text: '', next_node_key: '' }
    case 'send_buttons':
      return {
        text: '',
        buttons: [{ reply_id: 'option_1', title: 'Option 1', next_node_key: '' }],
      }
    case 'send_list':
      return {
        text: '',
        button_label: 'View options',
        sections: [
          {
            title: 'Options',
            rows: [{ reply_id: 'row_1', title: 'Option 1', description: '', next_node_key: '' }],
          },
        ],
      }
    case 'send_media':
      return { media_type: 'image', media_url: '', caption: '', next_node_key: '' }
    case 'send_template':
      return { template_name: '', language: 'en_US', variables: {}, next_node_key: '' }
    case 'collect_input':
      return { prompt_text: '', var_key: '', validation: 'any', next_node_key: '' }
    case 'condition':
      return {
        subject: 'message_text',
        subject_key: '',
        operator: 'contains',
        value: '',
        true_next: '',
        false_next: '',
      }
    case 'set_tag':
      return { mode: 'add', tag_id: '', next_node_key: '' }
    case 'wait':
      return { amount: 1, unit: 'hours', next_node_key: '' }
    case 'webhook':
      return { url: '', headers: {}, body_template: '', save_response_as: '', next_node_key: '' }
    case 'create_ticket':
      return { subject: '', message: '', next_node_key: '' }
    case 'handoff':
      return { note: '' }
    case 'end':
      return {}
    default:
      return {}
  }
}

/** URL-safe slug used as the base for a generated node key. */
export function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'node'
  )
}

/** A node key not already used in `existing`, derived from `base`. */
export function uniqueNodeKey(base: string, existing: Iterable<string>): string {
  const taken = new Set(existing)
  const slug = slugify(base)
  if (!taken.has(slug)) return slug
  let i = 2
  while (taken.has(`${slug}_${i}`)) i += 1
  return `${slug}_${i}`
}

/** One-line summary of a node, shown on cards and canvas tiles. */
export function summarizeNode(nodeType: FlowNodeType, config: Record<string, unknown>): string {
  const c = config ?? {}
  const str = (v: unknown) => (typeof v === 'string' ? v : '')
  const truncate = (v: string, n = 60) => (v.length > n ? `${v.slice(0, n)}…` : v)

  switch (nodeType) {
    case 'start':
      return 'Flow entry point'
    case 'send_message':
      return truncate(str(c.text)) || 'No message text yet'
    case 'send_buttons': {
      const n = Array.isArray(c.buttons) ? c.buttons.length : 0
      return `${truncate(str(c.text), 40) || 'No body text'} · ${n} button${n === 1 ? '' : 's'}`
    }
    case 'send_list': {
      const rows = Array.isArray(c.sections)
        ? (c.sections as any[]).reduce((sum, s) => sum + (Array.isArray(s?.rows) ? s.rows.length : 0), 0)
        : 0
      return `${truncate(str(c.text), 40) || 'No body text'} · ${rows} row${rows === 1 ? '' : 's'}`
    }
    case 'send_media':
      return `${str(c.media_type) || 'media'} · ${truncate(str(c.media_url), 40) || 'no URL yet'}`
    case 'send_template':
      return str(c.template_name) || 'No template chosen'
    case 'collect_input':
      return `Saves to {{vars.${str(c.var_key) || '…'}}}`
    case 'condition':
      return `${str(c.subject) || 'subject'} ${str(c.operator) || ''} ${truncate(str(c.value), 24)}`.trim()
    case 'set_tag':
      return `${c.mode === 'remove' ? 'Remove' : 'Add'} tag`
    case 'wait':
      return `Wait ${c.amount ?? '?'} ${str(c.unit) || 'hours'}`
    case 'webhook':
      return truncate(str(c.url)) || 'No URL yet'
    case 'create_ticket':
      return truncate(str(c.subject)) || 'No subject yet'
    case 'handoff':
      return truncate(str(c.note)) || 'Hands off to a human agent'
    case 'end':
      return 'Ends the run'
    default:
      return ''
  }
}
