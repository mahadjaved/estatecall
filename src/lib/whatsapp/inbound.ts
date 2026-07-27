/**
 * Inbound webhook processing.
 *
 * Flow for each inbound message:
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
  disableAutoReply,
  ensureLead,
  incrementAiReplyCount,
  isDuplicateInbound,
  markConversationPending,
  recordMessage,
  reopenConversation,
  setBotStatus,
  upsertContact,
} from './store'
import { loadAiConfig } from '@/lib/ai/config'
import { dispatchInboundToFlows } from '@/lib/flows/engine'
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
  statuses: number
  /** Inbound messages consumed by an active flow run. */
  flows: number
  errors: string[]
}

/**
 * Normalize an inbound webhook message for the Flows engine.
 *
 * Interactive replies carry a stable `id` that the engine branches on;
 * everything else is treated as free text.
 */
function toParsedInbound(message: WebhookMessage, text: string): ParsedInbound | null {
  const metaMessageId = message.id || ''

  if (message.type === 'interactive') {
    const reply = message.interactive?.button_reply || message.interactive?.list_reply
    if (reply) {
      return { kind: 'interactive', text: reply.title || '', replyId: reply.id, metaMessageId }
    }
  }

  // Legacy quick-reply buttons arrive as `button` with a payload.
  if (message.type === 'button' && message.button) {
    return {
      kind: 'interactive',
      text: message.button.text || '',
      replyId: message.button.payload || message.button.text || '',
      metaMessageId,
    }
  }

  if (message.type === 'text') {
    return { kind: 'text', text, metaMessageId }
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
  if (!supabase) return 'EstateCall AI'
  const { data } = await supabase.from('businesses').select('name').eq('id', businessId).limit(1).maybeSingle()
  return (data as { name?: string } | null)?.name || 'EstateCall AI'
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

  const contact = await upsertContact({
    businessId: config.business_id,
    phoneNumber: customerPhone,
    name: profileName,
  })

  if (!contact) {
    summary.errors.push(`Could not create contact for ${customerPhone}`)
    return
  }

  const { text, aiText, mediaId } = extractContent(message)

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
    timestamp: message.timestamp ? new Date(Number(message.timestamp) * 1000).toISOString() : undefined,
  })

  await ensureLead(config.business_id, customerPhone, profileName)

  // A customer replying to a closed thread reopens it.
  if (contact.status === 'closed') await reopenConversation(contact.id)

  summary.processed += 1

  // Reactions never warrant a reply.
  if (message.type === 'reaction' || !aiText) return

  if (config.phone_number_id && config.access_token && message.id) {
    // Best effort: blue ticks + typing indicator while the AI thinks.
    void markMessageAsRead({ phoneNumberId: config.phone_number_id, accessToken: config.access_token }, message.id)
  }

  if (!config.is_active) return

  // Flows take priority over the AI agent: a scripted journey is explicit
  // intent from the operator, so it must not be talked over by the LLM.
  const parsed = toParsedInbound(message, text)
  if (parsed) {
    // "First inbound" = this message is the only one the contact has sent.
    const isFirstInbound = !contact.last_inbound_at

    const dispatch = await dispatchInboundToFlows({
      businessId: config.business_id,
      contactId: contact.id,
      phone: customerPhone,
      message: parsed,
      isFirstInbound,
      botPaused: contact.bot_status === 'paused',
    })

    if (dispatch.handled) {
      summary.flows += 1
      return
    }
  }

  if (!config.auto_reply) return
  if (contact.bot_status === 'paused') return
  if (contact.ai_autoreply_disabled) return

  // The AI Agent suite's master switch and per-conversation reply cap.
  const aiConfig = await loadAiConfig(config.business_id)
  if (aiConfig) {
    if (!aiConfig.isActive || !aiConfig.autoReplyEnabled) return
    if ((contact.ai_reply_count ?? 0) >= aiConfig.autoReplyMaxPerConversation) {
      // Cap reached: stop answering and queue the thread for a human once.
      await markConversationPending(contact.id)
      await disableAutoReply(contact.id)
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

  // The AI asked for a human — stop auto-replying and queue it for an agent.
  if (reply.handedOff) {
    await setBotStatus(contact.id, 'paused')
    await markConversationPending(contact.id)
    await disableAutoReply(contact.id)
  }
}

/** Process a full webhook payload. Safe to call in the background. */
export async function processWebhookPayload(payload: WebhookPayload): Promise<ProcessSummary> {
  const summary: ProcessSummary = { received: 0, processed: 0, duplicates: 0, replies: 0, statuses: 0, flows: 0, errors: [] }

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
