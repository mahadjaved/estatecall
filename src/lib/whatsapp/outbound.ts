/**
 * Outbound sending: pushes a message to the Meta Cloud API and mirrors it into
 * the local transcript with an accurate delivery status in one step.
 */

import { sendInteractiveButtons, sendMediaMessage, sendTemplateMessage, sendTextMessage, splitForWhatsApp, type OutboundMediaType } from './graph'
import { recordConnectionState } from './config'
import { recordMessage } from './store'
import type { InteractiveMessagePayload, MessageSender, StoredMessage, WhatsAppConfig } from './types'

export interface SendResult {
  ok: boolean
  messages: StoredMessage[]
  waMessageIds: string[]
  error: string | null
  errorCode: number | null
}

/**
 * Send text to a contact and persist it.
 * Long replies are split into multiple WhatsApp messages (4096 char API limit).
 */
export async function sendAndRecordText(
  config: WhatsAppConfig,
  params: {
    contactId: string
    to: string
    content: string
    sender: MessageSender
    senderUserId?: string | null
    replyToMessageId?: string
    replyToInternalMessageId?: string
  }
): Promise<SendResult> {
  const result: SendResult = { ok: false, messages: [], waMessageIds: [], error: null, errorCode: null }

  if (!config.phone_number_id || !config.access_token) {
    result.error = 'WhatsApp is not connected. Add your Phone Number ID and access token in WhatsApp settings.'
    const stored = await recordMessage({
      contactId: params.contactId,
      businessId: config.business_id,
      sender: params.sender,
      senderUserId: params.senderUserId,
      content: params.content,
      status: 'failed',
      errorMessage: result.error,
    })
    if (stored) result.messages.push(stored)
    return result
  }

  const creds = { phoneNumberId: config.phone_number_id, accessToken: config.access_token }
  const chunks = splitForWhatsApp(params.content)
  if (chunks.length === 0) {
    result.error = 'Cannot send an empty message'
    return result
  }

  let allOk = true

  for (const [index, chunk] of chunks.entries()) {
    const response = await sendTextMessage(creds, params.to, chunk, {
      replyToMessageId: index === 0 ? params.replyToMessageId : undefined,
    })

    const waId = response.data?.messages?.[0]?.id || null

    const stored = await recordMessage({
      contactId: params.contactId,
      businessId: config.business_id,
      sender: params.sender,
      senderUserId: params.senderUserId,
      content: chunk,
      waMessageId: waId,
      status: response.ok ? 'sent' : 'failed',
      errorMessage: response.ok ? null : response.error,
      replyToMessageId: index === 0 ? params.replyToInternalMessageId : null,
    })

    if (stored) result.messages.push(stored)
    if (waId) result.waMessageIds.push(waId)

    if (!response.ok) {
      allOk = false
      result.error = response.error
      result.errorCode = response.errorCode
      console.error('[whatsapp] send failed:', response.status, response.error)
      break
    }
  }

  result.ok = allOk

  await recordConnectionState(config.id || null, {
    connection_status: allOk ? 'connected' : 'error',
    last_error: allOk ? null : result.error,
    ...(allOk ? { last_verified_at: new Date().toISOString() } : {}),
  })

  return result
}

/** Start a conversation outside the 24-hour customer service window. */
export async function sendAndRecordTemplate(
  config: WhatsAppConfig,
  params: {
    contactId: string
    to: string
    templateName: string
    languageCode?: string
    bodyParameters?: string[]
    transcriptText?: string
    senderUserId?: string | null
    replyToMessageId?: string
    replyToInternalMessageId?: string
  }
): Promise<SendResult> {
  const result: SendResult = { ok: false, messages: [], waMessageIds: [], error: null, errorCode: null }

  if (!config.phone_number_id || !config.access_token) {
    result.error = 'WhatsApp is not connected.'
    return result
  }

  const response = await sendTemplateMessage(
    { phoneNumberId: config.phone_number_id, accessToken: config.access_token },
    params.to,
    params.templateName,
    params.languageCode || 'en_US',
    params.bodyParameters || []
  )

  const waId = response.data?.messages?.[0]?.id || null
  const stored = await recordMessage({
    contactId: params.contactId,
    businessId: config.business_id,
    sender: 'agent',
    senderUserId: params.senderUserId,
    content: params.transcriptText || `[template: ${params.templateName}]`,
    messageType: 'template',
    waMessageId: waId,
    status: response.ok ? 'sent' : 'failed',
    errorMessage: response.ok ? null : response.error,
    replyToMessageId: params.replyToInternalMessageId,
  })

  if (stored) result.messages.push(stored)
  if (waId) result.waMessageIds.push(waId)
  result.ok = response.ok
  result.error = response.error
  result.errorCode = response.errorCode
  return result
}

/**
 * Send a media attachment (image / video / document / audio) and mirror it
 * into the transcript.
 *
 * The caption — not a filler label — becomes the stored message content when
 * present, so the inbox list preview reads naturally instead of "[image]".
 */
export async function sendAndRecordMedia(
  config: WhatsAppConfig,
  params: {
    contactId: string
    to: string
    mediaType: OutboundMediaType
    mediaUrl: string
    caption?: string
    filename?: string
    sender: MessageSender
    senderUserId?: string | null
    replyToMessageId?: string
    replyToInternalMessageId?: string
  }
): Promise<SendResult> {
  const result: SendResult = { ok: false, messages: [], waMessageIds: [], error: null, errorCode: null }

  if (!config.phone_number_id || !config.access_token) {
    result.error = 'WhatsApp is not connected. Add your Phone Number ID and access token in WhatsApp settings.'
    const stored = await recordMessage({
      contactId: params.contactId,
      businessId: config.business_id,
      sender: params.sender,
      senderUserId: params.senderUserId,
      content: params.caption || `[${params.mediaType}]`,
      messageType: params.mediaType,
      mediaUrl: params.mediaUrl,
      status: 'failed',
      errorMessage: result.error,
    })
    if (stored) result.messages.push(stored)
    return result
  }

  const response = await sendMediaMessage(
    { phoneNumberId: config.phone_number_id, accessToken: config.access_token },
    params.to,
    {
      type: params.mediaType,
      url: params.mediaUrl,
      caption: params.caption,
      filename: params.filename,
    },
    { replyToMessageId: params.replyToMessageId }
  )

  const waId = response.data?.messages?.[0]?.id || null

  const stored = await recordMessage({
    contactId: params.contactId,
    businessId: config.business_id,
    sender: params.sender,
    senderUserId: params.senderUserId,
    replyToMessageId: params.replyToInternalMessageId,
    content: params.caption || params.filename || `[${params.mediaType}]`,
    messageType: params.mediaType,
    mediaUrl: params.mediaUrl,
    waMessageId: waId,
    status: response.ok ? 'sent' : 'failed',
    errorMessage: response.ok ? null : response.error,
  })

  if (stored) result.messages.push(stored)
  if (waId) result.waMessageIds.push(waId)

  result.ok = response.ok
  result.error = response.error
  result.errorCode = response.errorCode

  if (!response.ok) console.error('[whatsapp] media send failed:', response.status, response.error)

  await recordConnectionState(config.id || null, {
    connection_status: response.ok ? 'connected' : 'error',
    last_error: response.ok ? null : response.error,
    ...(response.ok ? { last_verified_at: new Date().toISOString() } : {}),
  })

  return result
}

export async function sendAndRecordButtons(
  config: WhatsAppConfig,
  params: {
    contactId: string
    to: string
    bodyText: string
    buttons: { id: string; title: string }[]
    headerText?: string
    footerText?: string
    sender?: MessageSender
    senderUserId?: string | null
  }
): Promise<SendResult> {
  const result: SendResult = { ok: false, messages: [], waMessageIds: [], error: null, errorCode: null }

  if (!config.phone_number_id || !config.access_token) {
    result.error = 'WhatsApp is not connected.'
    const stored = await recordMessage({
      contactId: params.contactId,
      businessId: config.business_id,
      sender: params.sender || 'bot',
      senderUserId: params.senderUserId,
      content: params.bodyText,
      messageType: 'interactive',
      status: 'failed',
      errorMessage: result.error,
    })
    if (stored) result.messages.push(stored)
    return result
  }

  const response = await sendInteractiveButtons(
    { phoneNumberId: config.phone_number_id, accessToken: config.access_token },
    params.to,
    {
      bodyText: params.bodyText,
      buttons: params.buttons,
      headerText: params.headerText,
      footerText: params.footerText,
    }
  )

  const waId = response.data?.messages?.[0]?.id || null
  const interactivePayload: InteractiveMessagePayload = {
    type: 'button', bodyText: params.bodyText, buttons: params.buttons.slice(0, 3),
    headerText: params.headerText, footerText: params.footerText,
  }

  const stored = await recordMessage({
    contactId: params.contactId,
    businessId: config.business_id,
    sender: params.sender || 'bot',
    senderUserId: params.senderUserId,
    content: params.bodyText,
    messageType: 'interactive',
    waMessageId: waId,
    status: response.ok ? 'sent' : 'failed',
    errorMessage: response.ok ? null : response.error,
    interactivePayload,
  })

  if (stored) result.messages.push(stored)
  if (waId) result.waMessageIds.push(waId)

  result.ok = response.ok
  result.error = response.error
  result.errorCode = response.errorCode

  if (!response.ok) console.error('[whatsapp] buttons send failed:', response.status, response.error)

  await recordConnectionState(config.id || null, {
    connection_status: response.ok ? 'connected' : 'error',
    last_error: response.ok ? null : response.error,
    ...(response.ok ? { last_verified_at: new Date().toISOString() } : {}),
  })

  return result
}
