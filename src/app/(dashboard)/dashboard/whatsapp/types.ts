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
  connection_status: 'disconnected' | 'connected' | 'error'
  last_error: string | null
  last_verified_at: string | null
  has_access_token: boolean
  access_token_preview: string | null
  has_app_secret: boolean
  source: 'database' | 'environment' | 'none'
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
  status: MessageStatus
  error_message: string | null
  timestamp: string
}

export interface Conversation {
  id: string
  business_id: string
  phone_number: string
  name: string | null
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
