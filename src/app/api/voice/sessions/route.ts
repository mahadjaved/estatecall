import { resolveDeploymentBusiness } from '@/lib/business/deployment-context'
import { createHmac } from 'node:crypto'
import { NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { effectiveVoiceConfig, loadVoiceConfig, speechCredentials, voiceDb } from '@/lib/voice/config'
import { runtimeReady, runtimeFetch, sameOrigin, tokenHash, sessionActive } from '@/lib/voice/runtime'
import { sessionRequestSchema } from '@/lib/voice/schema'
import { readVoiceJson, voiceError } from '@/lib/voice/http'
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export async function GET() {
  const auth = await requirePermission('ai_agent', 'view'); if (isDenied(auth)) return auth.response
  try {
    const { data, error } = await voiceDb().from('native_voice_sessions').select('id,status,created_at,duration_seconds,summary,transcript,end_reason').eq('business_id', auth.businessId).order('created_at', { ascending: false }).limit(50)
    if (error) throw error
    return NextResponse.json({ sessions: data })
  } catch (e) { return voiceError(e) }
}
export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: 'Origin not allowed' }, { status: 403 })
  try {
    if (!runtimeReady()) return NextResponse.json({ error: 'Voice calling is not available yet.' }, { status: 503 })
    const body = sessionRequestSchema.parse(await readVoiceJson(request)); const db = voiceDb()
    const context = await resolveDeploymentBusiness(db, { slugs: [body.slug] })
    if (!context.business) return NextResponse.json({ error: context.error }, { status: context.status })
    const { business } = context
    const config = await loadVoiceConfig(business.id); const ai = await effectiveVoiceConfig(config); const keys = await speechCredentials(config)
    if (!config.enabled || !ai.isActive || !ai.apiKey || !keys.stt || !keys.tts) return NextResponse.json({ error: 'Voice calling is currently unavailable.' }, { status: 409 })
    const token = createHmac('sha256', process.env.VOICE_SERVICE_SECRET!).update(`${business.id}:${body.visitor_id}:${body.request_id}`).digest('base64url')
    const { data, error } = await db.rpc('reserve_native_voice_session', { p_business: business.id, p_request: body.request_id, p_visitor: body.visitor_id, p_token_hash: tokenHash(token), p_chat: body.messages, p_listing: body.context_listing_id || null })
    if (error) return NextResponse.json({ error: error.message.includes('voice_limit') ? 'All voice assistants are busy. Please try text chat or call again later.' : 'Could not start this call.' }, { status: error.message.includes('voice_limit') ? 429 : 409 })
    const session = Array.isArray(data) ? data[0] : data
    if (!session || !sessionActive(session)) return NextResponse.json({ error: 'This call has ended. Start a new call.' }, { status: 409 })
    try {
      const result = await runtimeFetch('/sessions', { method: 'POST', body: JSON.stringify({
        id: session.id, greeting: config.greeting, language: config.language,
        stt: { provider: config.stt_provider, model: config.stt_model, api_key: keys.stt },
        tts: { provider: config.tts_provider, model: config.tts_model, api_key: keys.tts, voice: config.voice_id, speed: config.speech_rate },
        interruptible: config.interruptible, silence_timeout: config.silence_timeout, max_duration: config.max_duration,
      }) })
      if (!result.ok) throw new Error('Runtime unavailable')
      const runtime = await result.json()
      return NextResponse.json({ id: session.id, token, ice_servers: runtime.ice_servers, max_duration: config.max_duration }, { headers: { 'Cache-Control': 'no-store' } })
    } catch (e) {
      await db.from('native_voice_sessions').update({ status: 'failed', end_reason: 'connection_failed' }).eq('id', session.id).eq('status', 'starting')
      // A timed-out creation might have succeeded remotely. Close it as well.
      await runtimeFetch(`/sessions/${session.id}`, { method: 'DELETE' }).catch(() => {})
      throw e
    }
  } catch (e) { return voiceError(e) }
}
