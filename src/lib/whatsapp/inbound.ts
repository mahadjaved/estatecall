import { resolveClient } from '@/lib/crm/identity'
/**
 * Inbound webhook processing.
 *
 * Pipeline for each inbound message:
 *   1. route the phone_number_id → business config
 *   2. de-duplicate on the Meta message id (webhooks are retried)
 *   3. upsert contact + lead, store the transcript row
 *   4. mark as read / show the typing indicator
 *   5. if the bot is enabled for the business and the contact, generate an AI
 *      reply and send it back through the Cloud API
 */

import { generateWhatsAppReply } from './agent'
import { getConfigByPhoneNumberId, recordConnectionState } from './config'
import { markMessageAsRead, normalizePhone } from './graph'
import { mirrorWhatsappMedia } from './media'
import { sendAndRecordButtons, sendAndRecordText } from './outbound'
import { createServiceClient } from './supabase'
import {
  applyDeliveryStatus,
  incrementAiReplyCount,
  isDuplicateInbound,
  recordInboundMessage,
  reopenConversation,
  upsertContactDetailed,
} from './store'
import { loadAiConfig } from '@/lib/ai/config'
import { routeAutomaticTransfer } from '@/lib/whatsapp/routing'
import { dispatchInboundToFlows, dispatchNewContactToFlows } from '@/lib/flows/engine'
import type { ParsedInbound } from '@/lib/flows/types'
import type {
  MessageStatus,
  WebhookMessage,
  WebhookPayload,
  WebhookStatus,
  WebhookValue,
  WhatsAppConfig,
} from './types'

export interface ProcessSummary {
  received: number
  processed: number
  duplicates: number
  replies: number
  /** Messages consumed by an automation flow instead of the AI. */
  flowRuns: number
  statuses: number
  errors: string[]
}

/**
 * Lift the Meta payload into the normalised shape the flow engine
 * accepts. Returns null for message types a flow can never act on
 * (reactions, unsupported kinds) so the engine is never invoked with a
 * message it would only fall back on.
 *
 * A button/list tap becomes an `interactive_reply` carrying the reply
 * id — that id is what `send_buttons` / `send_list` nodes match on to
 * decide where the run advances.
 */
export function toFlowInbound(message: WebhookMessage, text: string): ParsedInbound | null {
  if (!message.id) return null

  if (message.type === 'interactive') {
    const reply = message.interactive?.button_reply || message.interactive?.list_reply
    if (reply?.id) {
      return {
        kind: 'interactive_reply',
        reply_id: reply.id,
        reply_title: reply.title || text,
        wa_message_id: message.id,
      }
    }
  }

  // A quick-reply "button" message carries the payload we set on the
  // template, which serves the same routing role as an interactive id.
  if (message.type === 'button') {
    const payload = message.button?.payload || message.button?.text
    if (payload) {
      return {
        kind: 'interactive_reply',
        reply_id: payload,
        reply_title: message.button?.text || payload,
        wa_message_id: message.id,
      }
    }
  }

  if (message.type === 'text' && text) {
    return { kind: 'text', text, wa_message_id: message.id }
  }

  return null
}

/** Convert any inbound message type into text the AI and the UI can work with. */
export function extractContent(message: WebhookMessage): { text: string; aiText: string; mediaId: string | null } {
  switch (message.type) {
    case 'text':
      return { text: message.text?.body || '', aiText: message.text?.body || '', mediaId: null }

    case 'interactive': {
      const title = message.interactive?.button_reply?.title || message.interactive?.list_reply?.title || ''
      return { text: title, aiText: title, mediaId: null }
    }

    case 'button': {
      const title = message.button?.text || message.button?.payload || ''
      return { text: title, aiText: title, mediaId: null }
    }

    case 'image':
    case 'video':
    case 'document':
    case 'audio':
    case 'sticker': {
      const media = message[message.type] as { id?: string; caption?: string; filename?: string } | undefined
      const caption = media?.caption || media?.filename || ''
      const label = `[${message.type}]${caption ? ` ${caption}` : ''}`
      const aiText = caption
        ? `The customer sent ${message.type === 'image' ? 'an image' : `a ${message.type}`} with the caption: "${caption}"`
        : `The customer sent ${message.type === 'image' ? 'an image' : `a ${message.type}`} without a caption. Ask them to describe what they need.`
      return { text: label, aiText, mediaId: media?.id || null }
    }

    case 'location': {
      const loc = message.location
      const label = loc?.name || loc?.address || `${loc?.latitude ?? ''}, ${loc?.longitude ?? ''}`
      return {
        text: `[location] ${label}`,
        aiText: `The customer shared their location: ${label}. Suggest nearby listings if relevant.`,
        mediaId: null,
      }
    }

    case 'contacts':
      return { text: '[contact card]', aiText: 'The customer shared a contact card.', mediaId: null }

    case 'reaction':
      return { text: `[reaction ${message.reaction?.emoji || ''}]`, aiText: '', mediaId: null }

    case 'order':
      return { text: '[order]', aiText: 'The customer sent an order.', mediaId: null }

    default:
      return {
        text: `[${message.type || 'unsupported'} message]`,
        aiText: 'The customer sent a message type I cannot read. Ask them to send it as text.',
        mediaId: null,
      }
  }
}

async function resolveBusinessName(businessId: string): Promise<string> {
  const supabase = createServiceClient()
  if (!supabase) return 'AI Assistant'
  const { data } = await supabase.from('businesses').select('name').eq('id', businessId).limit(1).maybeSingle()
  return (data as { name?: string } | null)?.name || 'AI Assistant'
}

/** Insert a dashboard notification for an inbound WhatsApp message. */
async function notifyWhatsAppInbound(input: {
  businessId: string
  contactId: string
  contactName: string
  preview: string
  recipientUserId?: string | null
}) {
  const supabase = createServiceClient()
  if (!supabase) return
  const preview = (input.preview || 'New message').replace(/\s+/g, ' ').trim().slice(0, 140)
  try {
    await supabase.from('notifications').insert({
      business_id: input.businessId,
      type: 'whatsapp',
      title: `WhatsApp · ${input.contactName}`,
      description: preview,
      ref_id: input.contactId,
      recipient_user_id: input.recipientUserId || null,
      is_read: false,
    })
  } catch (err) {
    // Non-fatal — inbox delivery must not fail because of a notification row.
    console.error('[whatsapp] notification insert failed:', err)
  }
}

const APPOINTMENT_YES = 'appointment_confirm_yes'
const APPOINTMENT_NO = 'appointment_confirm_no'

function formatAppointmentDetails(data: Record<string, unknown>, customerPhone: string): string {
  const name = (data.lead_name as string) || (data.name as string) || 'N/A'
  const phone = (data.lead_phone as string) || customerPhone
  const preferred = (data.preferred_time as string) || (data.scheduled_at as string) || ''
  let dateStr = 'N/A'
  let timeStr = 'N/A'
  try {
    if (preferred) {
      const d = new Date(preferred)
      dateStr = d.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
      timeStr = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
      // Ensure top of hour formatting like 3:00 PM
      const hours = d.getHours()
      const minutes = d.getMinutes()
      if (minutes === 0) {
        timeStr = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
      }
    }
  } catch {}
  const notes = (data.notes as string) || ''
  let msg = `Name: ${name}\nPhone: ${phone}\nDate: ${dateStr}\nTime: ${timeStr}`
  if (notes) msg += `\nNotes: ${notes}`
  return msg
}

function formatDraftMessage(data: Record<string, unknown>, customerPhone: string): string {
  return `Appointment Drafted\n\n${formatAppointmentDetails(data, customerPhone)}\n\nPlease confirm if this looks correct.`
}

function getInteractiveReplyId(message: WebhookMessage): string | null {
  return message.interactive?.button_reply?.id ||
    message.interactive?.list_reply?.id ||
    message.button?.payload ||
    message.button?.text ||
    null
}

type AppointmentDraft = { id: string; data: Record<string, unknown> }
type DraftLookup = { draft: AppointmentDraft | null; error: string | null }

async function getLatestDraft(businessId: string, contactId: string): Promise<DraftLookup> {
  const supabase = createServiceClient()
  if (!supabase) return { draft: null, error: 'Database client is not configured.' }
  const { data, error } = await supabase
    .from('whatsapp_appointment_drafts')
    .select('id, data')
    .eq('business_id', businessId)
    .eq('contact_id', contactId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) {
    console.error('[whatsapp] getLatestDraft failed:', error.message)
    return { draft: null, error: error.message }
  }
  if (!data) return { draft: null, error: null }
  return {
    draft: { id: (data as { id: string }).id, data: (data as { data: Record<string, unknown> }).data },
    error: null,
  }
}

async function hasRecentAppointment(
  businessId: string,
  customerPhone: string,
  preferredTime: string
): Promise<boolean> {
  const supabase = createServiceClient()
  if (!supabase || !preferredTime) return false
  try {
    const target = new Date(preferredTime)
    if (isNaN(target.getTime())) return false
    const start = new Date(target.getTime() - 45 * 60 * 1000).toISOString()
    const end = new Date(target.getTime() + 45 * 60 * 1000).toISOString()
    const normalizedPhone = normalizePhone(customerPhone)
    // Check for recent appointment with same phone and overlapping time
    const { data } = await supabase
      .from('appointments')
      .select('id, created_at')
      .eq('business_id', businessId)
      .eq('lead_phone', normalizedPhone)
      .gte('scheduled_at', start)
      .lte('scheduled_at', end)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (!data) return false
    const row = data as { created_at: string }
    const createdAt = new Date(row.created_at).getTime()
    const now = Date.now()
    // If appointment created within last 10 minutes, consider it recent duplicate
    return now - createdAt < 10 * 60 * 1000
  } catch {
    return false
  }
}

async function storeDraft(
  businessId: string,
  contactId: string,
  draftData: Record<string, unknown>
): Promise<{ ok: boolean; error: string | null }> {
  const supabase = createServiceClient()
  if (!supabase) return { ok: false, error: 'Database client is not configured.' }
  try {
    // The unique index makes replacement atomic. A delete-then-insert leaves a
    // gap where a fast button tap can observe no pending draft.
    const { error } = await supabase.from('whatsapp_appointment_drafts').upsert(
      {
        business_id: businessId,
        contact_id: contactId,
        data: draftData,
        created_at: new Date().toISOString(),
      },
      { onConflict: 'business_id,contact_id' }
    )
    if (error) {
      // Preserve the database code for diagnosis without logging booking data.
      // 42P10: missing conflict key; 42501: privileges; PGRST*: API/schema errors.
      const diagnostic = `[${error.code || 'UNKNOWN'}] ${error.message}`
      console.error('[whatsapp] storeDraft insert error:', diagnostic)
      return { ok: false, error: diagnostic }
    }
    return { ok: true, error: null }
  } catch (err) {
    console.error('[whatsapp] storeDraft failed:', err)
    return { ok: false, error: err instanceof Error ? err.message : 'Unknown database error' }
  }
}

async function deleteDrafts(businessId: string, contactId: string): Promise<void> {
  const supabase = createServiceClient()
  if (!supabase) return
  await supabase.from('whatsapp_appointment_drafts').delete().eq('business_id', businessId).eq('contact_id', contactId)
}

async function createAppointmentFromDraft(
  businessId: string,
  contactId: string,
  customerPhone: string,
  draft: Record<string, unknown>,
  agentId: string | null
): Promise<{ ok: boolean; error?: string }> {
  const supabase = createServiceClient()
  if (!supabase) return { ok: false, error: 'DB not configured' }

  const lead_name = typeof draft.lead_name === 'string' && draft.lead_name.trim() ? draft.lead_name.trim() : typeof draft.name === 'string' && draft.name.trim() ? draft.name.trim() : 'WhatsApp Lead'
  let lead_email = typeof draft.lead_email === 'string' ? draft.lead_email.trim() : typeof draft.email === 'string' ? draft.email.trim() : null
  if (lead_email && (
    lead_email.toLowerCase() === 'optional@email.com' ||
    lead_email.toLowerCase() === 'n/a' ||
    lead_email.toLowerCase() === 'none' ||
    lead_email.toLowerCase() === 'null' ||
    !lead_email.includes('@')
  )) {
    lead_email = null
  }
  let lead_phone = typeof draft.lead_phone === 'string' ? draft.lead_phone.trim() : typeof draft.phone === 'string' ? draft.phone.trim() : customerPhone
  if (lead_phone && (
    lead_phone.toLowerCase() === 'customer_phone_captured' ||
    lead_phone.toLowerCase() === 'n/a' ||
    lead_phone.toLowerCase() === 'none' ||
    lead_phone.toLowerCase() === 'null'
  )) {
    lead_phone = customerPhone
  }
  lead_phone = normalizePhone(lead_phone || customerPhone)
  if (!lead_phone) {
    lead_phone = normalizePhone(customerPhone)
  }

  // Validate and normalize time to top of hour
  const preferred = (draft.preferred_time as string) || (draft.scheduled_at as string) || (draft.time as string) || ''
  let scheduledAtDate = new Date()
  if (preferred) {
    try {
      const d = new Date(preferred)
      if (!isNaN(d.getTime())) {
        // Ensure top of hour - zero minutes, seconds, ms using UTC to be consistent regardless of server TZ
        d.setUTCMinutes(0, 0, 0)
        d.setMinutes(0, 0, 0)
        scheduledAtDate = d
      }
    } catch (e) {
      console.warn('[whatsapp] invalid preferred_time in draft:', preferred, e)
    }
  }
  // If no preferred or parsing failed, default to next top of hour
  if (isNaN(scheduledAtDate.getTime()) || !preferred) {
    const now = new Date()
    now.setMinutes(0, 0, 0)
    now.setHours(now.getHours() + 1)
    scheduledAtDate = now
  }

  // Ensure scheduled time is not in the past (move to next hour if past by more than 5 minutes)
  const now = new Date()
  if (scheduledAtDate.getTime() < now.getTime() - 5 * 60 * 1000) {
    // If the scheduled time is in the past, assume user meant same time tomorrow? For safety, use next hour logic only if same day
    // For now, we keep the time as is but log warning - the AI should handle future dates, but we prevent booking in distant past
    console.warn('[whatsapp] scheduled time is in the past:', scheduledAtDate.toISOString())
  }

  const scheduledAt = scheduledAtDate.toISOString()

  // Check for 45-min window conflict
  const start = new Date(scheduledAt)
  const windowStart = new Date(start.getTime() - 45 * 60 * 1000).toISOString()
  const windowEnd = new Date(start.getTime() + 45 * 60 * 1000).toISOString()

  try {
    const { data: conflicting, error: conflictError } = await supabase
      .from('appointments')
      .select('id')
      .eq('business_id', businessId)
      .neq('status', 'cancelled')
      .gte('scheduled_at', windowStart)
      .lte('scheduled_at', windowEnd)
      .limit(1)

    if (conflictError) {
      console.error('[whatsapp] conflict check error:', conflictError.message)
      // Continue anyway - better to try insert than block on check failure
    } else if (conflicting && conflicting.length > 0) {
      return { ok: false, error: 'This time slot conflicts with an existing appointment. Each appointment has a 45-minute window. Please choose a different time.' }
    }
  } catch (err) {
    console.error('[whatsapp] conflict check exception:', err)
  }

  const payload: Record<string, unknown> = {
    business_id: businessId,
    crm_contact_id: contactId,
    lead_name,
    lead_email,
    lead_phone,
    scheduled_at: scheduledAt,
    notes: typeof draft.notes === 'string' ? draft.notes : null,
    status: 'scheduled',
  }
  if (agentId) payload.agent_id = agentId
  // Handle optional timezone from draft if present
  const tz = (draft as any).timezone || (draft as any).timeZone
  if (typeof tz === 'string' && tz.trim()) {
    payload.timezone = tz.trim()
  }

  try {
    const { error } = await supabase.from('appointments').insert(payload)
    if (error) {
      console.error('[whatsapp] createAppointmentFromDraft insert error:', error.message, error.details, error.hint)
      return { ok: false, error: error.message }
    }
  } catch (err) {
    console.error('[whatsapp] createAppointmentFromDraft exception:', err)
    const msg = err instanceof Error ? err.message : 'Failed to create appointment'
    return { ok: false, error: msg }
  }

  // Also create notification - non-critical
  try {
    await supabase.from('notifications').insert({
      business_id: businessId,
      type: 'appointment',
      title: 'New Appointment',
      description: `${lead_name} booked an appointment via WhatsApp`,
      is_read: false,
    })
  } catch (e) {
    console.warn('[whatsapp] notification insert failed:', e)
  }

  console.log('[whatsapp] appointment created successfully for', lead_phone, 'at', scheduledAt)
  return { ok: true }
}

async function handleStatuses(businessId: string, statuses: WebhookStatus[], summary: ProcessSummary) {
  for (const status of statuses) {
    const failure = status.errors?.[0]
    const errorMessage = failure ? `${failure.title}${failure.message ? `: ${failure.message}` : ''}` : null
    await applyDeliveryStatus(businessId, status.id, status.status as MessageStatus, errorMessage)
    summary.statuses += 1
  }
}

async function handleMessage(config: WhatsAppConfig, value: WebhookValue, message: WebhookMessage, summary: ProcessSummary) {
  summary.received += 1

  if (message.id && (await isDuplicateInbound(config.business_id, message.id))) {
    const db = createServiceClient()
    if (db && message.type !== 'reaction') {
      const { data: stored } = await db.from('messages').select('contact_id, contacts!inner(lead_id)')
        .eq('business_id', config.business_id).eq('wa_message_id', message.id)
        .is('contacts.lead_id', null).maybeSingle()
      if (stored) {
        await resolveClient(db, {
          businessId: config.business_id, source: 'whatsapp', eventId: message.id,
          contactId: stored.contact_id, trustedPhone: Boolean(normalizePhone(message.from || '')),
        }).catch(() => summary.errors.push('Could not recover CRM inquiry'))
      }
    }
    summary.duplicates += 1
    return
  }

  const incomingPhone = normalizePhone(message.from || '')
  const profile = value.contacts?.find((entry) =>
    (message.from_user_id && entry.user_id === message.from_user_id) ||
    (message.from && entry.wa_id === message.from)
  )
  const userId = message.from_user_id || profile?.user_id
  const waUserId = userId && /^[A-Z]{2}\.[A-Z0-9.]+$/i.test(userId) ? userId : null
  const profileName = profile?.profile?.name || null

  const { contact, created: contactIsNew } = await upsertContactDetailed({
    businessId: config.business_id,
    phoneNumber: incomingPhone,
    name: profileName,
    waUserId,
    waUsername: profile?.profile?.username,
  })

  if (!contact) {
    summary.errors.push('Could not resolve WhatsApp contact identity')
    return
  }

  // Captured before we store this message, so "is this their first
  // inbound?" isn't invalidated by the row we're about to write.
  const customerPhone = contact.phone_number || incomingPhone
  const isFirstInboundMessage = contactIsNew || !contact.last_inbound_at

  if (message.type === 'reaction') {
    const target = message.reaction?.message_id
    const eventAt = new Date(Number(message.timestamp) * 1000)
    if (!target || !message.id || !Number.isFinite(eventAt.getTime())) return
    const db = createServiceClient()
    const { error } = await db?.rpc('record_whatsapp_reaction', {
      p_business_id: config.business_id, p_contact_id: contact.id, p_target: target,
      p_actor: 'customer', p_emoji: message.reaction?.emoji ?? '',
      p_event_at: eventAt.toISOString(), p_event_id: message.id,
    }) ?? {}
    if (error) summary.errors.push('Could not save WhatsApp reaction')
    else if (db) summary.processed += 1
    return
  }

  const { text, aiText, mediaId } = extractContent(message)

  // Meta uses `interactive` for reply buttons and `button` for template
  // quick replies. Normalize both so deterministic handlers see the same id.
  const interactiveReplyId = getInteractiveReplyId(message)

  const media = mediaId ? await mirrorWhatsappMedia(config, mediaId) : null
  const mediaUrl = mediaId ? `/api/whatsapp/media/${encodeURIComponent(mediaId)}` : null

  const recorded = await recordInboundMessage({
    contactId: contact.id,
    businessId: config.business_id,
    sender: 'user',
    content: text,
    messageType: message.type || 'text',
    mediaUrl,
    waMediaId: mediaId,
    mediaStoragePath: media?.path,
    mediaFilename: message.document?.filename,
    mediaMime: media?.mime,
    waMessageId: message.id,
    replyToWaMessageId: message.context?.id,
    status: 'delivered',
    interactiveReplyId,
    timestamp: message.timestamp ? new Date(Number(message.timestamp) * 1000).toISOString() : undefined,
  })

  if (!recorded.message) {
    summary.errors.push('Could not persist inbound WhatsApp message')
    return
  }
  if (!recorded.inserted) {
    summary.duplicates += 1
    return
  }

  // Surface inbound WhatsApp traffic in the dashboard notifications inbox
  // (and floating toasts). Skip pure reactions — they aren't actionable.
  {
    await notifyWhatsAppInbound({
      businessId: config.business_id,
      contactId: contact.id,
      contactName: profileName || contact.name || contact.wa_username || customerPhone || 'WhatsApp contact',
      preview: text,
      recipientUserId: contact.status === 'closed' ? null : contact.assigned_to,
    })
  }

  if (isFirstInboundMessage || contact.status === 'closed' || !contact.lead_id) {
    const db = createServiceClient()
    if (db) {
      try {
        await resolveClient(db, {
          businessId: config.business_id, source: 'whatsapp', eventId: message.id,
          contactId: contact.id, profile: { name: profileName }, trustedPhone: Boolean(incomingPhone),
        })
      } catch {
        // The conversation and inbound message remain available even if CRM intake is delayed.
        summary.errors.push('Could not record CRM inquiry')
      }
    }
  }

  // A customer replying to a closed thread starts a fresh AI-owned query.
  if (contact.status === 'closed') {
    await reopenConversation(contact.id)
    contact.status = 'open'
    contact.assigned_to = null
    contact.bot_status = 'active'
    contact.ai_autoreply_disabled = false
    contact.ai_reply_count = 0
  }

  summary.processed += 1
  // CRM auto-routing and appointment actions require a callable phone number.
  if (!customerPhone) return

  // ------------------------------------------------------------------
  // Appointment confirmation via YES/NO buttons or natural text replies (WhatsApp flow)
  // ------------------------------------------------------------------
  const draftLookup = await getLatestDraft(config.business_id, contact.id)
  const draft = draftLookup.draft
  if (draft) {
    const cleanedText = text.trim().toLowerCase()
    const normalizedText = cleanedText.replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim()
    const isYesButton = interactiveReplyId === APPOINTMENT_YES
    const isNoButton = interactiveReplyId === APPOINTMENT_NO

    const affirmativeExact = new Set([
      'yes', 'y', 'yep', 'yeah', 'yup', 'ok', 'okay', 'sure', 'confirm', 'confirmed',
      'correct', 'yes please', 'yes confirm', 'confirm appointment', 'that works',
      'looks good', 'looks great', 'looks perfect', 'perfect', 'great'
    ])
    const negativeExact = new Set([
      'no', 'nope', 'nah', 'n', 'cancel', 'stop', 'not right', 'change', 'incorrect', 'wrong'
    ])

    const startsWithAffirmative = /^(yes|yep|yeah|yup|confirm|confirmed|ok|okay|sure|looks good|looks great|looks perfect|correct|that works|perfect|great|yes please|yes confirm|y)\b/i.test(cleanedText)
    const startsWithNegative = /^(no|nope|nah|cancel|not right|change|incorrect|wrong|n|stop)\b/i.test(cleanedText)

    // For short messages, check if they contain affirmative/negative anywhere
    const isShort = cleanedText.length <= 25
    const containsAffirmative = isShort && (
      normalizedText.includes('yes') ||
      normalizedText === 'y' ||
      /\b(confirm|correct|ok|okay|sure)\b/.test(normalizedText)
    )
    const containsNegative = isShort && (
      normalizedText.includes(' no ') ||
      normalizedText === 'no' ||
      normalizedText === 'n' ||
      /\b(cancel|change|wrong|incorrect)\b/.test(normalizedText)
    )

    const isAffirmative = isYesButton ||
      affirmativeExact.has(cleanedText) ||
      affirmativeExact.has(normalizedText) ||
      startsWithAffirmative ||
      containsAffirmative

    const isNegative = isNoButton ||
      negativeExact.has(cleanedText) ||
      negativeExact.has(normalizedText) ||
      startsWithNegative ||
      containsNegative

    if (isAffirmative || isNegative) {
      const normalized = isAffirmative ? 'yes' : 'no'
      if (normalized === 'yes') {
        let agentIdForAppointment: string | null = null
        try {
          const supabase = createServiceClient()
          if (supabase) {
            const { data: cfg } = await supabase
              .from('whatsapp_config')
              .select('ai_agent_id')
              .eq('business_id', config.business_id)
              .limit(1)
              .maybeSingle()
            agentIdForAppointment = ((cfg as { ai_agent_id?: string | null } | null)?.ai_agent_id) ?? null
          }
        } catch {}
        const result = await createAppointmentFromDraft(config.business_id, contact.id, customerPhone, draft.data, agentIdForAppointment)
        if (result.ok) {
          await deleteDrafts(config.business_id, contact.id)
          const confirmMsg = `✅ Your appointment has been booked!\n\n${formatAppointmentDetails(draft.data, customerPhone)}\n\nWe look forward to seeing you!`
          const sent = await sendAndRecordText(config, {
            contactId: contact.id,
            to: customerPhone,
            content: confirmMsg,
            sender: 'bot',
            replyToMessageId: message.id,
          })
          if (sent.ok) summary.replies += 1
          else summary.errors.push(sent.error || 'Failed to send confirmation')
        } else {
          const errMsg = result.error || 'Could not book appointment.'
          const sent = await sendAndRecordText(config, {
            contactId: contact.id,
            to: customerPhone,
            content: `⚠️ ${errMsg}\n\nPlease choose a different date or time.`,
            sender: 'bot',
            replyToMessageId: message.id,
          })
          if (sent.ok) summary.replies += 1
          if (!errMsg.includes('conflicts')) {
            await deleteDrafts(config.business_id, contact.id)
          }
        }
      } else {
        await deleteDrafts(config.business_id, contact.id)
        const sent = await sendAndRecordText(config, {
          contactId: contact.id,
          to: customerPhone,
          content: `No problem! The draft has been cancelled.\n\nWhat would you like to change? You can tell me new date, time, or other details and I'll prepare a new draft.`,
          sender: 'bot',
          replyToMessageId: message.id,
        })
        if (sent.ok) summary.replies += 1
      }
      if (config.phone_number_id && config.access_token && message.id) {
        void markMessageAsRead({ phoneNumberId: config.phone_number_id, accessToken: config.access_token }, message.id)
      }
      return
    }
  }

  // An appointment button must never reach the language model. If the
  // persisted state is unavailable, the model only sees "YES"/"NO" plus the
  // old transcript and can generate the same draft forever.
  if (interactiveReplyId === APPOINTMENT_YES || interactiveReplyId === APPOINTMENT_NO) {
    const reason = draftLookup.error ? 'the appointment service is temporarily unavailable' : 'this appointment draft has expired'
    const sent = await sendAndRecordText(config, {
      contactId: contact.id,
      to: customerPhone,
      content: `⚠️ I couldn't confirm that request because ${reason}. Please send the date and time you prefer again, and I'll prepare a fresh draft.`,
      sender: 'bot',
      replyToMessageId: message.id,
    })
    if (sent.ok) summary.replies += 1
    else summary.errors.push(sent.error || 'Failed to report unavailable appointment draft')
    if (config.phone_number_id && config.access_token && message.id) {
      void markMessageAsRead({ phoneNumberId: config.phone_number_id, accessToken: config.access_token }, message.id)
    }
    return
  }

  // ------------------------------------------------------------------
  // Flows run BEFORE the AI auto-reply.
  //
  // A flow is an explicit script the business authored; the AI is the
  // catch-all. If a flow consumed the message — it advanced an existing
  // run or matched a trigger and started one — the customer has already
  // been answered, and letting the AI also reply would double-message
  // them and confuse the script's own state machine.
  //
  // `dispatchInboundToFlows` never throws; it reports `consumed: false`
  // for anything it didn't handle, including a run parked at a wait node
  // and an `on_unknown_reply: 'ignore'` fallback, both of which
  // deliberately leave the AI free to answer.
  // ------------------------------------------------------------------
  if (contactIsNew) {
    // Fire-and-forget: a `new_contact` flow shouldn't delay the reply
    // path, and its own run is independent of this message.
    void dispatchNewContactToFlows({
      businessId: config.business_id,
      contactId: contact.id,
    })
  }

  const flowInbound = toFlowInbound(message, text)
  if (flowInbound) {
    const flowResult = await dispatchInboundToFlows({
      businessId: config.business_id,
      contactId: contact.id,
      message: flowInbound,
      isFirstInboundMessage,
    })
    if (flowResult.consumed) {
      summary.flowRuns += 1
      if (config.phone_number_id && config.access_token && message.id) {
        void markMessageAsRead(
          { phoneNumberId: config.phone_number_id, accessToken: config.access_token },
          message.id
        )
      }
      return
    }
  }

  // Reactions never warrant a reply.
  if (!aiText) return

  if (config.phone_number_id && config.access_token && message.id) {
    // Best effort: blue ticks + typing indicator while the AI thinks.
    void markMessageAsRead({ phoneNumberId: config.phone_number_id, accessToken: config.access_token }, message.id)
  }

  if (!config.is_active) return

  if (!config.auto_reply) return
  if (contact.bot_status === 'paused') return
  if (contact.ai_autoreply_disabled) return

  // The AI Agent suite's master switch and per-conversation reply cap.
  const aiConfig = await loadAiConfig(config.business_id)
  if (aiConfig) {
    if (!aiConfig.isActive || !aiConfig.autoReplyEnabled) return
    if ((contact.ai_reply_count ?? 0) >= aiConfig.autoReplyMaxPerConversation) {
      // Cap reached: stop answering and immediately transfer using the
      // configured listing rule / fixed / round-robin routing policy.
      await routeAutomaticTransfer({
        businessId: config.business_id,
        contactId: contact.id,
        incomingText: aiText,
        summary: `AI reached the ${aiConfig.autoReplyMaxPerConversation}-reply limit. Last customer message: “${text.slice(0, 180)}”`,
      })
      return
    }
  }

  const businessName = await resolveBusinessName(config.business_id)
  const reply = await generateWhatsAppReply({
    businessId: config.business_id,
    businessName,
    contactId: contact.id,
    customerPhone,
    incomingText: aiText,
  })

  // If AI returned booking data, handle Appointment Drafted flow with YES/NO buttons
  if (reply.bookingData) {
    try {
      // Merge phone if not present
      const bookingJson: Record<string, unknown> = {
        lead_name: reply.bookingData.lead_name,
        lead_email: reply.bookingData.lead_email || null,
        lead_phone: reply.bookingData.lead_phone || customerPhone,
        preferred_time: reply.bookingData.preferred_time,
        notes: reply.bookingData.notes || null,
      }

      const preferredTimeStr = bookingJson.preferred_time as string

      // Prevent duplicate draft loop: if appointment already booked recently with same time/phone, don't create new draft
      if (preferredTimeStr) {
        const alreadyBooked = await hasRecentAppointment(config.business_id, customerPhone, preferredTimeStr)
        if (alreadyBooked) {
          console.log('[whatsapp] skipping duplicate draft - recent appointment exists for', customerPhone, preferredTimeStr)
          const alreadyMsg = `✅ You already have an appointment booked for this time!\n\n${formatAppointmentDetails(bookingJson, customerPhone)}\n\nWe look forward to seeing you! If you'd like to change it, just tell me the new date or time.`
          const sentAlready = await sendAndRecordText(config, {
            contactId: contact.id,
            to: customerPhone,
            content: alreadyMsg,
            sender: 'bot',
            replyToMessageId: message.id,
          })
          if (sentAlready.ok) {
            summary.replies += 1
            await incrementAiReplyCount(contact.id)
          }
          return
        }
      }

      // Also prevent resending same draft repeatedly within short window
      const existingDraft = (await getLatestDraft(config.business_id, contact.id)).draft
      if (existingDraft) {
        const existingTime = (existingDraft.data.preferred_time as string) || (existingDraft.data.scheduled_at as string) || ''
        const existingName = (existingDraft.data.lead_name as string) || (existingDraft.data.name as string) || ''
        const newTime = bookingJson.preferred_time as string
        const newName = bookingJson.lead_name as string
        if (existingTime && newTime && existingName === newName) {
          try {
            const existingDate = new Date(existingTime).getTime()
            const newDate = new Date(newTime).getTime()
            // If same time (within 1 minute) and draft created less than 2 minutes ago, skip resending
            if (Math.abs(existingDate - newDate) < 60000) {
              const supabase = createServiceClient()
              if (supabase) {
                const { data: draftRow } = await supabase
                  .from('whatsapp_appointment_drafts')
                  .select('created_at')
                  .eq('business_id', config.business_id)
                  .eq('contact_id', contact.id)
                  .order('created_at', { ascending: false })
                  .limit(1)
                  .maybeSingle()
                if (draftRow) {
                  const createdAt = new Date((draftRow as { created_at: string }).created_at).getTime()
                  if (Date.now() - createdAt < 2 * 60 * 1000) {
                    console.log('[whatsapp] skipping duplicate draft resend - same data sent recently')
                    return
                  }
                }
              }
            }
          } catch {}
        }
      }

      const storedDraft = await storeDraft(config.business_id, contact.id, bookingJson)
      if (!storedDraft.ok) {
        summary.errors.push(`Could not persist appointment draft: ${storedDraft.error || 'unknown error'}`)
        const failed = await sendAndRecordText(config, {
          contactId: contact.id,
          to: customerPhone,
          content: `⚠️ I couldn't prepare the appointment confirmation right now. Please try again in a moment.`,
          sender: 'bot',
          replyToMessageId: message.id,
        })
        if (failed.ok) summary.replies += 1
        else summary.errors.push(failed.error || 'Failed to report appointment draft error')
        return
      }

      // Use AI provided text if it already contains "Appointment Drafted", otherwise format
      let draftText = reply.text
      if (!draftText.toLowerCase().includes('appointment drafted')) {
        draftText = formatDraftMessage(bookingJson, customerPhone)
      }

      // Try to send with YES/NO buttons, fallback to plain text if button send fails
      const buttonResult = await sendAndRecordButtons(config, {
        contactId: contact.id,
        to: customerPhone,
        bodyText: draftText,
        buttons: [
          { id: APPOINTMENT_YES, title: 'YES' },
          { id: APPOINTMENT_NO, title: 'NO' },
        ],
        footerText: 'Confirm appointment?',
      })

      if (buttonResult.ok) {
        summary.replies += 1
        await incrementAiReplyCount(contact.id)
      } else {
        // Fallback to text if buttons fail (some numbers/templates restrictions)
        const fallbackText = `${draftText}\n\nReply YES to confirm or NO to cancel.`
        const sentFallback = await sendAndRecordText(config, {
          contactId: contact.id,
          to: customerPhone,
          content: fallbackText,
          sender: 'bot',
          replyToMessageId: message.id,
        })
        if (sentFallback.ok) {
          summary.replies += 1
          await incrementAiReplyCount(contact.id)
        } else {
          summary.errors.push(sentFallback.error || buttonResult.error || 'Failed to send draft')
        }
      }
    } catch (err) {
      console.error('[whatsapp] appointment draft handling failed:', err)
      // Fallback to sending original text
      const sent = await sendAndRecordText(config, {
        contactId: contact.id,
        to: customerPhone,
        content: reply.text,
        sender: 'bot',
        replyToMessageId: message.id,
      })
      if (sent.ok) {
        summary.replies += 1
        await incrementAiReplyCount(contact.id)
      } else if (sent.error) summary.errors.push(sent.error)
    }
  } else {
    const sent = await sendAndRecordText(config, {
      contactId: contact.id,
      to: customerPhone,
      content: reply.text,
      sender: 'bot',
      replyToMessageId: message.id,
    })

    if (sent.ok) {
      summary.replies += 1
      await incrementAiReplyCount(contact.id)
    } else if (sent.error) summary.errors.push(sent.error)
  }

  // The AI asked for a human — stop auto-replying and assign the chat now.
  if (reply.handedOff) {
    await routeAutomaticTransfer({
      businessId: config.business_id,
      contactId: contact.id,
      incomingText: aiText,
      listingId: reply.listingId,
      summary: `AI requested a human handoff. Last customer message: “${text.slice(0, 180)}”`,
    })
  }
}

/** Process a full webhook payload. Safe to call in the background. */
export async function processWebhookPayload(
  payload: WebhookPayload,
  resolveConfig = getConfigByPhoneNumberId,
): Promise<ProcessSummary> {
  const summary: ProcessSummary = {
    received: 0,
    processed: 0,
    duplicates: 0,
    replies: 0,
    flowRuns: 0,
    statuses: 0,
    errors: [],
  }

  for (const entry of payload.entry || []) {
    for (const change of entry.changes || []) {
      if (change.field !== 'messages') continue

      const value = change.value || {}
      const phoneNumberId = value.metadata?.phone_number_id
      if (!phoneNumberId) continue

      const config = await resolveConfig(phoneNumberId)
      if (!config) {
        summary.errors.push(`No WhatsApp configuration found for phone_number_id ${phoneNumberId}`)
        continue
      }

      if (value.statuses?.length) {
        await handleStatuses(config.business_id, value.statuses, summary)
      }

      if (value.errors?.length) {
        const first = value.errors[0]
        await recordConnectionState(config.id || null, {
          connection_status: 'error',
          last_error: `${first.title}${first.message ? `: ${first.message}` : ''}`,
        })
      }

      for (const message of value.messages || []) {
        try {
          await handleMessage(config, value, message, summary)
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Unknown processing error'
          console.error('[whatsapp] message processing failed:', msg)
          summary.errors.push(msg)
        }
      }
    }
  }

  return summary
}
