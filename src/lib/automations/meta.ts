/**
 * Presentation metadata for triggers and steps.
 *
 * Kept free of React imports so both the API routes (for validation
 * messages) and the dashboard can use it.
 */

import type { AutomationStepType, AutomationTriggerType } from './types'

export interface TriggerMeta {
  label: string
  description: string
  /** Lucide icon name resolved by the UI. */
  icon: string
  color: string
}

export const TRIGGER_META: Record<AutomationTriggerType, TriggerMeta> = {
  new_message_received: {
    label: 'New message received',
    description: 'Runs on every inbound WhatsApp message from a contact.',
    icon: 'MessageCircle',
    color: '#4f46e5',
  },
  first_inbound_message: {
    label: 'First message from a contact',
    description: "Runs once, the first time a contact ever messages you.",
    icon: 'Sparkles',
    color: '#0ea5e9',
  },
  keyword_match: {
    label: 'Keyword match',
    description: 'Runs when the message contains (or equals) one of your keywords.',
    icon: 'Search',
    color: '#8b5cf6',
  },
  new_contact_created: {
    label: 'New contact created',
    description: 'Runs when a brand-new WhatsApp contact lands in the inbox.',
    icon: 'UserPlus',
    color: '#06b6d4',
  },
  conversation_assigned: {
    label: 'Conversation assigned',
    description: 'Runs when a conversation is assigned to a team member.',
    icon: 'UserCheck',
    color: '#14b8a6',
  },
  tag_added: {
    label: 'Tag added',
    description: 'Runs when a specific tag is attached to a contact.',
    icon: 'Tag',
    color: '#f59e0b',
  },
  appointment_booked: {
    label: 'Viewing booked',
    description: 'Runs when a viewing is booked for this contact’s number.',
    icon: 'CalendarCheck',
    color: '#10b981',
  },
  ai_handoff: {
    label: 'AI hands over to a human',
    description: 'Runs when the AI assistant escalates the conversation.',
    icon: 'Bot',
    color: '#ef4444',
  },
}

export const TRIGGER_ORDER: AutomationTriggerType[] = [
  'new_message_received',
  'first_inbound_message',
  'keyword_match',
  'new_contact_created',
  'tag_added',
  'conversation_assigned',
  'appointment_booked',
  'ai_handoff',
]

export interface StepMeta {
  label: string
  description: string
  icon: string
  /** Accent colour for the step card's left border. */
  color: string
  /** Steps that need a contact to act on. */
  needsContact: boolean
}

export const STEP_META: Record<AutomationStepType, StepMeta> = {
  send_message: {
    label: 'Send WhatsApp message',
    description: 'Sends a text reply through your connected WhatsApp number.',
    icon: 'MessageSquare',
    color: '#4f46e5',
    needsContact: true,
  },
  send_template: {
    label: 'Send template',
    description: 'Sends an approved Meta template (works outside the 24h window).',
    icon: 'FileText',
    color: '#4f46e5',
    needsContact: true,
  },
  add_tag: {
    label: 'Add tag',
    description: 'Attaches a tag to the contact.',
    icon: 'Tag',
    color: '#f59e0b',
    needsContact: true,
  },
  remove_tag: {
    label: 'Remove tag',
    description: 'Detaches a tag from the contact.',
    icon: 'TagIcon',
    color: '#f59e0b',
    needsContact: true,
  },
  assign_conversation: {
    label: 'Assign conversation',
    description: 'Routes the thread to a team member.',
    icon: 'UserCheck',
    color: '#14b8a6',
    needsContact: true,
  },
  update_contact_field: {
    label: 'Update contact field',
    description: 'Writes a value to a contact field or custom field.',
    icon: 'PencilLine',
    color: '#0ea5e9',
    needsContact: true,
  },
  update_lead_status: {
    label: 'Update lead status',
    description: 'Moves the linked CRM lead along your pipeline.',
    icon: 'TrendingUp',
    color: '#10b981',
    needsContact: true,
  },
  set_conversation_status: {
    label: 'Set conversation status',
    description: 'Marks the thread open, pending, or closed.',
    icon: 'Inbox',
    color: '#64748b',
    needsContact: true,
  },
  pause_ai: {
    label: 'Pause AI assistant',
    description: 'Stops the AI answering this thread until a human resumes it.',
    icon: 'BotOff',
    color: '#ef4444',
    needsContact: true,
  },
  resume_ai: {
    label: 'Resume AI assistant',
    description: 'Re-arms the AI on this thread and resets the reply counter.',
    icon: 'Bot',
    color: '#10b981',
    needsContact: true,
  },
  notify_team: {
    label: 'Notify the team',
    description: 'Creates a dashboard notification for your team.',
    icon: 'Bell',
    color: '#f97316',
    needsContact: false,
  },
  wait: {
    label: 'Wait',
    description: 'Pauses the run, then continues later.',
    icon: 'Hourglass',
    color: '#94a3b8',
    needsContact: false,
  },
  condition: {
    label: 'If / else',
    description: 'Branches the run based on a check.',
    icon: 'GitBranch',
    color: '#eab308',
    needsContact: false,
  },
  send_webhook: {
    label: 'Send webhook',
    description: 'POSTs the run context to an external URL.',
    icon: 'Webhook',
    color: '#7c3aed',
    needsContact: false,
  },
}

export const STEP_ORDER: AutomationStepType[] = [
  'send_message',
  'send_template',
  'add_tag',
  'remove_tag',
  'assign_conversation',
  'update_contact_field',
  'update_lead_status',
  'set_conversation_status',
  'pause_ai',
  'resume_ai',
  'notify_team',
  'wait',
  'condition',
  'send_webhook',
]

export function triggerMeta(t: string): TriggerMeta {
  return (
    TRIGGER_META[t as AutomationTriggerType] || {
      label: t,
      description: '',
      icon: 'Zap',
      color: '#64748b',
    }
  )
}

export function stepMeta(t: string): StepMeta {
  return (
    STEP_META[t as AutomationStepType] || {
      label: t,
      description: '',
      icon: 'Zap',
      color: '#64748b',
      needsContact: false,
    }
  )
}

/** Blank config for a freshly added step. */
export function blankStepConfig(type: AutomationStepType): Record<string, unknown> {
  switch (type) {
    case 'send_message':
      return { text: '' }
    case 'send_template':
      return { template_name: '', language: 'en_US', parameters: [] }
    case 'add_tag':
    case 'remove_tag':
      return { tag_id: '' }
    case 'assign_conversation':
      return { mode: 'owner' }
    case 'update_contact_field':
      return { field: 'name', value: '' }
    case 'update_lead_status':
      return { status: 'contacted' }
    case 'set_conversation_status':
      return { status: 'pending' }
    case 'notify_team':
      return { title: '', description: '' }
    case 'wait':
      return { amount: 10, unit: 'minutes' }
    case 'condition':
      return { subject: 'message_content', operand: '', value: '' }
    case 'send_webhook':
      return { url: '', body_template: '' }
    default:
      return {}
  }
}

export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return 'never'
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return 'never'
  const diff = Math.round((Date.now() - then) / 1000)
  if (diff < 60) return 'just now'
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
  if (diff < 2_592_000) return `${Math.floor(diff / 86400)}d ago`
  return new Date(iso).toLocaleDateString()
}
