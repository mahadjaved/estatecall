import { NextResponse } from 'next/server'
import { z } from 'zod'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { loadVoiceConfig, speechCredentials } from '@/lib/voice/config'
import { speechPreview } from '@/lib/voice/speech'
import { readVoiceJson, voiceError } from '@/lib/voice/http'
export async function POST(request: Request) {
 const auth = await requirePermission('ai_agent', 'full'); if (isDenied(auth)) return auth.response
 try { const { voice_id } = z.object({ voice_id: z.string().min(1).max(200) }).strict().parse(await readVoiceJson(request))
  const config = await loadVoiceConfig(auth.businessId); const keys = await speechCredentials(config)
  if (!keys.tts) return NextResponse.json({ error: 'Save speech credentials first.' }, { status: 409 })
  const response = await speechPreview(config, keys.tts, voice_id)
  if (!response.ok) throw new Error('Preview failed')
  return new Response(response.body, { headers: { 'Content-Type': config.tts_provider === 'cartesia' ? 'audio/wav' : 'audio/mpeg', 'Cache-Control': 'no-store' } })
 } catch (e) { return voiceError(e) }
}
