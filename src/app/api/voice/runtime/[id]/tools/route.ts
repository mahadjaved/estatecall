import { NextResponse } from 'next/server'
import { isRuntimeRequest, sessionActive } from '@/lib/voice/runtime'
import { effectiveVoiceConfig, loadVoiceConfig, voiceDb } from '@/lib/voice/config'
import { readVoiceJson, voiceError } from '@/lib/voice/http'
import { dispatchBookings } from '@/lib/crm/booking/outbox'
import { voiceToolSchema } from '@/lib/voice/tools'
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isRuntimeRequest(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const { id } = await params; const body = voiceToolSchema.parse(await readVoiceJson(request)); const db = voiceDb()
    const { data: session } = await db.from('native_voice_sessions').select('*').eq('id', id).maybeSingle()
    if (!session || !sessionActive(session)) return NextResponse.json({ error: 'Call expired' }, { status: 410 })
    const config = await loadVoiceConfig(session.business_id); const ai = await effectiveVoiceConfig(config)
    if (!config.enabled || !ai.isActive) return NextResponse.json({ error: 'AI disabled' }, { status: 409 })
    if (body.name === 'request_viewing') {
      const when = Date.parse(body.arguments.scheduled_at)
      if (when <= Date.now() || when > Date.now() + 366 * 86400000) return NextResponse.json({ error: 'Ask for a future date within the next year, including their time zone.' }, { status: 400 })
    }
    const { data, error } = await db.rpc('apply_native_voice_action', { p_session: id, p_kind: body.name, p_values: body.arguments })
    if (error) return NextResponse.json({ error: 'The request could not be saved. Ask the visitor to use text chat; do not claim it succeeded.' }, { status: 409 })
    if (body.name === 'request_viewing' && typeof data?.appointmentId === 'string') {
      await dispatchBookings(db, data.appointmentId).catch(() => undefined)
      return NextResponse.json({ success: data.success, message: data.message })
    }
    return NextResponse.json(data)
  } catch (e) { return voiceError(e) }
}
