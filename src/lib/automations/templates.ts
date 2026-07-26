/**
 * Starter automations. Each one is a complete, valid rule the user can
 * activate immediately or edit in the builder first.
 *
 * The shape mirrors wacrm's template seeds (flat steps with parent_index /
 * branch), which `steps-tree.ts` folds into the nested tree on save.
 */

import type { AutomationTriggerType, BuilderStepInput } from './types'

export type TemplateSlug =
  | 'instant_welcome'
  | 'after_hours'
  | 'buyer_qualifier'
  | 'viewing_follow_up'
  | 'handoff_alert'

export interface AutomationTemplate {
  slug: TemplateSlug
  name: string
  description: string
  icon: string
  trigger_type: AutomationTriggerType
  trigger_config: Record<string, unknown>
  /** Steps that reference a tag are seeded blank — the builder asks for one. */
  steps: BuilderStepInput[]
}

export const AUTOMATION_TEMPLATES: Record<TemplateSlug, AutomationTemplate> = {
  instant_welcome: {
    slug: 'instant_welcome',
    name: 'Instant welcome',
    description: 'Greet first-time enquirers within seconds, before an agent picks up.',
    icon: 'Sparkles',
    trigger_type: 'first_inbound_message',
    trigger_config: {},
    steps: [
      {
        step_type: 'send_message',
        step_config: {
          text:
            'Hi! 👋 Thanks for getting in touch. One of our property specialists will be with you shortly — in the meantime, feel free to tell us the area, budget and number of bedrooms you have in mind.',
        },
      },
      { step_type: 'set_conversation_status', step_config: { status: 'open' } },
    ],
  },

  after_hours: {
    slug: 'after_hours',
    name: 'After-hours reply',
    description: 'Set expectations when a message lands outside office hours.',
    icon: 'Moon',
    trigger_type: 'new_message_received',
    trigger_config: {},
    steps: [
      {
        step_type: 'condition',
        step_config: { subject: 'time_of_day', operand: '18:00-09:00' },
      },
      {
        step_type: 'send_message',
        step_config: {
          text:
            "Thanks for your message! Our office is closed right now (we're open 9am–6pm). We'll reply first thing in the morning.",
        },
        parent_index: 0,
        branch: 'yes',
      },
      {
        step_type: 'set_conversation_status',
        step_config: { status: 'pending' },
        parent_index: 0,
        branch: 'yes',
      },
    ],
  },

  buyer_qualifier: {
    slug: 'buyer_qualifier',
    name: 'Hot buyer qualifier',
    description: 'Spot buying intent, tag the lead and route it to a human fast.',
    icon: 'Flame',
    trigger_type: 'keyword_match',
    trigger_config: {
      keywords: ['viewing', 'price', 'mortgage', 'offer', 'buy'],
      match_type: 'contains',
    },
    steps: [
      {
        step_type: 'send_message',
        step_config: {
          text:
            "Great question — happy to help! To get you the right numbers, could you confirm the property you're interested in and whether you'd like to arrange a viewing?",
        },
      },
      { step_type: 'update_lead_status', step_config: { status: 'qualified' } },
      { step_type: 'assign_conversation', step_config: { mode: 'owner' } },
      {
        step_type: 'notify_team',
        step_config: {
          title: 'Hot lead on WhatsApp',
          description: 'A contact mentioned buying intent — jump into the inbox.',
        },
      },
    ],
  },

  viewing_follow_up: {
    slug: 'viewing_follow_up',
    name: 'Viewing follow-up',
    description: 'Check in a day after a booked viewing to keep the deal warm.',
    icon: 'CalendarCheck',
    trigger_type: 'appointment_booked',
    trigger_config: {},
    steps: [
      {
        step_type: 'send_message',
        step_config: {
          text:
            "You're booked in — we've sent the details across. If anything changes just reply here and we'll rearrange.",
        },
      },
      { step_type: 'wait', step_config: { amount: 1, unit: 'days' } },
      {
        step_type: 'send_message',
        step_config: {
          text:
            'Just checking in — how did you find the property? Happy to answer any questions or line up something similar.',
        },
      },
    ],
  },

  handoff_alert: {
    slug: 'handoff_alert',
    name: 'AI handover alert',
    description: 'When the AI escalates, queue the thread and alert the team.',
    icon: 'Bot',
    trigger_type: 'ai_handoff',
    trigger_config: {},
    steps: [
      { step_type: 'set_conversation_status', step_config: { status: 'pending' } },
      { step_type: 'assign_conversation', step_config: { mode: 'owner' } },
      {
        step_type: 'notify_team',
        step_config: {
          title: 'AI handed a conversation over',
          description: 'A WhatsApp conversation needs a human reply.',
        },
      },
    ],
  },
}

export const TEMPLATE_ORDER: TemplateSlug[] = [
  'instant_welcome',
  'buyer_qualifier',
  'after_hours',
  'viewing_follow_up',
  'handoff_alert',
]

export function getTemplate(slug: string): AutomationTemplate | null {
  return AUTOMATION_TEMPLATES[slug as TemplateSlug] ?? null
}
