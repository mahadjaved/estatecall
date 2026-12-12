import { randomUUID } from 'node:crypto'
import { BookingError, mutateAppointment } from '@/lib/crm/booking/service'
import { dispatchBookings } from '@/lib/crm/booking/outbox'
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
      const timeZone = typeof data.timezone === 'string' ? data.timezone : 'UTC'
      dateStr = d.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone })
      timeStr = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone, timeZoneName: 'short' })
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

async function deleteDraft(businessId: string, contactId: string, token: string) {
  const db = createServiceClient()
  if (!db) return false
  const { data, error } = await db.from('whatsapp_appointment_drafts').delete()
    .eq('business_id', businessId).eq('contact_id', contactId)
    .eq('data->>bookingToken', token).select('id').maybeSingle()
  return !error && Boolean(data)
}

async function createAppointmentFromDraft(businessId: string, contactId: string, draft: Record<string, unknown>) {
  const db = createServiceClient()
  if (!db) throw new BookingError(503, 'temporarily_unavailable', 'Booking is temporarily unavailable.')
  const email = typeof draft.lead_email === 'string' && draft.lead_email.includes('@')
    && draft.lead_email.toLowerCase() !== 'optional@email.com' ? draft.lead_email : undefined
  return mutateAppointment(db, { businessId, source: 'whatsapp' }, {
    command: 'create', requestId: draft.bookingToken, contactId,
    name: draft.lead_name, email, scheduledAt: draft.preferred_time,
    timezone: draft.timezone || 'UTC', notes: draft.notes,
  })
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
  // The preview binds each button and text confirmation to an immutable
  // token. An old reply can only find its own receipt or expire.
  const buttonAction = interactiveReplyId?.match(/^appointment_confirm_(yes|no):([\w-]{36})$/)
  const textAction = text.trim().match(/^(yes|no)\s+([\w-]{36})$/i)
  const action = buttonAction || textAction
  if (action || interactiveReplyId?.startsWith('appointment_confirm_') || /^(yes|no)$/i.test(text.trim())) {
    const { draft, error } = await getLatestDraft(config.business_id, contact.id)
    if (action || draft || error || interactiveReplyId?.startsWith('appointment_confirm_')) {
      let response: string | undefined
      const token = action?.[2]
      if (token && draft?.data.bookingToken === token) {
        if (action?.[1].toLowerCase() === 'no') {
          response = await deleteDraft(config.business_id, contact.id, token)
            ? 'The viewing draft was cancelled. Tell me what you would like to change.'
            : 'This viewing preview is no longer current.'
        } else {
          try {
            const result = await createAppointmentFromDraft(config.business_id, contact.id, draft.data)
            await deleteDraft(config.business_id, contact.id, token)
            if (result.confirmation === 'accepted') summary.replies += Number(!result.replayed)
          } catch (failure) {
            response = failure instanceof BookingError ? failure.message : 'The booking service is temporarily unavailable. Retry from the same preview.'
          }
        }
      } else if (token && action?.[1].toLowerCase() === 'yes') {
        const db = createServiceClient()
        const receipt = await db?.from('crm_booking_commands').select('appointment_id')
          .eq('business_id', config.business_id).eq('scope', 'whatsapp:' + contact.id)
          .eq('request_id', token).maybeSingle()
        if (receipt?.data?.appointment_id && db) {
          await dispatchBookings(db, receipt.data.appointment_id).catch(() => undefined)
        } else {
          response = error || receipt?.error ? 'The booking service is temporarily unavailable. Try the same preview again.'
            : 'This viewing preview has expired. Ask for a fresh preview.'
        }
      } else {
        response = error ? 'The booking service is temporarily unavailable.'
          : draft?.data.bookingToken ? 'Use the buttons or the reply code on the current viewing preview.'
          : 'This viewing preview has expired. Ask for a fresh preview.'
      }
      if (response) {
        const sent = await sendAndRecordText(config, {
          contactId: contact.id, to: customerPhone, content: response, sender: 'bot', replyToMessageId: message.id,
        })
        if (sent.ok) summary.replies += 1
        else summary.errors.push(sent.error || 'Could not send the viewing response')
      }
      if (config.phone_number_id && config.access_token && message.id) {
        void markMessageAsRead({ phoneNumberId: config.phone_number_id, accessToken: config.access_token }, message.id)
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

      const proposed = reply.bookingData.preferred_time
      if (!/(Z|[+-]\d{2}:\d{2})$/.test(proposed) || !Number.isFinite(Date.parse(proposed))) {
        const sent = await sendAndRecordText(config, {
          contactId: contact.id, to: customerPhone, sender: 'bot', replyToMessageId: message.id,
          content: 'Please send the date, time, and time zone for the viewing.',
        })
        if (sent.ok) summary.replies += 1
        return
      }
      const token = randomUUID()
      bookingJson.bookingToken = token
      bookingJson.timezone = reply.bookingData.timezone || 'UTC'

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

      const draftText = formatDraftMessage(bookingJson, customerPhone)

      // Try to send with YES/NO buttons, fallback to plain text if button send fails
      const buttonResult = await sendAndRecordButtons(config, {
        contactId: contact.id,
        to: customerPhone,
        bodyText: draftText,
        buttons: [
          { id: APPOINTMENT_YES + ':' + token, title: 'YES' },
          { id: APPOINTMENT_NO + ':' + token, title: 'NO' },
        ],
        footerText: 'Confirm appointment?',
      })

      if (buttonResult.ok) {
        summary.replies += 1
        await incrementAiReplyCount(contact.id)
      } else {
        // Fallback to text if buttons fail (some numbers/templates restrictions)
        const fallbackText = `${draftText}\n\nReply YES ${token} to confirm or NO ${token} to cancel.`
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
