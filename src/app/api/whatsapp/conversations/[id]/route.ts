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

  const requestedLimit = Number(request.nextUrl.searchParams.get('limit') || 200)
  const limit = Number.isFinite(requestedLimit) ? Math.max(1, Math.min(Math.floor(requestedLimit), 500)) : 200
  const cursor = request.nextUrl.searchParams.get('before')
  const [beforeTime, beforeId] = cursor?.split('|') || []
  if (cursor && (!beforeTime || !Number.isFinite(Date.parse(beforeTime)) || !/^[0-9a-f-]{36}$/i.test(beforeId || ''))) {
    return NextResponse.json({ error: 'Invalid history cursor' }, { status: 400 })
  }

  let query = supabase
    .from('messages')
    .select('*')
    .eq('contact_id', id)
    .eq('business_id', auth.businessId)
    .order('timestamp', { ascending: false })
    .order('id', { ascending: false })
    .limit(limit + 1)
  if (cursor) {
    const time = new Date(beforeTime).toISOString()
    query = query.or(`timestamp.lt.${time},and(timestamp.eq.${time},id.lt.${beforeId})`)
  }
  const { data: messages, error } = await query

  if (error) {
    console.error('[whatsapp] failed to load messages:', error.message)
    return NextResponse.json({ error: 'Failed to load messages' }, { status: 500 })
  }

  // View-only access never mutates state merely by opening a thread.
  if (contact.unread_count > 0 && (auth.isOwner || auth.permissions.whatsapp === 'full')) {
    await supabase.from('contacts').update({ unread_count: 0 }).eq('id', id)
    contact.unread_count = 0
  }

  const page = (messages || []).slice(0, limit).reverse()
  const first = page[0]
  return NextResponse.json({ contact, messages: page,
    nextCursor: messages && messages.length > limit && first ? `${first.timestamp}|${first.id}` : null })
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
  if (typeof body.name === 'string') updates.name = body.name.trim() || null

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
