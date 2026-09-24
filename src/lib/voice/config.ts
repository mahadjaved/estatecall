import { createServiceClient } from '@/lib/whatsapp/supabase'
import { loadAiConfig } from '@/lib/ai/config'
import type { VoiceOverrides } from './schema'
export interface VoiceConfig {
  business_id: string; enabled: boolean; display_name: string; greeting: string; language: string
  stt_provider: 'openai' | 'deepgram'; stt_model: string; stt_api_key: string | null
  tts_provider: 'openai' | 'elevenlabs' | 'cartesia'; tts_model: string; tts_api_key: string | null
  voice_id: string; speech_rate: number; interruptible: boolean; silence_timeout: number
  max_duration: number; max_concurrent: number; daily_limit: number; accent_color: string
  override_api_key: string | null; overrides: VoiceOverrides
}
export const DEFAULT_VOICE_CONFIG: Omit<VoiceConfig, 'business_id'> = {
  enabled: false, display_name: 'AI Concierge', greeting: 'Hello! I’m your AI real estate assistant. How can I help you today?', language: 'en',
  stt_provider: 'openai', stt_model: 'whisper-1', stt_api_key: null, tts_provider: 'openai', tts_model: 'gpt-4o-mini-tts', tts_api_key: null,
  voice_id: 'alloy', speech_rate: 1, interruptible: true, silence_timeout: 30, max_duration: 300, max_concurrent: 3, daily_limit: 100,
  accent_color: '#2563eb', override_api_key: null, overrides: {},
}
export function voiceDb() { const db = createServiceClient(); if (!db) throw new Error('Database not configured'); return db }
export async function loadVoiceConfig(businessId: string): Promise<VoiceConfig> {
  const { data, error } = await voiceDb().from('native_voice_configs').select('*').eq('business_id', businessId).maybeSingle()
  if (error) throw new Error('Voice database unavailable. Apply the native voice migration.')
  return data || { ...DEFAULT_VOICE_CONFIG, business_id: businessId }
}
export function publicVoiceConfig(row: VoiceConfig) {
  const { stt_api_key, tts_api_key, override_api_key, ...config } = row
  return { ...config, has_stt_key: !!stt_api_key, has_tts_key: !!tts_api_key, has_override_api_key: !!override_api_key }
}
export async function effectiveVoiceConfig(row: VoiceConfig) {
  const base = await loadAiConfig(row.business_id); if (!base) throw new Error('Configure shared AI first.')
  const o = row.overrides; const provider = o.provider ?? base.provider
  return { ...base, provider, model: o.model ?? base.model, apiKey: row.override_api_key || (provider === base.provider ? base.apiKey : null),
    systemPrompt: o.system_prompt ?? base.systemPrompt, temperature: o.temperature ?? base.temperature, useKnowledgeBase: o.use_knowledge_base ?? base.useKnowledgeBase }
}
export async function speechCredentials(row: VoiceConfig) {
  const shared = await loadAiConfig(row.business_id)
  const openai = process.env.OPENAI_API_KEY || (shared?.provider === 'openai' ? shared.apiKey : null)
  return { stt: row.stt_api_key || (row.stt_provider === 'openai' ? openai : process.env.DEEPGRAM_API_KEY) || null,
    tts: row.tts_api_key || ({ openai, elevenlabs: process.env.ELEVENLABS_API_KEY, cartesia: process.env.CARTESIA_API_KEY }[row.tts_provider]) || null }
}
