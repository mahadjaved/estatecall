import { NextResponse } from 'next/server'
import { z } from 'zod'
import { isRuntimeRequest } from '@/lib/voice/runtime'
import { voiceDb } from '@/lib/voice/config'
import { transcriptSchema } from '@/lib/voice/schema'
import { readVoiceJson, voiceError } from '@/lib/voice/http'
const schema = z.object({ status: z.enum(['connected', 'completed', 'failed']), transcript: transcriptSchema.default([]), duration_seconds: z.number().int().min(0).max(1000).default(0), end_reason: z.string().max(100).default('customer_ended') }).strict()
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isRuntimeRequest(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const { id } = await params; const body = schema.parse(await readVoiceJson(request, 1048576))
    const final = body.status !== 'connected'
    const summary = body.transcript.slice(-12).map(t => `${t.role === 'user' ? 'Visitor' : 'Assistant'}: ${t.content}`).join('\n').slice(-12000)
    const values = final ? { ...body, summary, updated_at: new Date().toISOString() } : { status: 'connected', updated_at: new Date().toISOString() }
    let query = voiceDb().from('native_voice_sessions').update(values).eq('id', id).in('status', final ? ['starting', 'connected', 'cancelled', 'failed'] : ['starting'])
    if (!final) query = query.gt('expires_at', new Date().toISOString()).gt('created_at', new Date(Date.now() - 60000).toISOString())
    const { data, error } = await query.select('id')
    if (error) throw error
    if (!final && !data?.length) return NextResponse.json({ error: 'Call expired' }, { status: 410 })
    return NextResponse.json({ received: true })
  } catch (e) { return voiceError(e) }
}
