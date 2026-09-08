import { NextRequest, NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { getConfigByBusinessId } from '@/lib/whatsapp/config'
import { sendReactionMessage } from '@/lib/whatsapp/graph'
import { canReact, QUICK_REACTIONS } from '@/lib/whatsapp/message-features'

export const runtime = 'nodejs'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('whatsapp', 'full')
  if (isDenied(auth)) return auth.response
  const body = await request.json().catch(() => null)
  if (!body || typeof body.emoji !== 'string' || (body.emoji !== '' && !QUICK_REACTIONS.some((emoji) => emoji === body.emoji))) {
    return NextResponse.json({ error: 'Choose a supported reaction, or an empty emoji to remove it.' }, { status: 400 })
  }
  const db = createServiceClient()
  if (!db) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
  const { id } = await params
  const { data: message, error: lookupError } = await db.from('messages').select('*')
    .eq('id', id).eq('business_id', auth.businessId).maybeSingle()
  if (lookupError) return NextResponse.json({ error: 'Could not load message' }, { status: 500 })
  if (!message) return NextResponse.json({ error: 'Message not found' }, { status: 404 })
  const { data: contact } = await db.from('contacts').select('phone_number, assigned_to')
    .eq('id', message.contact_id).eq('business_id', auth.businessId).maybeSingle()
  if (!contact || (!auth.isOwner && contact.assigned_to !== auth.userId)) {
    return NextResponse.json({ error: 'Message not found' }, { status: 404 })
  }
  if (!canReact(message)) return NextResponse.json({ error: 'Reactions require a delivered message from the last 30 days.' }, { status: 400 })
  // Check the additive migration before making a customer-visible API call.
  if (!('business_reaction' in message)) return NextResponse.json({ error: 'Apply the WhatsApp message features migration first.' }, { status: 503 })
  const config = await getConfigByBusinessId(auth.businessId)
  if (!config?.phone_number_id || !config.access_token) {
    return NextResponse.json({ error: 'WhatsApp is not connected.' }, { status: 503 })
  }
  const result = await sendReactionMessage({ phoneNumberId: config.phone_number_id, accessToken: config.access_token },
    contact.phone_number, message.wa_message_id, body.emoji)
  if (!result.ok) return NextResponse.json({ error: result.error || 'Could not send reaction' }, { status: 502 })
  const { data: updated, error } = await db.from('messages').update({ business_reaction: body.emoji || null })
    .eq('id', id).eq('business_id', auth.businessId).select('*').single()
  if (error) return NextResponse.json({ error: 'WhatsApp accepted the reaction, but the inbox could not save it. Refresh before trying again.' }, { status: 500 })
  return NextResponse.json({ message: updated })
}
