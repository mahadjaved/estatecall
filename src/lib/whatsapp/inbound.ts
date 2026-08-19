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
import { getMediaUrl, markMessageAsRead, normalizePhone } from './graph'
import { sendAndRecordButtons, sendAndRecordText } from './outbound'
import { createServiceClient } from './supabase'
import {
  applyDeliveryStatus,
  ensureLead,
  incrementAiReplyCount,
  isDuplicateInbound,
  recordMessage,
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

type AppointmentConfirmationChoice = 'yes' | 'no'

/** Resolve both current interactive replies and legacy quick-reply payloads. */
export function appointmentConfirmationChoice(
  message: WebhookMessage,
  text: string,
  allowNaturalLanguage: boolean
): AppointmentConfirmationChoice | null {
  const replyId =
    message.interactive?.button_reply?.id ||
    message.interactive?.list_reply?.id ||
    (message.type === 'button' ? message.button?.payload : null)
  if (replyId === APPOINTMENT_YES) return 'yes'
  if (replyId === APPOINTMENT_NO) return 'no'
  if (!allowNaturalLanguage) return null

  const cleanedText = text.trim().toLowerCase()
  const normalizedText = cleanedText.replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim()
  const affirmativeExact = new Set([
    'yes', 'y', 'yep', 'yeah', 'yup', 'ok', 'okay', 'sure', 'confirm', 'confirmed',
    'correct', 'yes please', 'yes confirm', 'confirm appointment', 'that works',
    'looks good', 'looks great', 'looks perfect', 'perfect', 'great',
  ])
  const negativeExact = new Set([
    'no', 'nope', 'nah', 'n', 'cancel', 'stop', 'not right', 'change', 'incorrect', 'wrong',
  ])
  const startsWithAffirmative = /^(yes|yep|yeah|yup|confirm|confirmed|ok|okay|sure|looks good|looks great|looks perfect|correct|that works|perfect|great|yes please|yes confirm|y)\b/i.test(cleanedText)
  const startsWithNegative = /^(no|nope|nah|cancel|not right|change|incorrect|wrong|n|stop)\b/i.test(cleanedText)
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

  if (
    affirmativeExact.has(cleanedText) ||
    affirmativeExact.has(normalizedText) ||
    startsWithAffirmative ||
    containsAffirmative
  ) return 'yes'
  if (
    negativeExact.has(cleanedText) ||
    negativeExact.has(normalizedText) ||
    startsWithNegative ||
    containsNegative
  ) return 'no'
  return null
}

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
    }
  } catch {}
  const notes = (data.notes as string) || ''
  let details = `Name: ${name}\nPhone: ${phone}\nDate: ${dateStr}\nTime: ${timeStr}`
  if (notes) details += `\nNotes: ${notes}`
  return details
}

function formatDraftMessage(data: Record<string, unknown>, customerPhone: string): string {
  return `Appointment Drafted\n\n${formatAppointmentDetails(data, customerPhone)}\n\nPlease confirm if this looks correct.`
}

export function formatBookedMessage(data: Record<string, unknown>, customerPhone: string): string {
  return `✅ Your appointment has been booked!\n\n${formatAppointmentDetails(data, customerPhone)}\n\nWe look forward to seeing you!`
}

async function getLatestDraft(businessId: string, contactId: string): Promise<{ id: string; data: Record<string, unknown> } | null> {
  const supabase = createServiceClient()
  if (!supabase) return null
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
    return null
  }
  if (!data) return null
  return { id: (data as { id: string }).id, data: (data as { data: Record<string, unknown> }).data }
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
): Promise<boolean> {
  const supabase = createServiceClient()
  if (!supabase) return false
  try {
    // Keep only one pending draft per contact. Do not send confirmation buttons
    // unless persistence succeeds; otherwise YES would fall through to the AI.
    const { error: deleteError } = await supabase
      .from('whatsapp_appointment_drafts')
      .delete()
      .eq('business_id', businessId)
      .eq('contact_id', contactId)
    if (deleteError) {
      console.error('[whatsapp] storeDraft cleanup error:', deleteError.message)
      return false
    }
    const { error } = await supabase.from('whatsapp_appointment_drafts').insert({
      business_id: businessId,
      contact_id: contactId,
      data: draftData,
    })
    if (error) {
      console.error('[whatsapp] storeDraft insert error:', error.message)
      return false
    }
    return true
  } catch (err) {
    console.error('[whatsapp] storeDraft failed:', err)
    return false
  }
}

async function deleteDrafts(businessId: string, contactId: string): Promise<boolean> {
  const supabase = createServiceClient()
  if (!supabase) return false
  const { error } = await supabase
    .from('whatsapp_appointment_drafts')
    .delete()
    .eq('business_id', businessId)
    .eq('contact_id', contactId)
  if (error) console.error('[whatsapp] deleteDrafts failed:', error.message)
  return !error
}

/**
 * Claim a draft before creating the appointment. Only one concurrent YES can
 * delete this exact row; repeated/double taps become idempotent no-ops.
 */
async function consumeDraft(
  businessId: string,
  contactId: string,
  draftId: string
): Promise<boolean> {
  const supabase = createServiceClient()
  if (!supabase) return false
  const { data, error } = await supabase
    .from('whatsapp_appointment_drafts')
    .delete()
    .eq('id', draftId)
    .eq('business_id', businessId)
    .eq('contact_id', contactId)
    .select('id')
  if (error) {
    console.error('[whatsapp] consumeDraft failed:', error.message)
    return false
  }
  return Array.isArray(data) && data.length === 1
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

async function handleStatuses(statuses: WebhookStatus[], summary: ProcessSummary) {
  for (const status of statuses) {
    const failure = status.errors?.[0]
    const errorMessage = failure ? `${failure.title}${failure.message ? `: ${failure.message}` : ''}` : null
    await applyDeliveryStatus(status.id, status.status as MessageStatus, errorMessage)
    summary.statuses += 1
  }
}

async function handleMessage(config: WhatsAppConfig, value: WebhookValue, message: WebhookMessage, summary: ProcessSummary) {
  summary.received += 1

  if (message.id && (await isDuplicateInbound(message.id))) {
    summary.duplicates += 1
    return
  }

  const customerPhone = normalizePhone(message.from)
  const profileName = value.contacts?.find((c) => c.wa_id === message.from)?.profile?.name || null

  const { contact, created: contactIsNew } = await upsertContactDetailed({
    businessId: config.business_id,
    phoneNumber: customerPhone,
    name: profileName,
  })

  if (!contact) {
    summary.errors.push(`Could not create contact for ${customerPhone}`)
    return
  }

  // Captured before we store this message, so "is this their first
  // inbound?" isn't invalidated by the row we're about to write.
  const isFirstInboundMessage = contactIsNew || !contact.last_inbound_at

  const { text, aiText, mediaId } = extractContent(message)

  const interactiveReplyId =
    message.interactive?.button_reply?.id ||
    message.interactive?.list_reply?.id ||
    (message.type === 'button' ? message.button?.payload : null) ||
    null

  let mediaUrl: string | null = null
  if (mediaId && config.phone_number_id && config.access_token) {
    const media = await getMediaUrl(
      { phoneNumberId: config.phone_number_id, accessToken: config.access_token },
      mediaId
    )
    mediaUrl = media.data?.url || null
  }

  const inboundTimestamp = message.timestamp
    ? new Date(Number(message.timestamp) * 1000).toISOString()
    : new Date().toISOString()
  const historySince = contact.status === 'closed' ? inboundTimestamp : null

  await recordMessage({
    contactId: contact.id,
    businessId: config.business_id,
    sender: 'user',
    content: text,
    messageType: message.type || 'text',
    mediaUrl,
    waMessageId: message.id,
    status: 'delivered',
    interactiveReplyId,
    timestamp: inboundTimestamp,
  })

  // Surface inbound WhatsApp traffic in the dashboard notifications inbox
  // (and floating toasts). Skip pure reactions — they aren't actionable.
  if (message.type !== 'reaction') {
    await notifyWhatsAppInbound({
      businessId: config.business_id,
      contactId: contact.id,
      contactName: profileName || contact.name || customerPhone,
      preview: text,
      recipientUserId: contact.status === 'closed' ? null : contact.assigned_to,
    })
  }

  await ensureLead(config.business_id, customerPhone, profileName)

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

  // ------------------------------------------------------------------
  // Appointment confirmation via YES/NO buttons or natural text replies (WhatsApp flow)
  // ------------------------------------------------------------------
  const explicitAppointmentChoice = appointmentConfirmationChoice(message, text, false)
  const draft = await getLatestDraft(config.business_id, contact.id)

  // Old WhatsApp buttons remain tappable after a message is handled. Never let
  // a repeated tap fall through to the AI, which used to generate a fresh
  // BOOKING_DATA block and start the confirmation loop again.
  if (!draft && explicitAppointmentChoice) {
    const sent = await sendAndRecordText(config, {
      contactId: contact.id,
      to: customerPhone,
      content: 'This appointment response has already been processed. No duplicate appointment or draft was created.',
      sender: 'bot',
      replyToMessageId: message.id,
    })
    if (sent.ok) summary.replies += 1
    else summary.errors.push(sent.error || 'Failed to send appointment status')
    return
  }

  if (draft) {
    const choice = explicitAppointmentChoice || appointmentConfirmationChoice(message, text, true)
    if (choice) {
      // Claim first. If two YES webhooks race, only one can delete this row and
      // proceed to appointment creation.
      const claimed = await consumeDraft(config.business_id, contact.id, draft.id)
      if (!claimed) {
        const sent = await sendAndRecordText(config, {
          contactId: contact.id,
          to: customerPhone,
          content: 'This appointment response has already been processed. No duplicate appointment was created.',
          sender: 'bot',
          replyToMessageId: message.id,
        })
        if (sent.ok) summary.replies += 1
        else summary.errors.push(sent.error || 'Failed to send appointment status')
        return
      }

      if (choice === 'yes') {
        const preferredTime =
          (draft.data.preferred_time as string) ||
          (draft.data.scheduled_at as string) ||
          ''
        const alreadyBooked = preferredTime
          ? await hasRecentAppointment(config.business_id, customerPhone, preferredTime)
          : false

        if (alreadyBooked) {
          await deleteDrafts(config.business_id, contact.id)
          const sent = await sendAndRecordText(config, {
            contactId: contact.id,
            to: customerPhone,
            content: `This appointment was already booked.\n\n${formatAppointmentDetails(draft.data, customerPhone)}\n\nNo duplicate appointment was created.`,
            sender: 'bot',
            replyToMessageId: message.id,
          })
          if (sent.ok) summary.replies += 1
          else summary.errors.push(sent.error || 'Failed to send appointment status')
        } else {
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

          const result = await createAppointmentFromDraft(
            config.business_id,
            contact.id,
            customerPhone,
            draft.data,
            agentIdForAppointment
          )
          // Remove any older duplicate draft rows regardless of outcome. A
          // failed confirmation must not remain armed and loop forever.
          await deleteDrafts(config.business_id, contact.id)

          if (result.ok) {
            const sent = await sendAndRecordText(config, {
              contactId: contact.id,
              to: customerPhone,
              content: formatBookedMessage(draft.data, customerPhone),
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
              content: `⚠️ ${errMsg}\n\nThe draft has been closed. Please tell me a different date or time and I will prepare a new one.`,
              sender: 'bot',
              replyToMessageId: message.id,
            })
            if (sent.ok) summary.replies += 1
            else summary.errors.push(sent.error || 'Failed to send booking error')
          }
        }
      } else {
        await deleteDrafts(config.business_id, contact.id)
        const sent = await sendAndRecordText(config, {
          contactId: contact.id,
          to: customerPhone,
          content: `No problem! The draft has been cancelled.\n\nWhat would you like to change? You can tell me a new date, time, or other details and I'll prepare a new draft.`,
          sender: 'bot',
          replyToMessageId: message.id,
        })
        if (sent.ok) summary.replies += 1
        else summary.errors.push(sent.error || 'Failed to send cancellation')
      }

      if (config.phone_number_id && config.access_token && message.id) {
        void markMessageAsRead(
          { phoneNumberId: config.phone_number_id, accessToken: config.access_token },
          message.id
        )
      }
      return
    }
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
  if (message.type === 'reaction' || !aiText) return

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
    currentWaMessageId: message.id,
    historySince,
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
          const alreadyMsg = `✅ You already have an appointment booked for this time!\n\n${formatAppointmentDetails(bookingJson, customerPhone)}\n\nNo duplicate appointment was created. If you'd like to change it, tell me the new date or time.`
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
      const existingDraft = await getLatestDraft(config.business_id, contact.id)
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

      const draftStored = await storeDraft(config.business_id, contact.id, bookingJson)
      if (!draftStored) {
        const sent = await sendAndRecordText(config, {
          contactId: contact.id,
          to: customerPhone,
          content: 'I could not save the appointment draft, so no confirmation is pending. Please try again in a moment.',
          sender: 'bot',
          replyToMessageId: message.id,
        })
        if (sent.ok) summary.replies += 1
        else summary.errors.push(sent.error || 'Failed to save or report appointment draft')
        return
      }

      // Render both the pending and booked states from the same deterministic
      // details formatter. Reusing model-authored draft prose made the details
      // appear to change after confirmation.
      const draftText = formatDraftMessage(bookingJson, customerPhone)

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
export async function processWebhookPayload(payload: WebhookPayload): Promise<ProcessSummary> {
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

      const config = await getConfigByPhoneNumberId(phoneNumberId)
      if (!config) {
        summary.errors.push(`No WhatsApp configuration found for phone_number_id ${phoneNumberId}`)
        continue
      }

      if (value.statuses?.length) {
        await handleStatuses(value.statuses, summary)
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
