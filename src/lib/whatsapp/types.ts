/**
 * Meta WhatsApp Cloud API — shared types.
 * Reference: https://developers.facebook.com/docs/whatsapp/cloud-api/webhooks/payload-examples
 */

export const GRAPH_API_VERSION = process.env.WHATSAPP_GRAPH_VERSION || 'v21.0'
export const GRAPH_API_BASE = `https://graph.facebook.com/${GRAPH_API_VERSION}`

/** Row shape of `public.whatsapp_config`. */
export interface WhatsAppConfig {
  id: string
  business_id: string
  phone_number_id: string | null
  waba_id: string | null
  access_token: string | null
  app_secret: string | null
  verify_token: string
  display_phone_number: string | null
  verified_name: string | null
  webhook_url: string | null
  is_active: boolean
  auto_reply: boolean
  ai_agent_id: string | null
  connection_status: 'disconnected' | 'connected' | 'error'
  last_error: string | null
  last_verified_at: string | null
  created_at?: string
  updated_at?: string
}

/** Config shape safe to hand back to the browser (token never leaves the server). */
export interface PublicWhatsAppConfig {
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

export type MessageDirection = 'inbound' | 'outbound'
export type MessageSender = 'user' | 'bot' | 'agent'
export type MessageStatus = 'pending' | 'sent' | 'delivered' | 'read' | 'failed'

export type SupportedMessageType =
  | 'text'
  | 'image'
  | 'audio'
  | 'video'
  | 'document'
  | 'sticker'
  | 'location'
  | 'contacts'
  | 'button'
  | 'interactive'
  | 'reaction'
  | 'order'
  | 'system'
  | 'unsupported'
  | 'unknown'

export interface StoredMessage {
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
  reply_to_message_id?: string | null
  interactive_payload?: InteractiveMessagePayload | null
  timestamp: string
}

export interface InteractiveMessagePayload {
  type: 'button' | 'list'
  bodyText: string
  buttons?: Array<{ id: string; title: string }>
  headerText?: string
  footerText?: string
}

export interface MessageReaction {
  id: string
  message_id: string
  actor_type: 'customer' | 'agent'
  actor_id: string | null
  emoji: string
}

export type ConversationStatus = 'open' | 'pending' | 'closed'

export interface StoredContact {
  id: string
  business_id: string
  phone_number: string
  name: string | null
  email: string | null
  company: string | null
  lead_id: string | null
  status: ConversationStatus
  assigned_to: string | null
  assigned_at: string | null
  assignment_source: string | null
  assignment_listing_id: string | null
  closed_at: string | null
  ai_handoff_summary: string | null
  bot_status: 'active' | 'paused'
  ai_reply_count: number
  ai_autoreply_disabled: boolean
  unread_count: number
  last_message_at: string | null
  last_inbound_at: string | null
  created_at: string
}

/* ------------------------------------------------------------------ */
/* Webhook payload                                                     */
/* ------------------------------------------------------------------ */

export interface WebhookProfile {
  name?: string
}

export interface WebhookContact {
  profile?: WebhookProfile
  wa_id: string
}

export interface WebhookMedia {
  id?: string
  mime_type?: string
  sha256?: string
  caption?: string
  filename?: string
  voice?: boolean
}

export interface WebhookLocation {
  latitude?: number
  longitude?: number
  name?: string
  address?: string
}

export interface WebhookInteractive {
  type?: string
  button_reply?: { id: string; title: string }
  list_reply?: { id: string; title: string; description?: string }
}

export interface WebhookMessage {
  id: string
  from: string
  timestamp: string
  type: SupportedMessageType
  text?: { body: string }
  image?: WebhookMedia
  audio?: WebhookMedia
  video?: WebhookMedia
  document?: WebhookMedia
  sticker?: WebhookMedia
  location?: WebhookLocation
  contacts?: unknown[]
  button?: { text?: string; payload?: string }
  interactive?: WebhookInteractive
  reaction?: { emoji?: string; message_id?: string }
  errors?: Array<{ code: number; title: string; message?: string; error_data?: { details?: string } }>
  context?: { from?: string; id?: string; forwarded?: boolean }
}

export interface WebhookStatus {
  id: string
  status: 'sent' | 'delivered' | 'read' | 'failed'
  timestamp: string
  recipient_id: string
  conversation?: { id: string; origin?: { type?: string }; expiration_timestamp?: string }
  pricing?: { billable?: boolean; category?: string; pricing_model?: string }
  errors?: Array<{ code: number; title: string; message?: string; error_data?: { details?: string } }>
}

export interface WebhookValue {
  messaging_product?: string
  metadata?: {
    display_phone_number?: string
    phone_number_id?: string
  }
  contacts?: WebhookContact[]
  messages?: WebhookMessage[]
  statuses?: WebhookStatus[]
  errors?: Array<{ code: number; title: string; message?: string }>
}

export interface WebhookChange {
  field: string
  value: WebhookValue
}

export interface WebhookEntry {
  id: string
  changes?: WebhookChange[]
}

export interface WebhookPayload {
  object?: string
  entry?: WebhookEntry[]
}

/* ------------------------------------------------------------------ */
/* Graph API responses                                                 */
/* ------------------------------------------------------------------ */

export interface GraphError {
  message: string
  type?: string
  code?: number
  error_subcode?: number
  error_data?: { details?: string }
  fbtrace_id?: string
}

export interface GraphSendResponse {
  messaging_product?: string
  contacts?: Array<{ input: string; wa_id: string }>
  messages?: Array<{ id: string; message_status?: string }>
  error?: GraphError
}

export interface GraphPhoneNumber {
  id: string
  display_phone_number?: string
  verified_name?: string
  quality_rating?: string
  code_verification_status?: string
  platform_type?: string
  throughput?: { level?: string }
  error?: GraphError
}
