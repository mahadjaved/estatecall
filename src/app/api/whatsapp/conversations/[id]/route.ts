/**
 * GET   /api/whatsapp/conversations/:id  → transcript for one contact
 * PATCH /api/whatsapp/conversations/:id  → toggle the AI bot / clear unread
 */

import { NextRequest, NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { requireRole, isDenied } from '@/lib/business/require-role'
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
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const { id } = await params
  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const contact = await loadContact(auth.businessId, id)
  if (!contact) return NextResponse.json({ error: 'Conversation not found' }, { status: 404 })

  const limit = Math.min(Number(request.nextUrl.searchParams.get('limit') || 200), 500)

  const { data: messages, error } = await supabase
    .from('messages')
    .select('*')
    .eq('contact_id', id)
    .order('timestamp', { ascending: true })
    .limit(limit)

  if (error) {
    console.error('[whatsapp] failed to load messages:', error.message)
    return NextResponse.json({ error: 'Failed to load messages' }, { status: 500 })
  }

  // Opening a conversation clears its unread badge.
  if (contact.unread_count > 0) {
    await supabase.from('contacts').update({ unread_count: 0 }).eq('id', id)
    contact.unread_count = 0
  }

  return NextResponse.json({ contact, messages: messages || [] })
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole('agent')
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
  if (!contact) return NextResponse.json({ error: 'Conversation not found' }, { status: 404 })

  const updates: Record<string, unknown> = {}
  if (body.bot_status) {
    if (!['active', 'paused'].includes(body.bot_status)) {
      return NextResponse.json({ error: 'bot_status must be "active" or "paused"' }, { status: 400 })
    }
    updates.bot_status = body.bot_status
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

  return NextResponse.json({ contact: updated as StoredContact })
}
