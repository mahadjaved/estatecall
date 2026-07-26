/**
 * AI configuration: load, persist and expose the per-business setup.
 *
 * The provider API key is write-only from the browser's perspective — it is
 * stored server-side and only ever returned as a masked preview. Google keys
 * fall back to GOOGLE_AI_API_KEY so an existing deployment keeps working with
 * no extra setup.
 */

import { createServiceClient } from '@/lib/whatsapp/supabase'
import {
  AI_PROVIDER_META,
  AI_PROVIDERS,
  type AiConfig,
  type AiProvider,
  type PublicAiConfig,
} from './types'

export interface AiConfigRow {
  id: string
  business_id: string
  provider: AiProvider
  model: string
  api_key: string | null
  system_prompt: string | null
  temperature: number | string
  is_active: boolean
  auto_reply_enabled: boolean
  auto_reply_max_per_conversation: number
  use_knowledge_base: boolean
  updated_at: string | null
}

export function isAiProvider(value: unknown): value is AiProvider {
  return typeof value === 'string' && (AI_PROVIDERS as string[]).includes(value)
}

/** Env fallback, currently Google only (matches the existing Gemini setup). */
function envKeyFor(provider: AiProvider): string | null {
  if (provider === 'google') return process.env.GOOGLE_AI_API_KEY || null
  if (provider === 'openai') return process.env.OPENAI_API_KEY || null
  if (provider === 'anthropic') return process.env.ANTHROPIC_API_KEY || null
  return null
}

function toNumber(value: number | string | null | undefined, fallback: number): number {
  const n = typeof value === 'string' ? Number(value) : value
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback
}

/** Ensure the row exists, then return it. */
export async function ensureAiConfigRow(businessId: string): Promise<AiConfigRow | null> {
  const supabase = createServiceClient()
  if (!supabase) return null

  const { data: existing } = await supabase
    .from('ai_configs')
    .select('*')
    .eq('business_id', businessId)
    .maybeSingle()

  if (existing) return existing as AiConfigRow

  const { data: created, error } = await supabase
    .from('ai_configs')
    .insert({
      business_id: businessId,
      provider: 'google',
      model: AI_PROVIDER_META.google.defaultModel,
      is_active: false,
    })
    .select('*')
    .single()

  if (error) {
    // Lost a race — re-read.
    const { data: raced } = await supabase
      .from('ai_configs')
      .select('*')
      .eq('business_id', businessId)
      .maybeSingle()
    if (raced) return raced as AiConfigRow
    console.error('[ai] could not create config row:', error.message)
    return null
  }

  return created as AiConfigRow
}

/** Resolve the usable config (with the effective API key) for generation. */
export async function loadAiConfig(businessId: string): Promise<AiConfig | null> {
  const row = await ensureAiConfigRow(businessId)
  if (!row) return null

  return {
    id: row.id,
    businessId: row.business_id,
    provider: row.provider,
    model: row.model,
    apiKey: row.api_key || envKeyFor(row.provider),
    systemPrompt: row.system_prompt,
    temperature: toNumber(row.temperature, 0.7),
    isActive: row.is_active,
    autoReplyEnabled: row.auto_reply_enabled,
    autoReplyMaxPerConversation: row.auto_reply_max_per_conversation,
    useKnowledgeBase: row.use_knowledge_base,
  }
}

/** Strip the key before handing the config to the browser. */
export function toPublicAiConfig(row: AiConfigRow): PublicAiConfig {
  const stored = row.api_key
  const envKey = envKeyFor(row.provider)
  const effective = stored || envKey

  return {
    id: row.id,
    business_id: row.business_id,
    provider: row.provider,
    model: row.model,
    system_prompt: row.system_prompt,
    temperature: toNumber(row.temperature, 0.7),
    is_active: row.is_active,
    auto_reply_enabled: row.auto_reply_enabled,
    auto_reply_max_per_conversation: row.auto_reply_max_per_conversation,
    use_knowledge_base: row.use_knowledge_base,
    has_api_key: Boolean(effective),
    api_key_preview: effective ? `${effective.slice(0, 4)}…${effective.slice(-4)}` : null,
    using_env_key: !stored && Boolean(envKey),
    updated_at: row.updated_at,
  }
}
