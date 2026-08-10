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
import { sendAndRecordText } from './outbound'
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

  // The AI asked for a human — stop auto-replying and assign the chat now.
  if (reply.handedOff) {
    const reason = reply.handoffReason || ''
    const wantsAppointment = /appointment|book|booking|viewing|schedule|tour|visit|view/i.test(reason)
    await routeAutomaticTransfer({
      businessId: config.business_id,
      contactId: contact.id,
      incomingText: aiText,
      listingId: reply.listingId,
      summary:
        (wantsAppointment
          ? 'Customer wants to book a viewing — AI handed off so a sales agent registers it manually. '
          : '') +
        `AI requested a human handoff${reason ? ` (${reason})` : ''}. Last customer message: “${text.slice(0, 180)}”`,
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
