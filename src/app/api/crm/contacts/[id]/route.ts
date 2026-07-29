/**
 * GET   /api/crm/contacts/:id  → full CRM record (contact + tags + notes + lead)
 * PATCH /api/crm/contacts/:id  → update CRM fields, inbox status, assignment
 *
 * Backs the contact sidebar in the inbox.
 */

import { NextRequest, NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const STATUSES = ['open', 'pending', 'closed']

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('whatsapp', 'view')
  if (isDenied(auth)) return auth.response

  const { id } = await params
  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data: contact } = await supabase
    .from('contacts')
    .select('*')
    .eq('id', id)
    .eq('business_id', auth.businessId)
    .maybeSingle()

  if (!contact || (!auth.isOwner && (contact as { assigned_to?: string | null }).assigned_to !== auth.userId)) {
    return NextResponse.json({ error: 'Contact not found' }, { status: 404 })
  }

  const [tagsRes, notesRes, leadRes] = await Promise.all([
    supabase.from('contact_tags').select('tag_id, tags(id, name, color)').eq('contact_id', id),
    supabase
      .from('contact_notes')
      .select('*')
      .eq('contact_id', id)
      .order('created_at', { ascending: false })
      .limit(50),
    (contact as { lead_id: string | null }).lead_id
      ? supabase
          .from('leads')
          .select('id, name, email, phone, source, notes')
          .eq('id', (contact as { lead_id: string }).lead_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ])

  const tags = (tagsRes.data || [])
    .map((row) => (row as { tags: unknown }).tags)
    .filter(Boolean)

  return NextResponse.json({
    contact,
    tags,
    notes: notesRes.data || [],
    lead: leadRes.data || null,
  })
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('whatsapp', 'full')
  if (isDenied(auth)) return auth.response

  const { id } = await params

  let body: {
    name?: string | null
    email?: string | null
    company?: string | null
    status?: string
    assigned_to?: string | null
    bot_status?: 'active' | 'paused'
  }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const updates: Record<string, unknown> = {}
  if (body.name !== undefined) updates.name = body.name?.trim() || null
  if (body.email !== undefined) updates.email = body.email?.trim() || null
  if (body.company !== undefined) updates.company = body.company?.trim() || null
  if (body.assigned_to !== undefined) {
    if (!auth.isOwner) return NextResponse.json({ error: 'Only the owner can transfer chats' }, { status: 403 })
    updates.assigned_to = body.assigned_to || null
  }
  if (body.bot_status !== undefined) {
    if (!['active', 'paused'].includes(body.bot_status)) {
      return NextResponse.json({ error: 'Invalid bot_status' }, { status: 400 })
    }
    updates.bot_status = body.bot_status
  }
  if (body.status !== undefined) {
    if (!STATUSES.includes(body.status)) {
      return NextResponse.json({ error: `status must be one of ${STATUSES.join(', ')}` }, { status: 400 })
    }
    updates.status = body.status
    if (body.status === 'closed') {
      updates.closed_at = new Date().toISOString()
      updates.bot_status = 'paused'
    } else if (body.status === 'open') {
      updates.closed_at = null
    }
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'Nothing to update' }, { status: 400 })
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  if (!auth.isOwner) {
    const { data: assigned } = await supabase
      .from('contacts')
      .select('id')
      .eq('id', id)
      .eq('business_id', auth.businessId)
      .eq('assigned_to', auth.userId)
      .maybeSingle()
    if (!assigned) return NextResponse.json({ error: 'Contact not found' }, { status: 404 })
  }

  const { data, error } = await supabase
    .from('contacts')
    .update(updates)
    .eq('id', id)
    .eq('business_id', auth.businessId)
    .select('*')
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  if (body.status === 'closed') {
    await supabase
      .from('chat_assignments')
      .update({ closed_at: updates.closed_at })
      .eq('contact_id', id)
      .is('closed_at', null)
  }

  // Keep the linked lead in sync so Leads and Contacts stay one record.
  const leadId = (data as { lead_id: string | null }).lead_id
  if (leadId && (updates.name || updates.email)) {
    const leadUpdate: Record<string, unknown> = {}
    if (updates.name) leadUpdate.name = updates.name
    if (updates.email) leadUpdate.email = updates.email
    if (Object.keys(leadUpdate).length) {
      await supabase.from('leads').update(leadUpdate).eq('id', leadId)
    }
  }

  return NextResponse.json({ contact: data })
}
