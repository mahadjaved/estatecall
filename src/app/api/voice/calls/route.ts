import { NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { effectiveVoiceConfig, loadVoiceConfig, voiceDb } from '@/lib/voice/config'
import { callRequestSchema, trustedDograhOrigin } from '@/lib/voice/schema'
import { customerContext } from '@/lib/voice/history'
import { readVoiceJson, voiceError } from '@/lib/voice/http'
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export async function GET() {
  const auth = await requirePermission('ai_agent', 'view'); if (isDenied(auth)) return auth.response
  try {
    const { data, error } = await voiceDb().from('voice_calls').select('*').eq('business_id', auth.businessId).order('created_at', { ascending: false }).limit(50)
    if (error) throw error
    return NextResponse.json({ calls: data })
  } catch (e) { return voiceError(e) }
}
export async function POST(request: Request) {
  const auth = await requirePermission('ai_agent', 'full'); if (isDenied(auth)) return auth.response
  try {
    const body = callRequestSchema.parse(await readVoiceJson(request))
    const config = await loadVoiceConfig(auth.businessId)
    if (!config?.enabled || !config.api_key || !config.trigger_id) return NextResponse.json({ error: 'Calling is not enabled or configured.' }, { status: 409 })
    const ai = await effectiveVoiceConfig(config)
    if (!ai.isActive || !ai.apiKey) return NextResponse.json({ error: 'Enable and configure the shared AI first.' }, { status: 409 })
    const origin = trustedDograhOrigin(config.dograh_origin)
    const db = voiceDb()
    const context = await customerContext(auth.businessId, body.phone_number)
    if (body.lead_id) {
      const { data, error } = await db.from('leads').select('id').eq('business_id', auth.businessId).eq('id', body.lead_id).maybeSingle()
      if (error || !data) return NextResponse.json({ error: 'Lead not found.' }, { status: 404 })
    }
    // Reserve the request before contacting a provider. Retrying an ambiguous
    // timeout must never dial the customer a second time.
    const { data: call, error } = await db.from('voice_calls').insert({ business_id: auth.businessId, request_id: body.request_id, lead_id: body.lead_id, phone_number: body.phone_number }).select('*').single()
    if (error?.code === '23505') {
      const { data: previous, error: readError } = await db.from('voice_calls').select('*').eq('business_id', auth.businessId).eq('request_id', body.request_id).single()
      if (readError) throw readError
      if (previous.phone_number !== body.phone_number || (previous.lead_id || null) !== (body.lead_id || null)) return NextResponse.json({ error: 'Request ID was already used for a different call.' }, { status: 409 })
      return NextResponse.json({ call: previous, duplicate: true })
    }
    if (error || !call) throw error
    let status = 'unknown'; let runId: string | undefined
    try {
      const response = await fetch(`${origin}/api/v1/public/agent/${config.trigger_id}`, {
        method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json', 'X-API-Key': config.api_key },
        body: JSON.stringify({ phone_number: body.phone_number, initial_context: { estatecall_call_id: call.id, customer_phone: body.phone_number, crm_customer_context: context } }),
        signal: AbortSignal.timeout(20000),
      })
      if (!response.ok) { status = response.status >= 400 && response.status < 500 ? 'failed' : 'unknown' }
      else {
        const result = await response.json()
        if (typeof result.workflow_run_id === 'number' || typeof result.workflow_run_id === 'string') { runId = String(result.workflow_run_id); status = 'initiated' }
      }
    } catch { /* Keep unknown; automatic redial would risk duplicate calls. */ }
    const { data: updated, error: saveError } = await db.from('voice_calls').update({ status, workflow_run_id: runId, updated_at: new Date().toISOString() }).eq('business_id', auth.businessId).eq('id', call.id).eq('status', 'initiating').select('*').maybeSingle()
    if (saveError) throw saveError
    return NextResponse.json({ call: updated || call, ...(status === 'unknown' ? { warning: 'Call outcome is uncertain. Check Dograh before starting another call.' } : {}) }, { status: status === 'failed' ? 502 : 200 })
  } catch (e) { return voiceError(e) }
}
