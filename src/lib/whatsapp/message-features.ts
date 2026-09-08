/** Structured content retained alongside the existing plain-text transcript. */
export interface InteractiveContent {
  type: 'button' | 'list'
  headerText?: string
  footerText?: string
  buttons?: { id: string; title: string }[]
  buttonLabel?: string
  sections?: { title?: string; rows: { id: string; title: string; description?: string }[] }[]
}

export interface MessageFeatures {
  reply_to_wa_message_id?: string | null
  interactive_payload?: InteractiveContent | null
  customer_reaction?: string | null
  business_reaction?: string | null
}

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'] as const

export function canReact(message: { wa_message_id: string | null; status: string; message_type: string; timestamp: string }, now = Date.now()) {
  const time = new Date(message.timestamp).getTime()
  return Boolean(message.wa_message_id) && !['pending', 'failed'].includes(message.status) &&
    !['reaction', 'system', 'unsupported'].includes(message.message_type) &&
    Number.isFinite(time) && now - time < 30 * 24 * 60 * 60 * 1000
}
