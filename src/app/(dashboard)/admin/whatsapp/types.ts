import type { InteractiveMessage } from '@/lib/whatsapp/interactive'

export interface PublicConfig {
  id: string | null
  business_id: string
  phone_number_id: string | null
  waba_id: string | null
  display_phone_number: string | null
  verified_name: string | null
  verify_token: string
  webhook_url: string
  is_active: boolean
  auto_reply: boolean
  ai_agent_id: string | null
  connection_status: 'disconnected' | 'connected' | 'error'
  last_error: string | null
  last_verified_at: string | null
  has_access_token: boolean
  access_token_preview: string | null
  has_app_secret: boolean
  source: 'database' | 'environment' | 'none'
}

export interface AgentOption {
  id: string
  name: string
  description: string | null
}

export type MessageSender = 'user' | 'bot' | 'agent'
export type MessageStatus = 'pending' | 'sent' | 'delivered' | 'read' | 'failed'

export interface Message {
  id: string
  contact_id: string
  business_id: string
  sender: MessageSender
  content: string
  message_type: string
  media_url: string | null
  wa_message_id: string | null
  reply_to_wa_message_id?: string | null
  quoted_message?: { content: string; sender: MessageSender } | null
  interactive_data?: InteractiveMessage | null
  reactions?: { emoji: string; actor: 'customer' | 'business' }[]
  status: MessageStatus
  error_message: string | null
  timestamp: string
}

export interface Conversation {
  id: string
  business_id: string
  phone_number: string
  wa_user_id?: string | null
  wa_username?: string | null
  name: string | null
  email: string | null
  company: string | null
  lead_id: string | null
  status: 'open' | 'pending' | 'closed'
  assigned_to: string | null
  assigned_at?: string | null
  assignment_source?: string | null
  ai_handoff_summary?: string | null
  assignee: { user_id: string; full_name: string | null; available?: boolean | null } | null
  system_tag: { key: string; label: string | null; color: string }
  tags: { id: string; name: string; color: string }[]
  bot_status: 'active' | 'paused'
  unread_count: number
  last_message_at: string | null
  last_inbound_at: string | null
  created_at: string
  last_message: {
    content: string
    sender: MessageSender
    status: MessageStatus
    message_type: string
    timestamp: string
  } | null
}

export interface TestCheck {
  name: string
  ok: boolean
  detail: string
}

export interface Tag {
  id: string
  name: string
  color: string
}

export interface ContactNote {
  id: string
  contact_id: string
  business_id: string
  author_id: string | null
  body: string
  created_at: string
}

export interface QuickReply {
  id: string
  business_id: string
  shortcut: string
  body: string
  interactive_data?: InteractiveMessage | null
  created_at: string
}

export interface LeadRef {
  version?: number
  id: string
  name: string
  email: string | null
  phone: string | null
  source: string | null
  notes: string | null
}

export type ConversationStatus = 'open' | 'pending' | 'closed'
export type InboxFilter = ConversationStatus | 'all' | 'unread' | 'waiting' | 'expiring' | 'unassigned'
