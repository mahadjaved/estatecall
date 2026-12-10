/**
 * Meta WhatsApp Cloud API webhook.
 *
 * GET  → hub challenge verification (called once when you save the callback URL)
 * POST → message + status notifications
 *
 * Configure in Meta Developer Console → WhatsApp → Configuration:
 *   Callback URL : https://<your-domain>/api/whatsapp/webhook
 *   Verify token : the value shown in Dashboard → WhatsApp → Settings
 *   Webhook fields: subscribe to `messages`
 */

import { NextRequest, NextResponse } from 'next/server'
import { envCredentials, getConfigByPhoneNumberId } from '@/lib/whatsapp/config'
import { verifyWebhookSignature } from '@/lib/whatsapp/graph'
import { processWebhookPayload } from '@/lib/whatsapp/inbound'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import type { WebhookPayload } from '@/lib/whatsapp/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** A verify token is valid if it matches the env default or any business's token. */
async function isKnownVerifyToken(token: string): Promise<boolean> {
  if (!token) return false
  if (token === envCredentials().verifyToken) return true

  const supabase = createServiceClient()
  if (!supabase) return false

  const { data } = await supabase
    .from('whatsapp_config')
    .select('id')
    .eq('verify_token', token)
    .limit(1)
    .maybeSingle()

  return Boolean(data)
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const mode = params.get('hub.mode')
  const token = params.get('hub.verify_token') || ''
  const challenge = params.get('hub.challenge') || ''

  if (mode !== 'subscribe' || !challenge) {
    return new NextResponse('Bad Request', { status: 400 })
  }

  if (!(await isKnownVerifyToken(token))) {
    console.warn('[whatsapp] webhook verification rejected: unknown verify token')
    return new NextResponse('Forbidden', { status: 403 })
  }

  console.log('[whatsapp] webhook verified')
  return new NextResponse(challenge, {
    status: 200,
    headers: { 'Content-Type': 'text/plain' },
  })
}

export async function POST(request: NextRequest) {
  // Read the raw body first: signature validation must run over the exact bytes.
  const rawBody = await request.text()

  const appSecret = process.env.WHATSAPP_APP_SECRET || null
  const signature = request.headers.get('x-hub-signature-256')
  let payload: WebhookPayload
  try {
    payload = JSON.parse(rawBody) as WebhookPayload
  } catch {
    // Always 200 on malformed input so Meta does not disable the subscription.
    return NextResponse.json({ received: true }, { status: 200 })
  }

  if (payload?.object !== 'whatsapp_business_account') {
    return NextResponse.json({ received: true }, { status: 200 })
  }

  try {
    // Awaited on purpose: serverless functions are frozen once a response is
    // returned, so background work would otherwise be killed mid-flight.
    const phoneIds = new Set<string>()
    for (const entry of payload.entry || []) {
      for (const change of entry.changes || []) {
        const phoneId = change.value?.metadata?.phone_number_id
        if (change.field === 'messages' && phoneId) phoneIds.add(phoneId)
      }
    }
    const configs = new Map(await Promise.all([...phoneIds].map(async (phoneId) =>
      [phoneId, await getConfigByPhoneNumberId(phoneId)] as const
    )))
    const secrets = new Set([...configs.values()].map((config) => config?.app_secret || appSecret))
    if (configs.size === 0 && appSecret) secrets.add(appSecret)
    for (const secret of secrets) {
      if (secret && !verifyWebhookSignature(rawBody, signature, secret)) {
        return new NextResponse('Invalid signature', { status: 401 })
      }
    }
    const summary = await processWebhookPayload(payload, (phoneId) => Promise.resolve(configs.get(phoneId) ?? null))
    if (summary.errors.length) console.warn('[whatsapp] webhook completed with errors:', summary.errors)
    return NextResponse.json({ ...summary, received: true }, { status: 200 })
  } catch (err) {
    console.error('[whatsapp] webhook failure:', err)
    return NextResponse.json({ received: true }, { status: 200 })
  }
}
