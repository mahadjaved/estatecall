/**
 * WhatsApp configuration resolution.
 *
 * Credentials can come from two places, in priority order:
 *  1. the `whatsapp_config` row for the business (set from the dashboard), and
 *  2. environment variables (WHATSAPP_PHONE_NUMBER_ID / WHATSAPP_ACCESS_TOKEN / …)
 *     which act as a fallback so a single-tenant deployment works with zero UI setup.
 *
 * All access-token reads happen server-side only — the dashboard never receives it.
 */

import { createServiceClient } from './supabase'
import type { PublicWhatsAppConfig, WhatsAppConfig } from './types'

export const DEFAULT_VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN || 'estatecall_verify'

export function envCredentials() {
  return {
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || null,
    accessToken: process.env.WHATSAPP_ACCESS_TOKEN || null,
    wabaId: process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || null,
    appSecret: process.env.WHATSAPP_APP_SECRET || null,
    verifyToken: process.env.WHATSAPP_VERIFY_TOKEN || null,
  }
}

import { getSiteUrl, PRODUCTION_URL } from '@/lib/site-url'

/** Public base URL of this deployment, used to render the webhook callback URL. */
export function getAppBaseUrl(requestOrigin?: string | null): string {
  const explicit = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL
  if (explicit) return explicit.replace(/\/+$/, '')
  if (requestOrigin) {
    // Avoid returning localhost when running on production — use prod domain instead.
    if (requestOrigin.includes('localhost') || requestOrigin.includes('127.0.0.1')) {
      return getSiteUrl()
    }
    return requestOrigin.replace(/\/+$/, '')
  }
  if (process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL)
    return `https://${process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL}`
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL)
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`
  return PRODUCTION_URL
}

export function getWebhookUrl(requestOrigin?: string | null): string {
  return `${getAppBaseUrl(requestOrigin)}/api/whatsapp/webhook`
}

/** Merge a DB row with env fallbacks into the effective config. */
export function mergeWithEnv(row: Partial<WhatsAppConfig> | null, businessId: string): WhatsAppConfig {
  const env = envCredentials()
  return {
    id: row?.id || '',
    business_id: row?.business_id || businessId,
    phone_number_id: row?.phone_number_id || env.phoneNumberId,
    waba_id: row?.waba_id || env.wabaId,
    access_token: row?.access_token || env.accessToken,
    app_secret: row?.app_secret || env.appSecret,
    verify_token: row?.verify_token || env.verifyToken || DEFAULT_VERIFY_TOKEN,
    display_phone_number: row?.display_phone_number || null,
    verified_name: row?.verified_name || null,
    webhook_url: row?.webhook_url || null,
    is_active: row?.is_active ?? Boolean(env.phoneNumberId && env.accessToken),
    auto_reply: row?.auto_reply ?? true,
    ai_agent_id: row?.ai_agent_id ?? null,
    connection_status: row?.connection_status || 'disconnected',
    last_error: row?.last_error ?? null,
    last_verified_at: row?.last_verified_at ?? null,
  }
}

export function hasCredentials(config: WhatsAppConfig | null): config is WhatsAppConfig & {
  phone_number_id: string
  access_token: string
} {
  return Boolean(config?.phone_number_id && config?.access_token)
}

/** Look up the config that owns an inbound phone number id (multi-tenant routing). */
export async function getConfigByPhoneNumberId(phoneNumberId: string): Promise<WhatsAppConfig | null> {
  const supabase = createServiceClient()
  if (!supabase) return null

  const { data } = await supabase
    .from('whatsapp_config')
    .select('*')
    .eq('phone_number_id', phoneNumberId)
    .limit(1)
    .maybeSingle()

  if (data) return mergeWithEnv(data as Partial<WhatsAppConfig>, (data as WhatsAppConfig).business_id)

  // Env-only (single tenant) deployments: fall back to the first business.
  const env = envCredentials()
  if (env.phoneNumberId && env.phoneNumberId === phoneNumberId && env.accessToken) {
    const { data: business } = await supabase.from('businesses').select('id').limit(1).maybeSingle()
    if (business) return mergeWithEnv(null, (business as { id: string }).id)
  }

  return null
}

export async function getConfigByBusinessId(businessId: string): Promise<WhatsAppConfig | null> {
  const supabase = createServiceClient()
  if (!supabase) return null

  const { data } = await supabase
    .from('whatsapp_config')
    .select('*')
    .eq('business_id', businessId)
    .limit(1)
    .maybeSingle()

  return mergeWithEnv((data as Partial<WhatsAppConfig>) || null, businessId)
}

/** Create the config row for a business if it does not exist yet. */
export async function ensureConfigRow(businessId: string, webhookUrl: string): Promise<WhatsAppConfig | null> {
  const supabase = createServiceClient()
  if (!supabase) return null

  const { data: existing } = await supabase
    .from('whatsapp_config')
    .select('*')
    .eq('business_id', businessId)
    .limit(1)
    .maybeSingle()

  if (existing) {
    const row = existing as WhatsAppConfig
    if (row.webhook_url !== webhookUrl) {
      const { data: updated } = await supabase
        .from('whatsapp_config')
        .update({ webhook_url: webhookUrl })
        .eq('id', row.id)
        .select('*')
        .single()
      return mergeWithEnv((updated as Partial<WhatsAppConfig>) || row, businessId)
    }
    return mergeWithEnv(row, businessId)
  }

  const { data: created, error } = await supabase
    .from('whatsapp_config')
    .insert({
      business_id: businessId,
      verify_token: DEFAULT_VERIFY_TOKEN,
      webhook_url: webhookUrl,
      is_active: false,
      auto_reply: true,
      connection_status: 'disconnected',
    })
    .select('*')
    .single()

  if (error) {
    console.error('[whatsapp] failed to create config row:', error.message)
    return mergeWithEnv(null, businessId)
  }

  return mergeWithEnv(created as Partial<WhatsAppConfig>, businessId)
}

/** Strip secrets before sending the config to the browser. */
export function toPublicConfig(config: WhatsAppConfig, webhookUrl: string): PublicWhatsAppConfig {
  const env = envCredentials()
  const fromEnvOnly = !config.id && Boolean(env.phoneNumberId)
  const token = config.access_token

  return {
    id: config.id || null,
    business_id: config.business_id,
    phone_number_id: config.phone_number_id,
    waba_id: config.waba_id,
    display_phone_number: config.display_phone_number,
    verified_name: config.verified_name,
    verify_token: config.verify_token,
    webhook_url: config.webhook_url || webhookUrl,
    is_active: config.is_active,
    auto_reply: config.auto_reply,
    ai_agent_id: config.ai_agent_id ?? null,
    connection_status: config.connection_status,
    last_error: config.last_error,
    last_verified_at: config.last_verified_at,
    has_access_token: Boolean(token),
    access_token_preview: token ? `${token.slice(0, 6)}…${token.slice(-4)}` : null,
    has_app_secret: Boolean(config.app_secret),
    source: config.id ? 'database' : fromEnvOnly ? 'environment' : 'none',
  }
}

/** Record the outcome of a Graph API interaction so the UI can show live status. */
export async function recordConnectionState(
  configId: string | null,
  patch: Partial<Pick<WhatsAppConfig, 'connection_status' | 'last_error' | 'last_verified_at' | 'display_phone_number' | 'verified_name'>>
): Promise<void> {
  if (!configId) return
  const supabase = createServiceClient()
  if (!supabase) return
  const { error } = await supabase.from('whatsapp_config').update(patch).eq('id', configId)
  if (error) console.error('[whatsapp] failed to record connection state:', error.message)
}
