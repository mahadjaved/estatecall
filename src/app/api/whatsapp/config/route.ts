/**
 * GET   /api/whatsapp/config  → effective config for the signed-in business
 * PATCH /api/whatsapp/config  → update credentials / toggles
 *
 * The access token is write-only: it is stored server-side and only ever
 * returned to the browser as a masked preview.
 */

import { NextRequest, NextResponse } from 'next/server'
import { requireAnyPermission, isDenied } from '@/lib/business/require-role'
import {
  DEFAULT_VERIFY_TOKEN,
  ensureConfigRow,
  getConfigByBusinessId,
  getWebhookUrl,
  mergeWithEnv,
  toPublicConfig,
} from '@/lib/whatsapp/config'
import { fetchPhoneNumber, subscribeAppToWaba } from '@/lib/whatsapp/graph'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { encryptWhatsappSecret } from '@/lib/whatsapp/secrets'
import type { WhatsAppConfig } from '@/lib/whatsapp/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = await requireAnyPermission(['whatsapp', 'settings'], 'view')
  if (isDenied(auth)) return auth.response

  const webhookUrl = getWebhookUrl(request.nextUrl.origin)
  const config = (await ensureConfigRow(auth.businessId, webhookUrl)) || (await getConfigByBusinessId(auth.businessId))

  if (!config) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  return NextResponse.json({ config: toPublicConfig(config, webhookUrl) })
}

interface PatchBody {
  phone_number_id?: string | null
  access_token?: string | null
  waba_id?: string | null
  app_secret?: string | null
  verify_token?: string | null
  is_active?: boolean
  auto_reply?: boolean
  ai_agent_id?: string | null
}

export async function PATCH(request: NextRequest) {
  const auth = await requireAnyPermission(['whatsapp', 'settings'], 'full')
  if (isDenied(auth)) return auth.response

  let body: PatchBody
  try {
    body = (await request.json()) as PatchBody
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const webhookUrl = getWebhookUrl(request.nextUrl.origin)
  const current = await ensureConfigRow(auth.businessId, webhookUrl)
  if (!current?.id) return NextResponse.json({ error: 'Could not load WhatsApp configuration' }, { status: 500 })

  const updates: Record<string, unknown> = { webhook_url: webhookUrl }

  if (body.phone_number_id !== undefined) updates.phone_number_id = body.phone_number_id?.trim() || null
  if (body.waba_id !== undefined) updates.waba_id = body.waba_id?.trim() || null
  if (body.verify_token !== undefined) updates.verify_token = body.verify_token?.trim() || DEFAULT_VERIFY_TOKEN
  if (body.app_secret !== undefined) updates.app_secret = encryptWhatsappSecret(body.app_secret?.trim() || null)
  if (body.is_active !== undefined) updates.is_active = Boolean(body.is_active)
  if (body.auto_reply !== undefined) updates.auto_reply = Boolean(body.auto_reply)
  if (body.ai_agent_id !== undefined) {
    const val = typeof body.ai_agent_id === 'string' ? body.ai_agent_id.trim() : body.ai_agent_id
    updates.ai_agent_id = val || null
  }

  // An empty string means "clear the token"; undefined means "leave unchanged".
  if (body.access_token !== undefined) updates.access_token = encryptWhatsappSecret(body.access_token?.trim() || null)

  const { data: updated, error } = await supabase
    .from('whatsapp_config')
    .update(updates)
    .eq('id', current.id)
    .eq('business_id', auth.businessId)
    .select('*')
    .single()

  if (error) {
    console.error('[whatsapp] config update failed:', error.message)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  let config = await mergeWithEnv(updated as Partial<WhatsAppConfig>, auth.businessId)

  // Whenever credentials change, immediately validate them against Meta so the
  // dashboard reflects the true connection state instead of an optimistic one.
  const credentialsTouched = body.phone_number_id !== undefined || body.access_token !== undefined
  if (credentialsTouched && config.phone_number_id && config.access_token) {
    const probe = await fetchPhoneNumber({
      phoneNumberId: config.phone_number_id,
      accessToken: config.access_token,
    })

    const patch: Record<string, unknown> = probe.ok
      ? {
          connection_status: 'connected',
          last_error: null,
          last_verified_at: new Date().toISOString(),
          display_phone_number: probe.data?.display_phone_number || null,
          verified_name: probe.data?.verified_name || null,
        }
      : { connection_status: 'error', last_error: probe.error }

    const { data: refreshed } = await supabase
      .from('whatsapp_config')
      .update(patch)
      .eq('id', current.id)
      .select('*')
      .single()

    if (refreshed) config = await mergeWithEnv(refreshed as Partial<WhatsAppConfig>, auth.businessId)

    // Make sure Meta actually delivers webhooks to this app for the WABA.
    if (probe.ok && config.waba_id && config.access_token) {
      const sub = await subscribeAppToWaba(config.waba_id, config.access_token)
      if (!sub.ok) console.warn('[whatsapp] could not subscribe app to WABA:', sub.error)
    }
  }

  return NextResponse.json({ config: toPublicConfig(config, webhookUrl) })
}
