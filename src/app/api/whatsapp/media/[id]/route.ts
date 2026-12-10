import { NextRequest, NextResponse } from 'next/server'
import { isDenied, requirePermission } from '@/lib/business/require-role'
import { getConfigByBusinessId } from '@/lib/whatsapp/config'
import { mirrorWhatsappMedia, privateWhatsappMediaBucket } from '@/lib/whatsapp/media'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('whatsapp', 'view')
  if (isDenied(auth)) return auth.response
  const db = createServiceClient()
  if (!db) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
  const { id } = await params
  const { data: message } = await db.from('messages')
    .select('id, contact_id, wa_media_id, media_storage_path, media_filename')
    .eq('business_id', auth.businessId).eq('media_url', `/api/whatsapp/media/${id}`).limit(1).maybeSingle()
  if (!message) return NextResponse.json({ error: 'Attachment unavailable' }, { status: 404 })
  const { data: contact } = await db.from('contacts').select('assigned_to')
    .eq('business_id', auth.businessId).eq('id', message.contact_id).maybeSingle()
  if (!contact || (!auth.isOwner && contact.assigned_to !== auth.userId)) {
    return NextResponse.json({ error: 'Attachment unavailable' }, { status: 404 })
  }
  let path = message.media_storage_path
  if (!path) {
    if (!message.wa_media_id) return NextResponse.json({ error: 'Attachment unavailable' }, { status: 404 })
    const config = await getConfigByBusinessId(auth.businessId)
    const mirrored = config && await mirrorWhatsappMedia(config, message.wa_media_id)
    if (!mirrored) return NextResponse.json({ error: 'Attachment could not be retrieved' }, { status: 502 })
    path = mirrored.path
    await db.from('messages').update({ media_storage_path: path, media_mime: mirrored.mime })
      .eq('business_id', auth.businessId).eq('id', message.id)
  }
  const download = request.nextUrl.searchParams.get('download') === '1'
  const { data } = await db.storage.from(privateWhatsappMediaBucket)
    .createSignedUrl(path, 300, { download: download ? message.media_filename || true : false })
  if (!data?.signedUrl) return NextResponse.json({ error: 'Attachment unavailable' }, { status: 404 })
  const response = NextResponse.redirect(data.signedUrl)
  response.headers.set('Cache-Control', 'private, no-store')
  return response
}
