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
    to: normalizePhone(to),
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
  bodyParameters: string[] = []
): Promise<GraphResult<GraphSendResponse>> {
  const components = bodyParameters.length
    ? [{ type: 'body', parameters: bodyParameters.map((text) => ({ type: 'text', text })) }]
    : undefined

  return graphFetch<GraphSendResponse>(`${GRAPH_API_BASE}/${creds.phoneNumberId}/messages`, {
    method: 'POST',
    accessToken: creds.accessToken,
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: normalizePhone(to),
      type: 'template',
      template: { name: templateName, language: { code: languageCode }, ...(components ? { components } : {}) },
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
