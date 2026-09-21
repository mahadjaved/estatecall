import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { loadAiConfig } from '@/lib/ai/config'
import type { VoiceOverrides } from './schema'

export interface VoiceConfig {
  business_id: string
  enabled: boolean
  widget_enabled: boolean
  dograh_origin: string
  trigger_id: string | null
  widget_script_url: string | null
  api_key: string | null
  override_api_key: string | null
  bridge_key: string
  overrides: VoiceOverrides
}
export function voiceDb() {
  const db = createServiceClient()
  if (!db) throw new Error('Database not configured')
  return db
}
export function newBridgeKey() { return randomBytes(32).toString('hex') }
export async function loadVoiceConfig(businessId: string): Promise<VoiceConfig | null> {
  const { data, error } = await voiceDb().from('voice_configs').select('*').eq('business_id', businessId).maybeSingle()
  if (error) throw new Error('Voice database is unavailable. Apply the voice migration first.')
  return data as VoiceConfig | null
}
export function publicVoiceConfig(row: VoiceConfig) {
  const { api_key, override_api_key, bridge_key, ...config } = row
  return { ...config, has_api_key: !!api_key, has_override_api_key: !!override_api_key, has_bridge_key: !!bridge_key }
}
export async function effectiveVoiceConfig(row: VoiceConfig) {
  const base = await loadAiConfig(row.business_id)
  if (!base) throw new Error('Configure the shared AI settings first.')
  const o = row.overrides
  const provider = o.provider ?? base.provider
  return {
    ...base, provider,
    model: o.model ?? base.model,
    apiKey: row.override_api_key || (provider === base.provider ? base.apiKey : null),
    systemPrompt: o.system_prompt ?? base.systemPrompt,
    temperature: o.temperature ?? base.temperature,
    useKnowledgeBase: o.use_knowledge_base ?? base.useKnowledgeBase,
  }
}
export async function authorizeBridge(request: Request, businessId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(businessId)) return null
  const config = await loadVoiceConfig(businessId)
  const token = request.headers.get('authorization')?.replace(/^Bearer /, '') || ''
  if (!config || !/^[0-9a-f]{64}$/.test(token) || token.length !== config.bridge_key.length) return null
  if (!timingSafeEqual(Buffer.from(token), Buffer.from(config.bridge_key))) return null
  return config
}
