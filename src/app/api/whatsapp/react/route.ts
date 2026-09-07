import { NextRequest, NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { ensureConfigRow, getWebhookUrl } from '@/lib/whatsapp/config'
import { normalizePhone, sendReactionMessage } from '@/lib/whatsapp/graph'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { recordReaction } from '@/lib/whatsapp/store'

export const runtime = 'nodejs'

const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Emoji_Presentation}|\p{Emoji}\uFE0F)(?:\u200D(?:\p{Extended_Pictographic}|\p{Emoji_Presentation}|\p{Emoji}\uFE0F))*$/u

export async function POST(request: NextRequest) {
  const auth = await requirePermission('whatsapp', 'full')
  if (isDenied(auth)) return auth.response
  const body = await request.json().catch(() => null) as { messageId?: string; emoji?: string } | null
  if (!body?.messageId || typeof body.emoji !== 'string' || (body.emoji && !EMOJI.test(body.emoji))) {
    return NextResponse.json({ error: 'messageId and a single emoji (or an empty emoji to remove it) are required.' }, { status: 400 })
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
  const { data: message } = await supabase
    .from('messages').select('id, contact_id, wa_message_id, contacts!inner(phone_number, assigned_to)')
    .eq('id', body.messageId).eq('business_id', auth.businessId).maybeSingle()
  const row = message as { id: string; contact_id: string; wa_message_id: string | null; contacts: { phone_number: string; assigned_to: string | null } | null } | null
  if (!row || (!auth.isOwner && row.contacts?.assigned_to !== auth.userId)) return NextResponse.json({ error: 'Message not found' }, { status: 404 })
  if (!row.wa_message_id) return NextResponse.json({ error: 'This message has not reached WhatsApp yet.' }, { status: 400 })

  const config = await ensureConfigRow(auth.businessId, getWebhookUrl(request.nextUrl.origin))
  if (!config?.phone_number_id || !config.access_token) return NextResponse.json({ error: 'WhatsApp is not connected.' }, { status: 503 })
  const sent = await sendReactionMessage(
    { phoneNumberId: config.phone_number_id, accessToken: config.access_token },
    normalizePhone(row.contacts?.phone_number || ''), row.wa_message_id, body.emoji,
  )
  if (!sent.ok) return NextResponse.json({ error: sent.error || 'WhatsApp rejected the reaction.' }, { status: 502 })
  const saved = await recordReaction({ businessId: auth.businessId, contactId: row.contact_id, messageId: row.id, actorType: 'agent', actorId: auth.userId, emoji: body.emoji })
  if (!saved) return NextResponse.json({ error: 'Reaction was sent, but could not be saved locally.' }, { status: 500 })
  return NextResponse.json({ success: true })
}
