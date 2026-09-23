import type { VoiceConfig } from './config'
export type VoiceChoice = { id: string; name: string; language: string; description: string }
export async function voiceCatalog(config: VoiceConfig, key: string): Promise<VoiceChoice[]> {
  if (config.tts_provider === 'openai') return ['alloy','ash','ballad','coral','echo','fable','nova','onyx','sage','shimmer','verse'].map(id => ({ id, name: id[0].toUpperCase() + id.slice(1), language: 'Multilingual', description: 'OpenAI voice' }))
  const eleven = config.tts_provider === 'elevenlabs'
  const headers: Record<string,string> = eleven ? { 'xi-api-key': key } : { 'X-API-Key': key, 'Cartesia-Version': '2025-04-16' }
  const r = await fetch(eleven ? 'https://api.elevenlabs.io/v1/voices' : 'https://api.cartesia.ai/voices?limit=100', { headers, signal: AbortSignal.timeout(15000), redirect: 'error', cache: 'no-store' })
  if (!r.ok) throw new Error('Could not load voices')
  const data = await r.json(); const rows = eleven ? data.voices : (Array.isArray(data) ? data : data.data)
  return (rows || []).slice(0,200).map((v: Record<string, unknown>) => ({ id: String(v.voice_id || v.id), name: String(v.name || ''), language: String(v.language || 'Multilingual'), description: String(v.description || '') }))
}
export async function speechPreview(config: VoiceConfig, key: string, voice: string) {
  const text = 'Hello! I am your real estate assistant. Let’s find your next home.'
  let url: string; let body: unknown; let headers: Record<string,string> = { 'Content-Type': 'application/json' }
  if (config.tts_provider === 'openai') {
    url = 'https://api.openai.com/v1/audio/speech'; headers.Authorization = `Bearer ${key}`
    body = { model: config.tts_model, voice, input: text, speed: config.speech_rate, response_format: 'mp3' }
  } else if (config.tts_provider === 'elevenlabs') {
    url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`; headers['xi-api-key'] = key
    body = { model_id: config.tts_model, text, voice_settings: { speed: config.speech_rate } }
  } else {
    url = 'https://api.cartesia.ai/tts/bytes'; headers = { ...headers, 'X-API-Key': key, 'Cartesia-Version': '2025-04-16' }
    body = { model_id: config.tts_model, transcript: text, voice: { mode: 'id', id: voice }, language: config.language, generation_config: { speed: config.speech_rate }, output_format: { container: 'wav', encoding: 'pcm_s16le', sample_rate: 24000 } }
  }
  return fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(20000), redirect: 'error', cache: 'no-store' })
}
