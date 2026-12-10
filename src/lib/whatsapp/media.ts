import { getMediaUrl } from './graph'
import { createServiceClient } from './supabase'
import type { WhatsAppConfig } from './types'

export const privateWhatsappMediaBucket = 'whatsapp-private-media'
const maxBytes = 100 * 1024 * 1024

export async function mirrorWhatsappMedia(config: WhatsAppConfig, mediaId: string) {
  if (!/^\d{1,32}$/.test(mediaId) || !config.phone_number_id || !config.access_token) return null
  const supabase = createServiceClient()
  if (!supabase) return null
  const media = await getMediaUrl(
    { phoneNumberId: config.phone_number_id, accessToken: config.access_token }, mediaId,
  )
  if (!media.data?.url) return null
  try {
    const source = new URL(media.data.url)
    if (source.protocol !== 'https:' || source.username || source.password ||
        !['lookaside.fbsbx.com', 'lookaside.facebook.com'].includes(source.hostname)) return null
    const response = await fetch(source, {
      headers: { Authorization: `Bearer ${config.access_token}` },
      signal: AbortSignal.timeout(15_000), redirect: 'error',
    })
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > maxBytes) return null
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        total += value.byteLength
        if (total > maxBytes) return null
        chunks.push(value)
      }
    } finally {
      await reader.cancel().catch(() => {})
    }
    const mime = media.data.mime_type || 'application/octet-stream'
    const path = `${config.business_id}/inbound/${mediaId}`
    const { error } = await supabase.storage.from(privateWhatsappMediaBucket)
      .upload(path, Buffer.concat(chunks), { contentType: mime, upsert: true })
    return error ? null : { path, mime }
  } catch {
    return null
  }
}
