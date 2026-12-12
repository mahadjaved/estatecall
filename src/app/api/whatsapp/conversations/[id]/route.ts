import { clientProfileFields, saveClientProfile } from '@/lib/crm/clients'
/**
 * GET    /api/whatsapp/conversations/:id  → transcript for one contact
 * PATCH  /api/whatsapp/conversations/:id  → toggle the AI bot / clear unread
 * DELETE /api/whatsapp/conversations/:id  → clear all messages for a contact
 */

import { NextRequest, NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import type { StoredContact } from '@/lib/whatsapp/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function loadContact(businessId: string, contactId: string): Promise<StoredContact | null> {
  const supabase = createServiceClient()
  if (!supabase) return null
  const { data } = await supabase
    .from('contacts')
    .select('*')
    .eq('id', contactId)
    .eq('business_id', businessId)
    .limit(1)
    .maybeSingle()
  return (data as StoredContact) || null
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('whatsapp', 'view')
  if (isDenied(auth)) return auth.response

  const { id } = await params
  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const contact = await loadContact(auth.businessId, id)
  if (!contact || (!auth.isOwner && contact.assigned_to !== auth.userId)) {
    return NextResponse.json({ error: 'Conversation not found' }, { status: 404 })
  }

  const search = request.nextUrl.searchParams
  const requestedLimit = Number(search.get('limit') ?? 200)
  const cursor = search.get('before')?.split('|')
  if (
    !Number.isSafeInteger(requestedLimit) || requestedLimit < 1 ||
    (cursor && (
      cursor.length !== 2 ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(cursor[0]) ||
      !Number.isFinite(Date.parse(cursor[0])) ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(cursor[1])
    ))
  ) {
    return NextResponse.json({ error: 'Invalid history page' }, { status: 400 })
  }
  const limit = Math.min(requestedLimit, 500)

  let query = supabase
    .from('messages')
    .select('*')
    .eq('business_id', auth.businessId)
    .eq('contact_id', id)
    .order('timestamp', { ascending: false })
    .order('id', { ascending: false })
    .limit(limit + 1)
  if (cursor) {
    const [timestamp, messageId] = cursor
    query = query.or(`timestamp.lt."${timestamp}",and(timestamp.eq."${timestamp}",id.lt.${messageId})`)
  }
  const { data: messages, error } = await query

  if (error) {
    console.error('[whatsapp] failed to load messages:', error.message)
    return NextResponse.json({ error: 'Failed to load messages' }, { status: 500 })
  }

  // View-only access never mutates state merely by opening a thread.
  if (!cursor && contact.unread_count > 0 && (auth.isOwner || auth.permissions.whatsapp === 'full')) {
    let markRead = supabase.from('contacts').update({ unread_count: 0 })
      .eq('id', id)
      .eq('business_id', auth.businessId)
      .eq('unread_count', contact.unread_count)
    markRead = contact.last_inbound_at
      ? markRead.eq('last_inbound_at', contact.last_inbound_at)
      : markRead.is('last_inbound_at', null)
    if (!auth.isOwner) markRead = markRead.eq('assigned_to', auth.userId)
    const { data: updated } = await markRead.select('id').maybeSingle()
    if (updated) contact.unread_count = 0
  }

  const page = (messages || []).slice(0, limit)
  const oldest = page[page.length - 1]
  const nextCursor = (messages?.length ?? 0) > limit && oldest
    ? `${oldest.timestamp}|${oldest.id}`
    : null
  const parentIds = [...new Set(page.flatMap((item) =>
    item.reply_to_wa_message_id ? [item.reply_to_wa_message_id] : []
  ))]
  const { data: parents } = parentIds.length ? await supabase.from('messages')
    .select('wa_message_id, content, sender')
    .eq('business_id', auth.businessId)
    .eq('contact_id', id)
    .in('wa_message_id', parentIds) : { data: [] }
  const byProviderId = new Map((parents || []).map((parent) => [parent.wa_message_id, parent]))
  const messageIds = page.flatMap((message) => message.wa_message_id ? [message.wa_message_id] : [])
  const { data: reactions } = messageIds.length ? await supabase.from('whatsapp_message_reactions')
    .select('target_wa_message_id, emoji, actor')
    .eq('business_id', auth.businessId).eq('contact_id', id)
    .neq('emoji', '').in('target_wa_message_id', messageIds) : { data: [] }
  const reactionsByMessage = new Map<string, Array<{ emoji: string; actor: 'customer' | 'business' }>>()
  for (const reaction of reactions || []) {
    const list = reactionsByMessage.get(reaction.target_wa_message_id) || []
    list.push({ emoji: reaction.emoji, actor: reaction.actor })
    reactionsByMessage.set(reaction.target_wa_message_id, list)
  }
  return NextResponse.json({
    contact, nextCursor,
    messages: page.reverse().map((message) => ({
      ...message, quoted_message: byProviderId.get(message.reply_to_wa_message_id) ?? null,
      reactions: reactionsByMessage.get(message.wa_message_id) ?? [],
    })),
  })
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('whatsapp', 'full')
  if (isDenied(auth)) return auth.response

  const { id } = await params
  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  let body: { bot_status?: 'active' | 'paused'; mark_read?: boolean; name?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const contact = await loadContact(auth.businessId, id)
  if (!contact || (!auth.isOwner && contact.assigned_to !== auth.userId)) {
    return NextResponse.json({ error: 'Conversation not found' }, { status: 404 })
  }

  const updates: Record<string, unknown> = {}
  if (body.bot_status) {
    if (!['active', 'paused'].includes(body.bot_status)) {
      return NextResponse.json({ error: 'bot_status must be "active" or "paused"' }, { status: 400 })
    }
    updates.bot_status = body.bot_status
    if (body.bot_status === 'active') {
      updates.ai_autoreply_disabled = false
      updates.ai_reply_count = 0
      updates.ai_handoff_summary = null
      updates.status = 'open'
      updates.closed_at = null
      updates.assigned_to = null
      updates.assigned_at = null
      updates.assignment_source = null
      updates.assignment_listing_id = null
    } else {
      updates.status = 'pending'
      updates.ai_autoreply_disabled = true
    }
  }
  if (body.mark_read) updates.unread_count = 0
  if (body.name !== undefined) {
    const name = clientProfileFields.name.safeParse(body.name)
    if (!name.success || Object.keys(updates).length) {
      return NextResponse.json({ error: 'Send a valid name as a separate profile update.' }, { status: 400 })
    }
    return saveClientProfile(supabase, { businessId: auth.businessId, actorId: auth.userId,
      isOwner: auth.isOwner, contactId: id, profile: { name: name.data } })
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'Nothing to update' }, { status: 400 })
  }

  const { data: updated, error } = await supabase
    .from('contacts')
    .update(updates)
    .eq('id', id)
    .eq('business_id', auth.businessId)
    .select('*')
    .single()

  if (error) {
    console.error('[whatsapp] failed to update conversation:', error.message)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  if (body.bot_status === 'active') {
    await supabase
      .from('chat_assignments')
      .update({ closed_at: new Date().toISOString() })
      .eq('contact_id', id)
      .is('closed_at', null)
  }

  return NextResponse.json({ contact: updated as StoredContact })
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('whatsapp', 'full')
  if (isDenied(auth)) return auth.response

  const { id } = await params
  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const contact = await loadContact(auth.businessId, id)
  if (!contact || (!auth.isOwner && contact.assigned_to !== auth.userId)) {
    return NextResponse.json({ error: 'Conversation not found' }, { status: 404 })
  }

  const { error: deleteError } = await supabase
    .from('messages')
    .delete()
    .eq('contact_id', id)
    .eq('business_id', auth.businessId)

  if (deleteError) {
    console.error('[whatsapp] failed to clear messages:', deleteError.message)
    return NextResponse.json({ error: 'Failed to clear messages' }, { status: 500 })
  }

  const { error: updateError } = await supabase
    .from('contacts')
    .update({
      last_message_at: null,
      // last_inbound_at is kept nullable in some schemas – reset if column exists.
      last_inbound_at: null,
      last_whatsapp_reply_at: null,
      unread_count: 0,
    } as never)
    .eq('id', id)
    .eq('business_id', auth.businessId)

  if (updateError) {
    // Non-fatal: messages are already cleared, but surface the warning.
    console.warn('[whatsapp] cleared messages but failed to reset contact metadata:', updateError.message)
  }

  return NextResponse.json({ success: true })
}
