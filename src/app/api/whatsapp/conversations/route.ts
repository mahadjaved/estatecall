/**
 * GET /api/whatsapp/conversations
 *
 * Conversation list for the WhatsApp Web inbox: every contact of the signed-in
 * business plus a preview of the latest message and the unread counter.
 */

import { NextRequest, NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import type { StoredContact, StoredMessage } from '@/lib/whatsapp/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const search = (request.nextUrl.searchParams.get('search') || '').trim()

  let query = supabase
    .from('contacts')
    .select('*')
    .eq('business_id', auth.businessId)
    .order('last_message_at', { ascending: false, nullsFirst: false })
    .limit(200)

  if (search) {
    const term = search.replace(/[%_,()]/g, ' ').trim()
    if (term) query = query.or(`name.ilike.%${term}%,phone_number.ilike.%${term}%`)
  }

  const { data: contacts, error } = await query

  if (error) {
    console.error('[whatsapp] failed to load conversations:', error.message)
    return NextResponse.json({ error: 'Failed to load conversations' }, { status: 500 })
  }

  const rows = (contacts || []) as StoredContact[]
  if (rows.length === 0) return NextResponse.json({ conversations: [], businessId: auth.businessId })

  // One query for previews; keep the newest message per contact.
  const { data: recent } = await supabase
    .from('messages')
    .select('contact_id, content, sender, status, message_type, timestamp')
    .eq('business_id', auth.businessId)
    .order('timestamp', { ascending: false })
    .limit(1000)

  const previews = new Map<string, Pick<StoredMessage, 'content' | 'sender' | 'status' | 'message_type' | 'timestamp'>>()
  for (const msg of (recent || []) as StoredMessage[]) {
    if (!previews.has(msg.contact_id)) {
      previews.set(msg.contact_id, {
        content: msg.content,
        sender: msg.sender,
        status: msg.status,
        message_type: msg.message_type,
        timestamp: msg.timestamp,
      })
    }
  }

  const conversations = rows
    .map((contact) => ({ ...contact, last_message: previews.get(contact.id) || null }))
    .sort((a, b) => {
      const at = a.last_message?.timestamp || a.last_message_at || a.created_at
      const bt = b.last_message?.timestamp || b.last_message_at || b.created_at
      return new Date(bt).getTime() - new Date(at).getTime()
    })

  return NextResponse.json({ conversations, businessId: auth.businessId })
}
