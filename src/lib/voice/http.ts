import { NextResponse } from 'next/server'
import { ZodError } from 'zod'
export async function readVoiceJson(request: Request, limit = 262144) {
  if (Number(request.headers.get('content-length') || 0) > limit) throw new ZodError([{ code: 'custom', path: [], message: 'Request is too large.' }])
  const reader = request.body?.getReader()
  if (!reader) throw new ZodError([{ code: 'custom', path: [], message: 'JSON body required.' }])
  const chunks: Uint8Array[] = []; let bytes = 0
  while (true) {
    const next = await reader.read(); if (next.done) break
    bytes += next.value.length
    if (bytes > limit) { await reader.cancel(); throw new ZodError([{ code: 'custom', path: [], message: 'Request is too large.' }]) }
    chunks.push(next.value)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch { throw new ZodError([{ code: 'custom', path: [], message: 'Invalid JSON.' }]) }
}
export function voiceError(error: unknown) {
  if (error instanceof ZodError) return NextResponse.json({ error: error.issues[0]?.message || 'Invalid request' }, { status: 400 })
  console.error('[voice] request failed', error instanceof Error ? error.name : 'UnknownError')
  return NextResponse.json({ error: 'Voice request failed. Check configuration and try again.' }, { status: 502 })
}
