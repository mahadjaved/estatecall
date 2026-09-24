import { NextResponse } from 'next/server'
import { authorizedSession, runtimeFetch } from '@/lib/voice/runtime'
import { offerSchema } from '@/lib/voice/schema'
import { readVoiceJson, voiceError } from '@/lib/voice/http'
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    if (!await authorizedSession(request, id, true)) return NextResponse.json({ error: 'Call expired or unauthorized' }, { status: 401 })
    const body = offerSchema.parse(await readVoiceJson(request))
    const result = await runtimeFetch(`/sessions/${id}/offer`, { method: 'POST', body: JSON.stringify(body) })
    if (!result.ok) throw new Error('Audio negotiation failed')
    return NextResponse.json(await result.json(), { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) { return voiceError(e) }
}
