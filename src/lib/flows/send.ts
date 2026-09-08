/**
 * Outbound bridge between the flow engine and EstateCall's WhatsApp
 * pipeline.
 *
 * Replaces wacrm's `src/lib/flows/meta-send.ts`. Theirs talks to the
 * Graph API directly and writes its own `messages` rows; ours delegates
 * to `src/lib/whatsapp/{graph,outbound}.ts` so bot messages sent by a
 * flow are indistinguishable from every other outbound message —
 * same delivery-status tracking, same transcript rows, same inbox
 * rendering, same connection-state bookkeeping.
 *
 * Every function returns the Meta message id (or throws) so the engine
 * can stash `last_prompt_message_id` on the run and log it.
 */

import { getConfigByBusinessId } from '@/lib/whatsapp/config'
import { sendInteractiveButtons, sendInteractiveList } from '@/lib/whatsapp/graph'
import { sendAndRecordMedia, sendAndRecordTemplate, sendAndRecordText } from '@/lib/whatsapp/outbound'
import { recordMessage } from '@/lib/whatsapp/store'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import type { WhatsAppConfig } from '@/lib/whatsapp/types'

export interface EngineSendTarget {
  businessId: string
  contactId: string
}

interface ResolvedTarget {
  config: WhatsAppConfig
  phone: string
}

/**
 * Look up the workspace's WhatsApp credentials and the contact's phone
 * number in one place. Throws with an actionable message — the engine
 * turns that into a `flow_run_events` error row the user can read on
 * the run-history screen.
 */
async function resolveTarget(target: EngineSendTarget): Promise<ResolvedTarget> {
  const supabase = createServiceClient()
  if (!supabase) throw new Error('Supabase service role client is not configured')

  const config = await getConfigByBusinessId(target.businessId)
  if (!config?.phone_number_id || !config.access_token) {
    throw new Error('WhatsApp is not connected for this workspace')
  }

  const { data: contact } = await supabase
    .from('contacts')
    .select('phone_number')
    .eq('id', target.contactId)
    .eq('business_id', target.businessId)
    .maybeSingle()

  const phone = (contact as { phone_number?: string } | null)?.phone_number
  if (!phone) throw new Error('Contact has no phone number')

  return { config, phone }
}

/** Look up our internal messages.id for a Meta message id. */
export async function findMessageIdByWaId(waMessageId: string | null): Promise<string | null> {
  if (!waMessageId) return null
  const supabase = createServiceClient()
  if (!supabase) return null
  const { data } = await supabase
    .from('messages')
    .select('id')
    .eq('wa_message_id', waMessageId)
    .limit(1)
    .maybeSingle()
  return (data as { id?: string } | null)?.id ?? null
}

export async function engineSendText(
  target: EngineSendTarget,
  text: string
): Promise<{ wa_message_id: string | null }> {
  const { config, phone } = await resolveTarget(target)
  const result = await sendAndRecordText(config, {
    contactId: target.contactId,
    to: phone,
    content: text,
    sender: 'bot',
  })
  if (!result.ok) throw new Error(result.error || 'WhatsApp text send failed')
  return { wa_message_id: result.waMessageIds[0] ?? null }
}

export async function engineSendMedia(
  target: EngineSendTarget,
  params: {
    mediaType: 'image' | 'video' | 'document'
    mediaUrl: string
    caption?: string
    filename?: string
  }
): Promise<{ wa_message_id: string | null }> {
  const { config, phone } = await resolveTarget(target)
  const result = await sendAndRecordMedia(config, {
    contactId: target.contactId,
    to: phone,
    mediaType: params.mediaType,
    mediaUrl: params.mediaUrl,
    caption: params.caption,
    filename: params.filename,
    sender: 'bot',
  })
  if (!result.ok) throw new Error(result.error || 'WhatsApp media send failed')
  return { wa_message_id: result.waMessageIds[0] ?? null }
}

export async function engineSendTemplate(
  target: EngineSendTarget,
  params: { templateName: string; language?: string; params: string[] }
): Promise<{ wa_message_id: string | null }> {
  const { config, phone } = await resolveTarget(target)
  const result = await sendAndRecordTemplate(config, {
    contactId: target.contactId,
    to: phone,
    templateName: params.templateName,
    languageCode: params.language || 'en_US',
    bodyParameters: params.params,
  })
  if (!result.ok) throw new Error(result.error || 'WhatsApp template send failed')
  return { wa_message_id: result.waMessageIds[0] ?? null }
}

/**
 * Interactive sends have no `sendAndRecord*` wrapper in
 * `outbound.ts` (the inbox composer has no button/list UI), so this
 * pairs the Graph call with the transcript write itself. The stored
 * content is the body text so the inbox preview reads naturally
 * instead of "[interactive]".
 */
export async function engineSendButtons(
  target: EngineSendTarget,
  params: {
    bodyText: string
    buttons: { id: string; title: string }[]
    headerText?: string
    footerText?: string
  }
): Promise<{ wa_message_id: string | null }> {
  const { config, phone } = await resolveTarget(target)

  const response = await sendInteractiveButtons(
    { phoneNumberId: config.phone_number_id!, accessToken: config.access_token! },
    phone,
    params
  )

  const waId = response.data?.messages?.[0]?.id || null
  await recordMessage({
    contactId: target.contactId,
    businessId: target.businessId,
    sender: 'bot',
    content: params.bodyText,
    messageType: 'interactive',
    interactivePayload: { type: 'button', buttons: params.buttons.slice(0, 3).map((b) => ({ id: b.id.slice(0, 256), title: b.title.slice(0, 20) })), headerText: params.headerText?.slice(0, 60), footerText: params.footerText?.slice(0, 60) },
    waMessageId: waId,
    status: response.ok ? 'sent' : 'failed',
    errorMessage: response.ok ? null : response.error,
  })

  if (!response.ok) throw new Error(response.error || 'WhatsApp buttons send failed')
  return { wa_message_id: waId }
}

export async function engineSendList(
  target: EngineSendTarget,
  params: {
    bodyText: string
    buttonLabel: string
    sections: { title?: string; rows: { id: string; title: string; description?: string }[] }[]
    headerText?: string
    footerText?: string
  }
): Promise<{ wa_message_id: string | null }> {
  const { config, phone } = await resolveTarget(target)

  const response = await sendInteractiveList(
    { phoneNumberId: config.phone_number_id!, accessToken: config.access_token! },
    phone,
    params
  )

  const waId = response.data?.messages?.[0]?.id || null
  let remaining = 10
  const sections = params.sections.map((section) => {
    const rows = section.rows.slice(0, remaining).map((row) => ({ id: row.id.slice(0, 200), title: row.title.slice(0, 24), description: row.description?.slice(0, 72) }))
    remaining -= rows.length
    return { title: section.title?.slice(0, 24), rows }
  }).filter((section) => section.rows.length > 0)
  await recordMessage({
    contactId: target.contactId,
    businessId: target.businessId,
    sender: 'bot',
    content: params.bodyText,
    messageType: 'interactive',
    interactivePayload: { type: 'list', sections, buttonLabel: params.buttonLabel.slice(0, 20), headerText: params.headerText?.slice(0, 60), footerText: params.footerText?.slice(0, 60) },
    waMessageId: waId,
    status: response.ok ? 'sent' : 'failed',
    errorMessage: response.ok ? null : response.error,
  })

  if (!response.ok) throw new Error(response.error || 'WhatsApp list send failed')
  return { wa_message_id: waId }
}
