/**
 * Thin, typed wrapper around the Meta WhatsApp Cloud API (Graph API).
 *
 * Every call returns a discriminated result instead of throwing, so callers
 * (webhook handler, dashboard routes) can always persist an accurate state.
 */

import crypto from 'crypto'
import {
  GRAPH_API_BASE,
  GRAPH_API_VERSION,
  type GraphError,
  type GraphPhoneNumber,
  type GraphSendResponse,
} from './types'

export interface GraphResult<T> {
  ok: boolean
  status: number
  data: T | null
  error: string | null
  errorCode: number | null
}

export interface WhatsAppCredentials {
  phoneNumberId: string
  accessToken: string
}

function describeError(status: number, body: unknown): { message: string; code: number | null } {
  const err = (body as { error?: GraphError } | null)?.error
  if (err) {
    const details = err.error_data?.details ? ` (${err.error_data.details})` : ''
    return { message: `${err.message}${details}`, code: err.code ?? null }
  }
  if (typeof body === 'string' && body.trim()) return { message: body.slice(0, 300), code: null }
  return { message: `Graph API request failed with status ${status}`, code: null }
}

async function graphFetch<T>(
  url: string,
  init: RequestInit & { accessToken: string; timeoutMs?: number }
): Promise<GraphResult<T>> {
  const { accessToken, timeoutMs = 15000, headers, ...rest } = init
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const res = await fetch(url, {
      ...rest,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(rest.body ? { 'Content-Type': 'application/json' } : {}),
        ...(headers || {}),
      },
      signal: controller.signal,
      cache: 'no-store',
    })

    const raw = await res.text()
    let body: unknown = null
    try {
      body = raw ? JSON.parse(raw) : null
    } catch {
      body = raw
    }

    if (!res.ok) {
      const { message, code } = describeError(res.status, body)
      return { ok: false, status: res.status, data: null, error: message, errorCode: code }
    }

    return { ok: true, status: res.status, data: body as T, error: null, errorCode: null }
  } catch (err) {
    const aborted = err instanceof Error && err.name === 'AbortError'
    return {
      ok: false,
      status: 0,
      data: null,
      error: aborted ? 'Meta Graph API request timed out' : err instanceof Error ? err.message : 'Network error',
      errorCode: null,
    }
  } finally {
    clearTimeout(timer)
  }
}

/** WhatsApp expects MSISDN digits only (no `+`, spaces or dashes). */
function recipientFields(to: string) {
  return /^[A-Z]{2}\.[A-Z0-9.]+$/i.test(to)
    ? { recipient: to }
    : { to: normalizePhone(to) }
}

export function normalizePhone(input: string): string {
  return (input || '').replace(/[^\d]/g, '')
}

/** Human-friendly `+1 555…` rendering used by the dashboard. */
export function formatPhone(input: string): string {
  const digits = normalizePhone(input)
  return digits ? `+${digits}` : input
}

/** WhatsApp text messages cap at 4096 characters — split on paragraph/word boundaries. */
export function splitForWhatsApp(text: string, limit = 4000): string[] {
  const clean = (text || '').trim()
  if (clean.length <= limit) return clean ? [clean] : []

  const chunks: string[] = []
  let remaining = clean
  while (remaining.length > limit) {
    let cut = remaining.lastIndexOf('\n\n', limit)
    if (cut < limit * 0.5) cut = remaining.lastIndexOf('\n', limit)
    if (cut < limit * 0.5) cut = remaining.lastIndexOf(' ', limit)
    if (cut < limit * 0.5) cut = limit
    chunks.push(remaining.slice(0, cut).trim())
    remaining = remaining.slice(cut).trim()
  }
  if (remaining) chunks.push(remaining)
  return chunks
}

/** Send a plain text message. Returns the `wamid` on success. */
export async function sendTextMessage(
  creds: WhatsAppCredentials,
  to: string,
  body: string,
  options: { previewUrl?: boolean; replyToMessageId?: string } = {}
): Promise<GraphResult<GraphSendResponse>> {
  const payload: Record<string, unknown> = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    ...recipientFields(to),
    type: 'text',
    text: { preview_url: options.previewUrl ?? true, body },
  }
  if (options.replyToMessageId) payload.context = { message_id: options.replyToMessageId }

  return graphFetch<GraphSendResponse>(`${GRAPH_API_BASE}/${creds.phoneNumberId}/messages`, {
    method: 'POST',
    accessToken: creds.accessToken,
    body: JSON.stringify(payload),
  })
}

/** Send an approved template (the only way to open a conversation after the 24h window). */
export async function sendTemplateMessage(
  creds: WhatsAppCredentials,
  to: string,
  templateName: string,
  languageCode = 'en_US',
  bodyParameters: string[] = [],
  approvedComponents?: TemplateSendComponent[]
): Promise<GraphResult<GraphSendResponse>> {
  const components = approvedComponents ?? (bodyParameters.length
    ? [{ type: 'body', parameters: bodyParameters.map((text) => ({ type: 'text', text })) }]
    : undefined)

  return graphFetch<GraphSendResponse>(`${GRAPH_API_BASE}/${creds.phoneNumberId}/messages`, {
    method: 'POST',
    accessToken: creds.accessToken,
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...recipientFields(to),
      type: 'template',
      template: { name: templateName, language: { code: languageCode }, ...(components ? { components } : {}) },
    }),
  })
}

export interface ApprovedTemplate {
  category?: string
  id: string
  name: string
  language: string
  status: string
  components: {
    type: string
    format?: string
    text?: string
    buttons?: { type: string; text?: string; url?: string }[]
  }[]
}

export async function sendReaction(creds: WhatsAppCredentials, to: string, messageId: string, emoji: string) {
  return graphFetch<GraphSendResponse>(`${GRAPH_API_BASE}/${creds.phoneNumberId}/messages`, {
    method: 'POST',
    accessToken: creds.accessToken,
    body: JSON.stringify({
      messaging_product: 'whatsapp', recipient_type: 'individual', ...recipientFields(to),
      type: 'reaction', reaction: { message_id: messageId, emoji },
    }),
  })
}

export interface TemplateSendComponent {
  type: 'header' | 'body' | 'button'
  sub_type?: 'url'
  index?: string
  parameters: Array<Record<string, unknown> & { type: string }>
}

export async function fetchApprovedTemplates(wabaId: string, accessToken: string, after?: string, name?: string) {
  const query = new URLSearchParams({
    fields: 'id,name,language,status,components,category',
    status: 'APPROVED',
    limit: '100',
  })
  if (after) query.set('after', after)
  if (name) query.set('name', name)
  return graphFetch<{ data: ApprovedTemplate[]; paging?: { next?: string; cursors?: { after?: string } } }>(
    `${GRAPH_API_BASE}/${encodeURIComponent(wabaId)}/message_templates?${query}`,
    { accessToken },
  )
}

/** Media kinds the composer can send. Meta keys the payload by this value. */
export type OutboundMediaType = 'image' | 'video' | 'document' | 'audio'

/**
 * Send an image / video / document / audio message by public URL.
 *
 * Meta fetches `mediaUrl` itself at send time, so the URL must be publicly
 * reachable — we upload attachments to a public Storage bucket first.
 * Captions are only honoured for image, video, and document.
 */
export async function sendMediaMessage(
  creds: WhatsAppCredentials,
  to: string,
  media: {
    type: OutboundMediaType
    url: string
    caption?: string
    filename?: string
    voice?: boolean
  },
  options: { replyToMessageId?: string } = {}
): Promise<GraphResult<GraphSendResponse>> {
  const node: Record<string, unknown> = { link: media.url }

  // Meta rejects `caption` on audio, and only shows `filename` on documents.
  if (media.caption && media.type !== 'audio') node.caption = media.caption.slice(0, 1024)
  if (media.type === 'document' && media.filename) node.filename = media.filename
  if (media.type === 'audio' && media.voice) node.voice = true

  const payload: Record<string, unknown> = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    ...recipientFields(to),
    type: media.type,
    [media.type]: node,
  }
  if (options.replyToMessageId) payload.context = { message_id: options.replyToMessageId }

  return graphFetch<GraphSendResponse>(`${GRAPH_API_BASE}/${creds.phoneNumberId}/messages`, {
    method: 'POST',
    accessToken: creds.accessToken,
    body: JSON.stringify(payload),
  })
}

/**
 * Send an interactive reply-buttons message (max 3 buttons, 20 chars each).
 *
 * The `id` on each button comes back on the webhook as
 * `interactive.button_reply.id`, which identifies which button the customer
 * picked.
 */
export async function sendInteractiveButtons(
  creds: WhatsAppCredentials,
  to: string,
  params: {
    bodyText: string
    buttons: { id: string; title: string }[]
    headerText?: string
    footerText?: string
  }
): Promise<GraphResult<GraphSendResponse>> {
  const interactive: Record<string, unknown> = {
    type: 'button',
    body: { text: params.bodyText.slice(0, 1024) },
    action: {
      buttons: params.buttons.slice(0, 3).map((button) => ({
        type: 'reply',
        reply: { id: button.id.slice(0, 256), title: button.title.slice(0, 20) },
      })),
    },
  }
  if (params.headerText) interactive.header = { type: 'text', text: params.headerText.slice(0, 60) }
  if (params.footerText) interactive.footer = { text: params.footerText.slice(0, 60) }

  return graphFetch<GraphSendResponse>(`${GRAPH_API_BASE}/${creds.phoneNumberId}/messages`, {
    method: 'POST',
    accessToken: creds.accessToken,
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...recipientFields(to),
      type: 'interactive',
      interactive,
    }),
  })
}

/** Send an interactive list message (max 10 rows across all sections). */
export async function sendInteractiveList(
  creds: WhatsAppCredentials,
  to: string,
  params: {
    bodyText: string
    buttonLabel: string
    sections: { title?: string; rows: { id: string; title: string; description?: string }[] }[]
    headerText?: string
    footerText?: string
  }
): Promise<GraphResult<GraphSendResponse>> {
  // Meta counts rows globally, not per section, so trim across the whole set.
  let budget = 10
  const sections = params.sections
    .map((section) => {
      const rows = section.rows.slice(0, Math.max(0, budget)).map((row) => ({
        id: row.id.slice(0, 200),
        title: row.title.slice(0, 24),
        ...(row.description ? { description: row.description.slice(0, 72) } : {}),
      }))
      budget -= rows.length
      return { ...(section.title ? { title: section.title.slice(0, 24) } : {}), rows }
    })
    .filter((section) => section.rows.length > 0)

  const interactive: Record<string, unknown> = {
    type: 'list',
    body: { text: params.bodyText.slice(0, 1024) },
    action: { button: params.buttonLabel.slice(0, 20), sections },
  }
  if (params.headerText) interactive.header = { type: 'text', text: params.headerText.slice(0, 60) }
  if (params.footerText) interactive.footer = { text: params.footerText.slice(0, 60) }

  return graphFetch<GraphSendResponse>(`${GRAPH_API_BASE}/${creds.phoneNumberId}/messages`, {
    method: 'POST',
    accessToken: creds.accessToken,
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...recipientFields(to),
      type: 'interactive',
      interactive,
    }),
  })
}

/** Blue ticks on the customer's side + (optionally) the typing indicator. */
export async function markMessageAsRead(
  creds: WhatsAppCredentials,
  waMessageId: string,
  withTypingIndicator = true
): Promise<GraphResult<{ success?: boolean }>> {
  return graphFetch<{ success?: boolean }>(`${GRAPH_API_BASE}/${creds.phoneNumberId}/messages`, {
    method: 'POST',
    accessToken: creds.accessToken,
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      status: 'read',
      message_id: waMessageId,
      ...(withTypingIndicator ? { typing_indicator: { type: 'text' } } : {}),
    }),
  })
}

/** Resolve a media id to a short-lived CDN URL. */
export async function getMediaUrl(
  creds: WhatsAppCredentials,
  mediaId: string
): Promise<GraphResult<{ url?: string; mime_type?: string; file_size?: number }>> {
  return graphFetch(`${GRAPH_API_BASE}/${mediaId}?phone_number_id=${creds.phoneNumberId}`, {
    method: 'GET',
    accessToken: creds.accessToken,
  })
}

/** Verify credentials by reading the phone number node — used by "Test connection". */
export async function fetchPhoneNumber(creds: WhatsAppCredentials): Promise<GraphResult<GraphPhoneNumber>> {
  return graphFetch<GraphPhoneNumber>(
    `${GRAPH_API_BASE}/${creds.phoneNumberId}?fields=id,display_phone_number,verified_name,quality_rating,code_verification_status,platform_type`,
    { method: 'GET', accessToken: creds.accessToken }
  )
}

export async function inspectWaba(wabaId: string, accessToken: string) {
  const endpoint = `${GRAPH_API_BASE}/${encodeURIComponent(wabaId)}`
  const subscriptions = graphFetch<{ data: unknown[] }>(`${endpoint}/subscribed_apps`, { accessToken })
  const numbers = graphFetch<{ data: { id: string }[]; paging?: { next?: string } }>(
    `${endpoint}/phone_numbers?fields=id&limit=100`, { accessToken },
  )
  const [registered, apps] = await Promise.all([numbers, subscriptions])
  return { registered, apps }
}

/** Subscribe the app to the WABA so Meta actually delivers webhooks. */
export async function subscribeAppToWaba(
  wabaId: string,
  accessToken: string
): Promise<GraphResult<{ success?: boolean }>> {
  return graphFetch(`${GRAPH_API_BASE}/${wabaId}/subscribed_apps`, {
    method: 'POST',
    accessToken,
  })
}

/**
 * Validate Meta's `X-Hub-Signature-256` header against the raw request body.
 * Uses a timing-safe comparison. Returns true when no app secret is configured
 * (signature checking is opt-in, mirroring Meta's own developer defaults).
 */
export function verifyWebhookSignature(rawBody: string, signatureHeader: string | null, appSecret?: string | null): boolean {
  if (!appSecret) return true
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false

  const expected = crypto.createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex')
  const received = signatureHeader.slice('sha256='.length)

  const expectedBuf = Buffer.from(expected, 'hex')
  const receivedBuf = Buffer.from(received, 'hex')
  if (expectedBuf.length !== receivedBuf.length || expectedBuf.length === 0) return false
  return crypto.timingSafeEqual(expectedBuf, receivedBuf)
}

export { GRAPH_API_VERSION }
