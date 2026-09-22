import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { effectiveVoiceConfig, loadVoiceConfig, voiceDb } from '@/lib/voice/config'
import { trustedWidgetUrl } from '@/lib/voice/schema'
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export async function GET(request: Request) {
  try {
    const url = new URL(request.url)
    const slug = url.searchParams.get('slug')
    if (!slug || slug.length > 200) return NextResponse.json({ enabled: false })
    const db = voiceDb()
    const { data: business } = await db.from('businesses').select('id').eq('slug', slug).maybeSingle()
    if (!business) return NextResponse.json({ enabled: false })
    // Session bearer capability is never put in URLs or localStorage.
    const token = request.headers.get('authorization')?.replace(/^Bearer /, '')
    if (token && /^[0-9a-f-]{36}$/i.test(token)) {
      const { data } = await db.from('voice_calls').select('summary, status').eq('business_id', business.id).eq('session_token_hash', createHash('sha256').update(token).digest('hex')).maybeSingle()
      return NextResponse.json({ call: data || null }, { headers: { 'Cache-Control': 'no-store' } })
    }
    const voice = await loadVoiceConfig(business.id)
    if (!voice?.widget_enabled || !voice.widget_script_url) return NextResponse.json({ enabled: false })
    const ai = await effectiveVoiceConfig(voice)
    if (!ai.isActive || !ai.apiKey) return NextResponse.json({ enabled: false })
    return NextResponse.json({ enabled: true, script_url: trustedWidgetUrl(voice.widget_script_url) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch { return NextResponse.json({ enabled: false }) }
}
