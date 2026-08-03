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

function formatDraftMessage(data: Record<string, unknown>, customerPhone: string): string {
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
  let msg = `Appointment Drafted\n\nName: ${name}\nPhone: ${phone}\nDate: ${dateStr}\nTime: ${timeStr}`
  if (notes) msg += `\nNotes: ${notes}`
  msg += `\n\nPlease confirm if this looks correct.`
  return msg
}

async function getLatestDraft(businessId: string, contactId: string): Promise<{ id: string; data: Record<string, unknown> } | null> {
  const supabase = createServiceClient()
  if (!supabase) return null
  const { data } = await supabase
    .from('whatsapp_appointment_drafts')
    .select('id, data')
    .eq('business_id', businessId)
    .eq('contact_id', contactId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (!data) return null
  return { id: (data as { id: string }).id, data: (data as { data: Record<string, unknown> }).data }
}

async function storeDraft(businessId: string, contactId: string, draftData: Record<string, unknown>): Promise<void> {
  const supabase = createServiceClient()
  if (!supabase) return
  // Keep only one draft per contact - delete old
  await supabase.from('whatsapp_appointment_drafts').delete().eq('business_id', businessId).eq('contact_id', contactId)
  await supabase.from('whatsapp_appointment_drafts').insert({
    business_id: businessId,
    contact_id: contactId,
    data: draftData,
  })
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

  // Validate time is top of hour
  const preferred = (draft.preferred_time as string) || (draft.scheduled_at as string) || (draft.time as string) || ''
  let scheduledAtDate = new Date()
  if (preferred) {
    try {
      const d = new Date(preferred)
      if (!isNaN(d.getTime())) {
        d.setMinutes(0, 0, 0)
        scheduledAtDate = d
      }
    } catch {}
  } else {
    scheduledAtDate.setHours(scheduledAtDate.getHours() + 1, 0, 0, 0)
  }
  const scheduledAt = scheduledAtDate.toISOString()

  // Check for 45-min window conflict
  const start = new Date(scheduledAt)
  const windowStart = new Date(start.getTime() - 45 * 60 * 1000).toISOString()
  const windowEnd = new Date(start.getTime() + 45 * 60 * 1000).toISOString()

  const { data: conflicting } = await supabase
    .from('appointments')
    .select('id')
    .eq('business_id', businessId)
    .neq('status', 'cancelled')
    .gte('scheduled_at', windowStart)
    .lte('scheduled_at', windowEnd)
    .limit(1)

  if (conflicting && conflicting.length > 0) {
    return { ok: false, error: 'This time slot conflicts with an existing appointment. Each appointment has a 45-minute window. Please choose a different time.' }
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

  const { error } = await supabase.from('appointments').insert(payload)
  if (error) {
    console.error('[whatsapp] createAppointmentFromDraft error:', error.message)
    return { ok: false, error: error.message }
  }

  // Also create notification
  try {
    await supabase.from('notifications').insert({
      business_id: businessId,
      type: 'appointment',
      title: 'New Appointment',
      description: `${(draft.lead_name as string) || 'Lead'} booked an appointment via WhatsApp`,
      is_read: false,
    })
  } catch {}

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
    message.interactive?.button_reply?.id || message.interactive?.list_reply?.id || null

  let mediaUrl: string | null = null
  if (mediaId && config.phone_number_id && config.access_token) {
    const media = await getMediaUrl(
      { phoneNumberId: config.phone_number_id, accessToken: config.access_token },
      mediaId
    )
    mediaUrl = media.data?.url || null
  }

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
    timestamp: message.timestamp ? new Date(Number(message.timestamp) * 1000).toISOString() : undefined,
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
  const draft = await getLatestDraft(config.business_id, contact.id)
  if (draft) {
    const cleanedText = text.trim().toLowerCase()
    const isYesButton = interactiveReplyId === APPOINTMENT_YES
    const isNoButton = interactiveReplyId === APPOINTMENT_NO
    const isAffirmative = isYesButton || /^(yes|yep|yeah|yup|confirm|confirmed|ok|okay|sure|looks good|correct|that works|yes please|yes confirm|y|confirm appointment)(\b|!|\.|,|$)/i.test(cleanedText)
    const isNegative = isNoButton || /^(no|nope|nah|cancel|not right|change|incorrect|n|stop)(\b|!|\.|,|$)/i.test(cleanedText)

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
          const confirmMsg = `✅ Your appointment has been booked!\n\n${formatDraftMessage(draft.data, customerPhone)}\n\nWe look forward to seeing you!`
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

      await storeDraft(config.business_id, contact.id, bookingJson)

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
