import { NextResponse } from 'next/server'
import { loadAiConfig } from '@/lib/ai/config'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { loadVoiceConfig, newBridgeKey, publicVoiceConfig, voiceDb } from '@/lib/voice/config'
import { trustedDograhOrigin, trustedWidgetUrl, voicePatchSchema } from '@/lib/voice/schema'
import { readVoiceJson, voiceError } from '@/lib/voice/http'
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const auth = await requirePermission('ai_agent', 'view'); if (isDenied(auth)) return auth.response
  try {
    const row = await loadVoiceConfig(auth.businessId)
    return NextResponse.json({ config: row ? publicVoiceConfig(row) : null, business_id: auth.businessId })
  } catch (e) { return voiceError(e) }
}
export async function PATCH(request: Request) {
  const auth = await requirePermission('ai_agent', 'full'); if (isDenied(auth)) return auth.response
  try {
    const body = voicePatchSchema.parse(await readVoiceJson(request))
    const existing = await loadVoiceConfig(auth.businessId)
    const { rotate_bridge_key, ...patch } = body
    if (patch.dograh_origin) {
      try { patch.dograh_origin = trustedDograhOrigin(patch.dograh_origin) }
      catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 400 }) }
    }
    if (patch.widget_script_url) {
      try { patch.widget_script_url = trustedWidgetUrl(patch.widget_script_url) }
      catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 400 }) }
    }
    const shared = await loadAiConfig(auth.businessId)
    if (patch.overrides?.provider && patch.overrides.provider !== shared?.provider && !patch.overrides.model) return NextResponse.json({ error: 'Specify a matching voice model when overriding the provider.' }, { status: 400 })
    if (patch.overrides?.agent_id) {
      const { data, error } = await voiceDb().from('agents').select('id').eq('id', patch.overrides.agent_id).eq('business_id', auth.businessId).eq('is_active', true).maybeSingle()
      if (error || !data) return NextResponse.json({ error: 'Choose an active agent in this business.' }, { status: 400 })
    }
    if (patch.overrides && (!Object.keys(patch.overrides).length || patch.overrides.provider !== existing?.overrides.provider) && patch.override_api_key === undefined) patch.override_api_key = null
    const bridgeKey = !existing || rotate_bridge_key ? newBridgeKey() : existing.bridge_key
    const merged = { ...existing, ...patch, business_id: auth.businessId, bridge_key: bridgeKey, updated_at: new Date().toISOString() }
    if (merged.enabled && (!merged.api_key || !merged.trigger_id)) return NextResponse.json({ error: 'Save a Dograh API key and API trigger ID before enabling calls.' }, { status: 400 })
    if (merged.widget_enabled && !merged.api_key) return NextResponse.json({ error: 'Save a Dograh API key before enabling browser voice so completed calls can be verified.' }, { status: 400 })
    if (merged.widget_enabled && !merged.widget_script_url) return NextResponse.json({ error: 'Save a headless voice widget script URL first.' }, { status: 400 })
    const { data, error } = await voiceDb().from('voice_configs').upsert(merged).select('*').single()
    if (error) throw error
    // New/rotated bridge credentials are revealed once, only to an authorized editor.
    return NextResponse.json({ config: publicVoiceConfig(data), ...(!existing || rotate_bridge_key ? { bridge_key: bridgeKey } : {}) })
  } catch (e) { return voiceError(e) }
}
