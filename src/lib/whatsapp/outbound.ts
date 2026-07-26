/**
 * Outbound sending: pushes a message to the Meta Cloud API and mirrors it into
 * the local transcript with an accurate delivery status in one step.
 */

import { sendTemplateMessage, sendTextMessage, splitForWhatsApp } from './graph'
import { recordConnectionState } from './config'
import { recordMessage } from './store'
import type { MessageSender, StoredMessage, WhatsAppConfig } from './types'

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
    replyToMessageId?: string
  }
): Promise<SendResult> {
  const result: SendResult = { ok: false, messages: [], waMessageIds: [], error: null, errorCode: null }

  if (!config.phone_number_id || !config.access_token) {
    result.error = 'WhatsApp is not connected. Add your Phone Number ID and access token in WhatsApp settings.'
    const stored = await recordMessage({
      contactId: params.contactId,
      businessId: config.business_id,
      sender: params.sender,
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
      content: chunk,
      waMessageId: waId,
      status: response.ok ? 'sent' : 'failed',
      errorMessage: response.ok ? null : response.error,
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
    content: params.transcriptText || `[template: ${params.templateName}]`,
    messageType: 'template',
    waMessageId: waId,
    status: response.ok ? 'sent' : 'failed',
    errorMessage: response.ok ? null : response.error,
  })

  if (stored) result.messages.push(stored)
  if (waId) result.waMessageIds.push(waId)
  result.ok = response.ok
  result.error = response.error
  result.errorCode = response.errorCode
  return result
}
