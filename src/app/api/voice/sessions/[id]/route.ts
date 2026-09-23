import { NextResponse } from 'next/server'
import { authorizedSession, runtimeFetch } from '@/lib/voice/runtime'
import { voiceDb } from '@/lib/voice/config'
import { voiceError } from '@/lib/voice/http'
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try { const { id } = await params; const s = await authorizedSession(request, id)
    if (!s) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    return NextResponse.json({ status: s.status, transcript: s.transcript, summary: s.summary, end_reason: s.end_reason }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) { return voiceError(e) }
}
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try { const { id } = await params
    if (!await authorizedSession(request, id)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const { error } = await voiceDb().from('native_voice_sessions').update({ status: 'cancelled', end_reason: 'customer_ended', updated_at: new Date().toISOString() }).eq('id', id).in('status', ['starting', 'connected'])
    if (error) throw error
    await runtimeFetch(`/sessions/${id}`, { method: 'DELETE' }).catch(() => {})
    return NextResponse.json({ ended: true })
  } catch (e) { return voiceError(e) }
}
