'use client'

import {
  CheckCircle2,
  Clock,
  GitFork,
  Handshake,
  Inbox,
  ListChecks,
  MessageCircle,
  MousePointerClick,
  Paperclip,
  Play,
  Tag,
  type LucideIcon,
} from 'lucide-react'
import type { FlowNodeType } from '@/lib/flows/types'

export interface NodeMeta {
  label: string
  icon: LucideIcon
  color: string
  blurb: string
}

/** Presentation metadata for every node type the engine supports. */
export const NODE_META: Record<FlowNodeType, NodeMeta> = {
  start: { label: 'Start', icon: Play, color: '#059669', blurb: 'Entry marker' },
  send_message: { label: 'Send message', icon: MessageCircle, color: '#4f46e5', blurb: 'Plain WhatsApp text' },
  send_buttons: { label: 'Send buttons', icon: MousePointerClick, color: '#2563eb', blurb: 'Up to 3 quick replies' },
  send_list: { label: 'Send list', icon: ListChecks, color: '#7c3aed', blurb: 'Menu with up to 10 rows' },
  send_media: { label: 'Send media', icon: Paperclip, color: '#0891b2', blurb: 'Image, video, or document' },
  collect_input: { label: 'Collect input', icon: Inbox, color: '#0d9488', blurb: 'Ask and save the reply' },
  condition: { label: 'If / else', icon: GitFork, color: '#d97706', blurb: 'Branch on a value' },
  set_tag: { label: 'Tag contact', icon: Tag, color: '#db2777', blurb: 'Add or remove a tag' },
  delay: { label: 'Wait', icon: Clock, color: '#64748b', blurb: 'Pause before continuing' },
  handoff: { label: 'Handoff', icon: Handshake, color: '#ea580c', blurb: 'Pause the bot for a human' },
  end: { label: 'End', icon: CheckCircle2, color: '#475569', blurb: 'Complete the run' },
}

/** Types offered in the "add step" palette — `start` is implicit. */
export const NODE_TYPES = (Object.keys(NODE_META) as FlowNodeType[]).filter((t) => t !== 'start')

/** Sensible starting config so a freshly added node is close to valid. */
export function defaultConfig(type: FlowNodeType): Record<string, unknown> {
  switch (type) {
    case 'send_message':
      return { text: 'Thanks for your message!', next_node_key: '' }
    case 'send_buttons':
      return {
        text: 'How can we help?',
        buttons: [{ reply_id: 'option_1', title: 'Option 1', next_node_key: '' }],
      }
    case 'send_list':
      return {
        text: 'Choose from the list:',
        button_label: 'View options',
        sections: [{ title: 'Options', rows: [{ reply_id: 'row_1', title: 'Option 1', description: '', next_node_key: '' }] }],
      }
    case 'send_media':
      return { media_type: 'image', media_url: '', caption: '', next_node_key: '' }
    case 'collect_input':
      return { prompt: 'What should we know?', variable_name: 'answer', validation: 'any', next_node_key: '' }
    case 'condition':
      return { subject: 'variable', variable_name: 'answer', operator: 'contains', value: '', true_node_key: '', false_node_key: '' }
    case 'set_tag':
      return { action: 'add', tag: 'qualified', next_node_key: '' }
    case 'delay':
      return { minutes: 60, next_node_key: '' }
    case 'handoff':
      return { message: 'A team member will take it from here.', note: '' }
    case 'end':
      return { message: 'Thanks — we have everything we need.' }
    default:
      return { next_node_key: '' }
  }
}

export function slugify(input: string) {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 32) || 'node'
  )
}

export function NodeIcon({ type, size = 36 }: { type: FlowNodeType; size?: number }) {
  const meta = NODE_META[type]
  const Icon = meta.icon
  return (
    <div
      className="rounded-xl flex items-center justify-center shrink-0"
      style={{ width: size, height: size, background: `${meta.color}1a` }}
    >
      <Icon style={{ width: size * 0.5, height: size * 0.5, color: meta.color }} />
    </div>
  )
}
