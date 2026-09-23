import { NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { loadVoiceConfig, speechCredentials } from '@/lib/voice/config'
import { voiceCatalog } from '@/lib/voice/speech'
import { voiceError } from '@/lib/voice/http'
export async function GET() {
 const auth = await requirePermission('ai_agent', 'full'); if (isDenied(auth)) return auth.response
 try { const config = await loadVoiceConfig(auth.businessId); const keys = await speechCredentials(config)
  if (!keys.tts) return NextResponse.json({ error: 'Save speech credentials first.' }, { status: 409 })
  return NextResponse.json({ voices: await voiceCatalog(config, keys.tts) })
 } catch (e) { return voiceError(e) }
}
