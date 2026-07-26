/**
 * GET   /api/crm/contacts/:id  → full CRM record (contact + tags + notes + lead)
 * PATCH /api/crm/contacts/:id  → update CRM fields, inbox status, assignment
 *
 * Backs the contact sidebar in the inbox.
 */

import { NextRequest, NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { runAutomationsForTrigger } from '@/lib/automations/engine'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const STATUSES = ['open', 'pending', 'closed']

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const { id } = await params
  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data: contact } = await supabase
    .from('contacts')
    .select('*')
    .eq('id', id)
    .eq('business_id', auth.businessId)
    .maybeSingle()

  if (!contact) return NextResponse.json({ error: 'Contact not found' }, { status: 404 })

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
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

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
  if (body.assigned_to !== undefined) updates.assigned_to = body.assigned_to || null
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
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'Nothing to update' }, { status: 400 })
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data, error } = await supabase
    .from('contacts')
    .update(updates)
    .eq('id', id)
    .eq('business_id', auth.businessId)
    .select('*')
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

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

  // Assigning from the inbox is one of the automation triggers.
  if (updates.assigned_to) {
    await runAutomationsForTrigger({
      businessId: auth.businessId,
      triggerType: 'conversation_assigned',
      contactId: id,
      context: { agent_id: String(updates.assigned_to) },
    })
  }

  return NextResponse.json({ contact: data })
}
