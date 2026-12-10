/**
 * Persistence layer for WhatsApp conversations.
 *
 * Tables used (see supabase/migrations/rebuild_whatsapp.sql):
 *  - contacts  : one row per (business, phone number)
 *  - messages  : full transcript, inbound + outbound, with delivery status
 */

import { createServiceClient } from './supabase'
import type { InteractiveMessage } from './interactive'
import { normalizePhone } from './graph'
import type { MessageSender, MessageStatus, StoredContact, StoredMessage } from './types'

export interface UpsertContactInput {
  businessId: string
  phoneNumber: string
  name?: string | null
  waUserId?: string | null
  waUsername?: string | null
}

export interface UpsertContactResult {
  contact: StoredContact | null
  /**
   * True only when this call inserted the row. Flows with a
   * `new_contact` trigger fire on this edge, so it must not be true for
   * the find half of find-or-create, nor for the row we re-read after
   * losing an insert race to a concurrent webhook delivery.
   */
  created: boolean
}

/**
 * Find-or-create the contact, keeping the WhatsApp profile name fresh,
 * and report whether the row was newly inserted.
 */
export async function upsertContactDetailed({
  businessId,
  phoneNumber,
  name,
  waUserId,
  waUsername,
}: UpsertContactInput): Promise<UpsertContactResult> {
  const supabase = createServiceClient()
  if (!supabase) return { contact: null, created: false }

  const phone = normalizePhone(phoneNumber)
  if (waUserId) {
    const { data, error } = await supabase.rpc('resolve_whatsapp_contact', {
      p_business_id: businessId, p_phone: phone || null,
      p_user_id: waUserId, p_username: waUsername || null, p_name: name || null,
    })
    if (!error && data) return data as UpsertContactResult
    if (error) console.error('[whatsapp] identity resolution failed:', error.code)
    return { contact: null, created: false }
  }
  if (!phone) return { contact: null, created: false }

  const { data: existing } = await supabase
    .from('contacts')
    .select('*')
    .eq('business_id', businessId)
    .eq('phone_number', phone)
    .limit(1)
    .maybeSingle()

  if (existing) {
    const contact = existing as StoredContact
    if (name && name !== contact.name) {
      const { data: updated } = await supabase
        .from('contacts')
        .update({ name })
        .eq('id', contact.id)
        .select('*')
        .single()
      return { contact: (updated as StoredContact) || contact, created: false }
    }
    return { contact, created: false }
  }

  const { data: created, error } = await supabase
    .from('contacts')
    .insert({ business_id: businessId, phone_number: phone, name: name || null, bot_status: 'active' })
    .select('*')
    .single()

  if (error) {
    // Lost a race with a concurrent webhook delivery — re-read. The row
    // exists but *we* didn't create it, so `created` stays false and the
    // new_contact flow trigger fires exactly once.
    const { data: raced } = await supabase
      .from('contacts')
      .select('*')
      .eq('business_id', businessId)
      .eq('phone_number', phone)
      .limit(1)
      .maybeSingle()
    if (raced) return { contact: raced as StoredContact, created: false }
    console.error('[whatsapp] failed to upsert contact:', error.message)
    return { contact: null, created: false }
  }

  return { contact: created as StoredContact, created: true }
}

/** Find-or-create the contact. Thin wrapper for callers that don't care
 *  whether the row is new. */
export async function upsertContact(input: UpsertContactInput): Promise<StoredContact | null> {
  const { contact } = await upsertContactDetailed(input)
  return contact
}

export interface RecordMessageInput {
  contactId: string
  businessId: string
  sender: MessageSender
  /** Auth user responsible for a human-agent message (performance attribution). */
  senderUserId?: string | null
  content: string
  messageType?: string
  mediaUrl?: string | null
  waMediaId?: string | null
  mediaStoragePath?: string | null
  mediaFilename?: string | null
  mediaMime?: string | null
  waMessageId?: string | null
  replyToWaMessageId?: string | null
  status?: MessageStatus
  errorMessage?: string | null
  /** Reply id of the button / list row the customer tapped, if any.
   *  Lets flow runs and reporting query taps without re-parsing text. */
  interactiveReplyId?: string | null
  interactiveData?: InteractiveMessage
  timestamp?: string
}

/**
 * Insert a message. Meta retries webhook deliveries, so inbound messages are
 * de-duplicated on `wa_message_id` (unique index) — a duplicate returns the
 * existing row instead of erroring.
 */
export async function recordMessage(input: RecordMessageInput): Promise<StoredMessage | null> {
  return (await insertMessage(input)).message
}

/** Only the webhook that inserts the row may dispatch downstream actions. */
export async function recordInboundMessage(input: RecordMessageInput) {
  return insertMessage(input)
}

async function insertMessage(input: RecordMessageInput): Promise<{
  message: StoredMessage | null
  inserted: boolean
}> {
  const supabase = createServiceClient()
  if (!supabase) return { message: null, inserted: false }

  const row = {
    contact_id: input.contactId,
    business_id: input.businessId,
    sender: input.sender,
    sender_user_id: input.senderUserId ?? null,
    content: input.content,
    message_type: input.messageType || 'text',
    media_url: input.mediaUrl ?? null,
    wa_media_id: input.waMediaId ?? null,
    media_storage_path: input.mediaStoragePath ?? null,
    media_filename: input.mediaFilename ?? null,
    media_mime: input.mediaMime ?? null,
    wa_message_id: input.waMessageId ?? null,
    reply_to_wa_message_id: input.replyToWaMessageId ?? null,
    status: input.status || 'sent',
    error_message: input.errorMessage ?? null,
    interactive_reply_id: input.interactiveReplyId ?? null,
    interactive_data: input.interactiveData ?? null,
    ...(input.timestamp ? { timestamp: input.timestamp } : {}),
  }

  const { data, error } = await supabase.from('messages').insert(row).select('*').single()

  if (error) {
    if (error.code === '23505' && input.waMessageId) {
      const { data: existing } = await supabase
        .from('messages')
        .select('*')
        .eq('business_id', input.businessId)
        .eq('wa_message_id', input.waMessageId)
        .limit(1)
        .maybeSingle()
      if (existing) return { message: existing as StoredMessage, inserted: false }
    }
    console.error('[whatsapp] failed to record message:', error.message)
    return { message: null, inserted: false }
  }

  return { message: data as StoredMessage, inserted: true }
}

/** True when this Meta message id has already been processed (retry protection). */
export async function isDuplicateInbound(businessId: string, waMessageId: string): Promise<boolean> {
  const supabase = createServiceClient()
  if (!supabase || !waMessageId) return false

  const { data } = await supabase
    .from('messages')
    .select('id')
    .eq('business_id', businessId)
    .eq('wa_message_id', waMessageId)
    .limit(1)
    .maybeSingle()

  return Boolean(data)
}

/** Apply a delivery-status webhook (`sent` → `delivered` → `read`, or `failed`). */
export async function applyDeliveryStatus(
  businessId: string,
  waMessageId: string,
  status: MessageStatus,
  errorMessage?: string | null
): Promise<void> {
  const supabase = createServiceClient()
  if (!supabase || !waMessageId) return

  if (status !== 'sent' && status !== 'failed' && status !== 'delivered' && status !== 'read') return
  const { error } = await supabase.rpc('record_whatsapp_delivery_receipt', {
    p_business_id: businessId,
    p_wa_message_id: waMessageId,
    p_status: status,
    p_error_message: status === 'failed' ? errorMessage ?? null : null,
  })
  if (error) console.error('[whatsapp] failed to update delivery status:', error.message)
}

/** Conversation history for the AI, oldest first. */
export async function getConversationHistory(
  contactId: string,
  limit = 30
): Promise<Array<{ sender: MessageSender; content: string }>> {
  const supabase = createServiceClient()
  if (!supabase) return []

  const { data } = await supabase
    .from('messages')
    .select('sender, content, timestamp')
    .eq('contact_id', contactId)
    .neq('content', '')
    .order('timestamp', { ascending: false })
    .limit(limit)

  if (!data) return []
  return (data as Array<{ sender: MessageSender; content: string }>).slice().reverse()
}

export async function setBotStatus(contactId: string, botStatus: 'active' | 'paused'): Promise<boolean> {
  const supabase = createServiceClient()
  if (!supabase) return false
  const { error } = await supabase.from('contacts').update({ bot_status: botStatus }).eq('id', contactId)
  return !error
}

/**
 * Move a conversation into the "pending" queue so it surfaces in the inbox
 * filter for a human to pick up (used when the AI hands off).
 */
export async function markConversationPending(contactId: string): Promise<void> {
  const supabase = createServiceClient()
  if (!supabase) return
  const { error } = await supabase.from('contacts').update({ status: 'pending' }).eq('id', contactId)
  if (error) console.error('[whatsapp] failed to mark conversation pending:', error.message)
}

export async function markConversationRead(contactId: string): Promise<void> {
  const supabase = createServiceClient()
  if (!supabase) return
  await supabase.from('contacts').update({ unread_count: 0 }).eq('id', contactId)
}

/** Ensure a WhatsApp sender exists in the CRM leads table. */
export async function ensureLead(businessId: string, phoneNumber: string, name?: string | null): Promise<void> {
  const supabase = createServiceClient()
  if (!supabase) return

  const phone = normalizePhone(phoneNumber)
  const { data: existing } = await supabase
    .from('leads')
    .select('id, name')
    .eq('business_id', businessId)
    .eq('phone', phone)
    .limit(1)
    .maybeSingle()

  if (existing) {
    if (name && (existing as { name: string }).name === 'WhatsApp Lead') {
      await supabase.from('leads').update({ name }).eq('id', (existing as { id: string }).id)
    }
    await supabase
      .from('contacts')
      .update({ lead_id: (existing as { id: string }).id })
      .eq('business_id', businessId)
      .eq('phone_number', phone)
    return
  }

  const { data: created } = await supabase.from('leads').insert({
    business_id: businessId,
    name: name || 'WhatsApp Lead',
    phone,
    source: 'whatsapp',
  }).select('id').single()
  if (created?.id) {
    await supabase
      .from('contacts')
      .update({ lead_id: created.id })
      .eq('business_id', businessId)
      .eq('phone_number', phone)
  }
}

/**
 * A new inbound after closure starts a fresh query: release the old agent,
 * reset the AI budget, and close the old assignment history row.
 */
export async function reopenConversation(contactId: string): Promise<void> {
  const supabase = createServiceClient()
  if (!supabase) return
  const now = new Date().toISOString()
  await supabase
    .from('chat_assignments')
    .update({ closed_at: now })
    .eq('contact_id', contactId)
    .is('closed_at', null)
  const { error } = await supabase.from('contacts').update({
    status: 'open',
    closed_at: null,
    assigned_to: null,
    assigned_at: null,
    assignment_source: null,
    assignment_listing_id: null,
    ai_handoff_summary: null,
    bot_status: 'active',
    ai_autoreply_disabled: false,
    ai_reply_count: 0,
  }).eq('id', contactId)
  if (error) console.error('[whatsapp] failed to reopen conversation:', error.message)
}

/** Count one AI auto-reply against the per-conversation cap. */
export async function incrementAiReplyCount(contactId: string): Promise<void> {
  const supabase = createServiceClient()
  if (!supabase) return
  const { data } = await supabase.from('contacts').select('ai_reply_count').eq('id', contactId).maybeSingle()
  const next = ((data as { ai_reply_count?: number } | null)?.ai_reply_count ?? 0) + 1
  await supabase.from('contacts').update({ ai_reply_count: next }).eq('id', contactId)
}

/** Stop the bot answering this thread until a human re-enables it. */
export async function disableAutoReply(contactId: string): Promise<void> {
  const supabase = createServiceClient()
  if (!supabase) return
  await supabase.from('contacts').update({ ai_autoreply_disabled: true }).eq('id', contactId)
}

/** Re-arm the bot on a thread (resets the cap counter). */
export async function enableAutoReply(contactId: string): Promise<void> {
  const supabase = createServiceClient()
  if (!supabase) return
  await supabase
    .from('contacts')
    .update({ ai_autoreply_disabled: false, ai_reply_count: 0 })
    .eq('id', contactId)
}
