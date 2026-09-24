import { NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { loadAiConfig } from '@/lib/ai/config'
import { loadVoiceConfig, publicVoiceConfig, speechCredentials, effectiveVoiceConfig, voiceDb } from '@/lib/voice/config'
import { runtimeReady } from '@/lib/voice/runtime'
import { voicePatchSchema } from '@/lib/voice/schema'
import { readVoiceJson, voiceError } from '@/lib/voice/http'
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export async function GET() {
  const auth = await requirePermission('ai_agent', 'view'); if (isDenied(auth)) return auth.response
  try { const config = await loadVoiceConfig(auth.businessId); const keys = await speechCredentials(config)
    return NextResponse.json({ config: publicVoiceConfig(config), runtime_ready: runtimeReady(), speech_ready: !!(keys.stt && keys.tts) })
  } catch (e) { return voiceError(e) }
}
export async function PATCH(request: Request) {
  const auth = await requirePermission('ai_agent', 'full'); if (isDenied(auth)) return auth.response
  try {
    const patch = voicePatchSchema.parse(await readVoiceJson(request)); const current = await loadVoiceConfig(auth.businessId)
    const shared = await loadAiConfig(auth.businessId)
    if (patch.overrides?.provider && patch.overrides.provider !== shared?.provider && !patch.overrides.model) return NextResponse.json({ error: 'Choose a model for the overridden provider.' }, { status: 400 })
    if (patch.stt_provider && patch.stt_provider !== current.stt_provider && patch.stt_api_key === undefined) patch.stt_api_key = null
    if (patch.tts_provider && patch.tts_provider !== current.tts_provider && patch.tts_api_key === undefined) patch.tts_api_key = null
    if (patch.overrides && (!Object.keys(patch.overrides).length || patch.overrides.provider !== current.overrides.provider) && patch.override_api_key === undefined) patch.override_api_key = null
    if (patch.overrides?.agent_id) {
      const { data } = await voiceDb().from('agents').select('id').eq('id', patch.overrides.agent_id).eq('business_id', auth.businessId).eq('is_active', true).maybeSingle()
      if (!data) return NextResponse.json({ error: 'Choose an active agent in this business.' }, { status: 400 })
    }
    const merged = { ...current, ...patch, updated_at: new Date().toISOString() }; const keys = await speechCredentials(merged); const ai = await effectiveVoiceConfig(merged)
    if (merged.enabled && merged.voice_id === 'default') return NextResponse.json({ error: 'Select a voice before enabling website calls.' }, { status: 400 })
    if (merged.enabled && (!runtimeReady() || !keys.stt || !keys.tts || !ai.isActive || !ai.apiKey)) return NextResponse.json({ error: 'Configure the voice runtime, speech credentials and shared AI before enabling website calls.' }, { status: 409 })
    const { data, error } = await voiceDb().from('native_voice_configs').upsert(merged).select('*').single(); if (error) throw error
    return NextResponse.json({ config: publicVoiceConfig(data) })
  } catch (e) { return voiceError(e) }
}
