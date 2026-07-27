/**
 * POST /api/whatsapp/media
 *
 * Uploads an agent's chat attachment to the public `chat-media` bucket and
 * returns the public URL. Meta fetches that URL itself when the message is
 * sent, which is why the bucket has to be publicly readable.
 *
 * Kept separate from /api/whatsapp/send so the composer can show an upload
 * progress state and a preview before the agent commits to sending.
 */

import { NextRequest, NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { requireRole, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { canEditOperationalData } from '@/lib/business/access'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const CHAT_MEDIA_BUCKET = 'chat-media'

/** Mirrors Meta's Cloud API media limits so we fail before the Graph call. */
const LIMITS: Record<string, { bytes: number; mimes: string[] }> = {
  image: { bytes: 5 * 1024 * 1024, mimes: ['image/jpeg', 'image/png', 'image/webp'] },
  video: { bytes: 16 * 1024 * 1024, mimes: ['video/mp4', 'video/3gpp'] },
  audio: { bytes: 16 * 1024 * 1024, mimes: ['audio/aac', 'audio/mp4', 'audio/mpeg', 'audio/amr', 'audio/ogg', 'audio/webm'] },
  document: {
    bytes: 100 * 1024 * 1024,
    mimes: [
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'text/plain',
      'text/csv',
    ],
  },
}

/** Classify by MIME so the client doesn't get to lie about the kind. */
function classify(mime: string): keyof typeof LIMITS | null {
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/')) return 'audio'
  if (LIMITS.document.mimes.includes(mime)) return 'document'
  return null
}

function sanitizeFilename(name: string) {
  return (name || 'file')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_')
    .slice(-80)
}

export async function POST(request: NextRequest) {
  const auth = await requireRole('agent')
  if (isDenied(auth)) return auth.response
  if (!canEditOperationalData(auth.role)) {
    return NextResponse.json({ error: 'Your role cannot send attachments' }, { status: 403 })
  }

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return NextResponse.json({ error: 'Expected multipart/form-data' }, { status: 400 })
  }

  const file = form.get('file')
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'No file provided' }, { status: 400 })
  }

  const mime = file.type || 'application/octet-stream'
  const kind = classify(mime)
  if (!kind) {
    return NextResponse.json({ error: `Unsupported file type: ${mime}` }, { status: 415 })
  }

  const limit = LIMITS[kind]
  if (!limit.mimes.includes(mime)) {
    return NextResponse.json(
      { error: `WhatsApp does not accept ${mime} for ${kind} messages.` },
      { status: 415 }
    )
  }
  if (file.size > limit.bytes) {
    const mb = Math.round(limit.bytes / (1024 * 1024))
    return NextResponse.json({ error: `${kind} attachments must be under ${mb} MB.` }, { status: 413 })
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Storage is not configured' }, { status: 503 })

  const safeName = sanitizeFilename(file.name)
  const path = `${auth.businessId}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${safeName}`

  const { error: uploadError } = await supabase.storage
    .from(CHAT_MEDIA_BUCKET)
    .upload(path, await file.arrayBuffer(), { contentType: mime, upsert: false })

  if (uploadError) {
    console.error('[whatsapp] media upload failed:', uploadError.message)
    const missingBucket = /bucket.*not.*found/i.test(uploadError.message)
    return NextResponse.json(
      {
        error: missingBucket
          ? 'The chat-media storage bucket is missing. Run supabase/migrations/add_chat_media_bucket.sql.'
          : uploadError.message,
      },
      { status: 500 }
    )
  }

  const { data } = supabase.storage.from(CHAT_MEDIA_BUCKET).getPublicUrl(path)

  return NextResponse.json({
    url: data.publicUrl,
    path,
    kind,
    mime,
    filename: file.name,
    size: file.size,
  })
}
