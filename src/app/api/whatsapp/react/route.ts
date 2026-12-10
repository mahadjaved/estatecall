import { NextRequest, NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { getConfigByBusinessId, hasCredentials } from '@/lib/whatsapp/config'
import { sendReaction } from '@/lib/whatsapp/graph'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export async function POST(request: NextRequest) {
  const auth = await requirePermission('whatsapp', 'full')
  if (isDenied(auth)) return auth.response
  const body = await request.json().catch(() => null)
  if (!body || typeof body.messageId !== 'string' || typeof body.emoji !== 'string' ||
      body.emoji.length > 32 || (body.emoji && !/\p{Extended_Pictographic}/u.test(body.emoji))) {
    return NextResponse.json({ error: 'Choose a message and an emoji' }, { status: 400 })
  }
  const db = createServiceClient()
  if (!db) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
  const { data: message } = await db.from('messages').select('contact_id, wa_message_id')
    .eq('business_id', auth.businessId).eq('id', body.messageId).maybeSingle()
  if (!message?.wa_message_id) return NextResponse.json({ error: 'Message unavailable' }, { status: 404 })
  const { data: contact } = await db.from('contacts').select('phone_number, wa_user_id, assigned_to')
    .eq('business_id', auth.businessId).eq('id', message.contact_id).maybeSingle()
  if (!contact || (!auth.isOwner && contact.assigned_to !== auth.userId)) {
    return NextResponse.json({ error: 'Message unavailable' }, { status: 404 })
  }
  const config = await getConfigByBusinessId(auth.businessId)
  const recipient = contact.phone_number || contact.wa_user_id
  if (!hasCredentials(config) || !recipient) {
    return NextResponse.json({ error: 'WhatsApp contact or connection unavailable' }, { status: 422 })
  }
  const result = await sendReaction(
    { phoneNumberId: config.phone_number_id, accessToken: config.access_token },
    recipient, message.wa_message_id, body.emoji,
  )
  if (!result.ok) return NextResponse.json({ error: result.error || 'Reaction failed' }, { status: 502 })
  const { error } = await db.rpc('record_whatsapp_reaction', {
    p_business_id: auth.businessId, p_contact_id: message.contact_id, p_target: message.wa_message_id,
    p_actor: 'business', p_emoji: body.emoji, p_event_at: new Date().toISOString(),
    p_event_id: result.data?.messages?.[0]?.id ?? crypto.randomUUID(),
  })
  if (error) return NextResponse.json({ error: 'WhatsApp accepted the reaction, but it could not be saved' }, { status: 502 })
  return NextResponse.json({ emoji: body.emoji })
}
