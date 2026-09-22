import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { authorizeBridge, voiceDb } from '@/lib/voice/config'
import { trustedDograhOrigin } from '@/lib/voice/schema'
import { readVoiceJson, voiceError } from '@/lib/voice/http'
export const runtime = 'nodejs'
const id = z.union([z.string().regex(/^\d+$/), z.number().int().positive()]).transform(String)
const schema = z.object({ run_id: id, workflow_id: id }).passthrough()
const telephonyModes = new Set(['ari', 'plivo', 'twilio', 'vonage', 'vobiz', 'cloudonix', 'exotel', 'telnyx', 'stasis', 'VOICE'])
export async function POST(request: Request, { params }: { params: Promise<{ businessId: string }> }) {
  try {
    const { businessId } = await params
    const voice = await authorizeBridge(request, businessId)
    if (!voice) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!voice.api_key) return NextResponse.json({ error: 'Dograh API key is missing' }, { status: 409 })
    const body = schema.parse(await readVoiceJson(request))
    // Browser context is caller-controlled. Re-read the trusted run metadata
    // before linking a phone number, workflow, or recording to CRM records.
    const response = await fetch(`${trustedDograhOrigin(voice.dograh_origin)}/api/v1/workflow/${body.workflow_id}/runs/${body.run_id}`, {
      headers: { 'X-API-Key': voice.api_key }, redirect: 'error', signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) throw new Error('Could not verify Dograh run')
    const run = await response.json()
    if (String(run.id) !== body.run_id || String(run.workflow_id) !== body.workflow_id || !run.is_completed) return NextResponse.json({ error: 'Run is not complete or does not match.' }, { status: 409 })
    const isPhone = telephonyModes.has(run.mode)
    if (!isPhone && run.mode !== 'webrtc' && run.mode !== 'smallwebrtc') return NextResponse.json({ error: 'Not a voice run.' }, { status: 400 })
    const context = run.initial_context || {}
    const direction = isPhone ? (run.call_type === 'outbound' ? 'outbound' : 'inbound') : 'web'
    const phone = isPhone ? (direction === 'outbound' ? context.called_number : context.caller_number) : null
    const token = !isPhone && typeof context.estatecall_session_token === 'string' && /^[0-9a-f-]{36}$/i.test(context.estatecall_session_token) ? context.estatecall_session_token : null
    const summary = typeof run.gathered_context?.summary === 'string' ? run.gathered_context.summary.slice(0, 16000) : null
    const safeUrl = (value: unknown) => typeof value === 'string' && value.startsWith('https://') && value.length <= 4096 ? value : null
    const db = voiceDb()
    const values = {
      business_id: businessId, workflow_run_id: body.run_id, direction,
      status: 'completed', summary,
      duration_seconds: typeof run.cost_info?.call_duration_seconds === 'number' ? Math.max(0, run.cost_info.call_duration_seconds) : null,
      transcript_url: safeUrl(run.transcript_public_url || run.transcript_url), recording_url: safeUrl(run.recording_public_url || run.recording_url),
      phone_number: typeof phone === 'string' && /^\+?\d{7,15}$/.test(phone) ? phone : null,
      session_token_hash: token ? createHash('sha256').update(token).digest('hex') : null,
      updated_at: new Date().toISOString(),
    }
    const callId = isPhone && typeof context.estatecall_call_id === 'string' ? context.estatecall_call_id : null
    if (callId && /^[0-9a-f-]{36}$/i.test(callId)) {
      const { data: existing, error } = await db.from('voice_calls').select('id, workflow_run_id, phone_number').eq('business_id', businessId).eq('id', callId).maybeSingle()
      if (error) throw error
      if (!existing || (existing.workflow_run_id && existing.workflow_run_id !== body.run_id)) return NextResponse.json({ error: 'Call does not match this business/run.' }, { status: 409 })
      const { error: updateError } = await db.from('voice_calls').update({ ...values, phone_number: existing.phone_number }).eq('business_id', businessId).eq('id', existing.id)
      if (updateError) throw updateError
    } else {
      const { error } = await db.from('voice_calls').upsert(values, { onConflict: 'business_id,workflow_run_id' })
      if (error) throw error
    }
    return NextResponse.json({ received: true })
  } catch (e) { return voiceError(e) }
}
