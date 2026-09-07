/**
 * Persistence layer for WhatsApp conversations.
 *
 * Tables used (see supabase/migrations/rebuild_whatsapp.sql):
 *  - contacts  : one row per (business, phone number)
 *  - messages  : full transcript, inbound + outbound, with delivery status
 */

import { createServiceClient } from './supabase'
import { normalizePhone } from './graph'
import type { InteractiveMessagePayload, MessageSender, MessageStatus, StoredContact, StoredMessage } from './types'

export interface UpsertContactInput {
  businessId: string
  phoneNumber: string
  name?: string | null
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
}: UpsertContactInput): Promise<UpsertContactResult> {
  const supabase = createServiceClient()
  if (!supabase) return { contact: null, created: false }

  const phone = normalizePhone(phoneNumber)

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
  waMessageId?: string | null
  status?: MessageStatus
  errorMessage?: string | null
  /** Reply id of the button / list row the customer tapped, if any.
   *  Lets flow runs and reporting query taps without re-parsing text. */
  interactiveReplyId?: string | null
  /** Internal row id for a locally-created reply. */
  replyToMessageId?: string | null
  /** Meta wamid for an inbound reply; resolved only inside this contact. */
  replyToWaMessageId?: string | null
  interactivePayload?: InteractiveMessagePayload | null
  timestamp?: string
}

/**
 * Insert a message. Meta retries webhook deliveries, so inbound messages are
 * de-duplicated on `wa_message_id` (unique index) — a duplicate returns the
 * existing row instead of erroring.
 */
export async function recordMessage(input: RecordMessageInput): Promise<StoredMessage | null> {
  const supabase = createServiceClient()
  if (!supabase) return null

  let replyToMessageId = input.replyToMessageId ?? null
  if (!replyToMessageId && input.replyToWaMessageId) {
    const { data: parent } = await supabase
      .from('messages')
      .select('id')
      .eq('contact_id', input.contactId)
      .eq('business_id', input.businessId)
      .eq('wa_message_id', input.replyToWaMessageId)
      .maybeSingle()
    replyToMessageId = (parent as { id?: string } | null)?.id ?? null
  }

  const row = {
    contact_id: input.contactId,
    business_id: input.businessId,
    sender: input.sender,
    sender_user_id: input.senderUserId ?? null,
    content: input.content,
    message_type: input.messageType || 'text',
    media_url: input.mediaUrl ?? null,
    wa_message_id: input.waMessageId ?? null,
    status: input.status || 'sent',
    error_message: input.errorMessage ?? null,
    interactive_reply_id: input.interactiveReplyId ?? null,
    reply_to_message_id: replyToMessageId,
    interactive_payload: input.interactivePayload ?? null,
    ...(input.timestamp ? { timestamp: input.timestamp } : {}),
  }

  const { data, error } = await supabase.from('messages').insert(row).select('*').single()

  if (error) {
    if (input.waMessageId) {
      const { data: existing } = await supabase
        .from('messages')
        .select('*')
        .eq('wa_message_id', input.waMessageId)
        .limit(1)
        .maybeSingle()
      if (existing) return existing as StoredMessage
    }
    console.error('[whatsapp] failed to record message:', error.message)
    return null
  }

  return data as StoredMessage
}

export async function recordReaction(input: {
  businessId: string
  contactId: string
  messageId: string
  actorType: 'customer' | 'agent'
  actorId?: string | null
  emoji: string
}): Promise<boolean> {
  const supabase = createServiceClient()
  if (!supabase) return false
  const base = supabase.from('message_reactions')
  const result = input.emoji
    ? await base.upsert({ business_id: input.businessId, contact_id: input.contactId, message_id: input.messageId, actor_type: input.actorType, actor_id: input.actorId ?? null, emoji: input.emoji }, { onConflict: 'message_id,actor_type,actor_id' })
    : await base.delete().eq('message_id', input.messageId).eq('actor_type', input.actorType).is('actor_id', input.actorId ?? null)
  if (result.error) console.error('[whatsapp] failed to store reaction:', result.error.message)
  return !result.error
}

/** True when this Meta message id has already been processed (retry protection). */
export async function isDuplicateInbound(waMessageId: string): Promise<boolean> {
  const supabase = createServiceClient()
  if (!supabase || !waMessageId) return false

  const { data } = await supabase
    .from('messages')
    .select('id')
    .eq('wa_message_id', waMessageId)
    .limit(1)
    .maybeSingle()

  return Boolean(data)
}

/** Apply a delivery-status webhook (`sent` → `delivered` → `read`, or `failed`). */
export async function applyDeliveryStatus(
  waMessageId: string,
  status: MessageStatus,
  errorMessage?: string | null
): Promise<void> {
  const supabase = createServiceClient()
  if (!supabase) return

  const rank: Record<string, number> = { pending: 0, sent: 1, delivered: 2, read: 3, failed: 4 }

  const { data: existing } = await supabase
    .from('messages')
    .select('id, status')
    .eq('wa_message_id', waMessageId)
    .limit(1)
    .maybeSingle()

  if (!existing) return
  const current = (existing as { id: string; status: MessageStatus }).status
  // Never regress a status (webhooks can arrive out of order).
  if (status !== 'failed' && (rank[status] ?? 0) <= (rank[current] ?? 0)) return

  await supabase
    .from('messages')
    .update({ status, ...(errorMessage ? { error_message: errorMessage } : {}) })
    .eq('id', (existing as { id: string }).id)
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
