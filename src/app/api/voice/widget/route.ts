import { NextResponse } from 'next/server'
import { effectiveVoiceConfig, loadVoiceConfig, speechCredentials, voiceDb } from '@/lib/voice/config'
import { runtimeReady } from '@/lib/voice/runtime'
export const dynamic = 'force-dynamic'
export async function GET(request: Request) {
  const headers = { 'Cache-Control': 'no-store' }
  try {
    const slug = new URL(request.url).searchParams.get('slug'); if (!slug || slug.length > 200) return NextResponse.json({ enabled: false }, { headers })
    const { data: business } = await voiceDb().from('businesses').select('id').eq('slug', slug).maybeSingle()
    if (!business) return NextResponse.json({ enabled: false }, { headers })
    const config = await loadVoiceConfig(business.id); const ai = await effectiveVoiceConfig(config); const keys = await speechCredentials(config)
    return NextResponse.json({ enabled: config.enabled, available: runtimeReady() && ai.isActive && !!ai.apiKey && !!keys.stt && !!keys.tts, display_name: config.display_name, accent_color: config.accent_color, max_duration: config.max_duration }, { headers })
  } catch { return NextResponse.json({ enabled: false }, { headers }) }
}
