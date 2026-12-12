/**
 * GET   /api/crm/contacts/:id  → full CRM record (contact + tags + notes + lead)
 * PATCH /api/crm/contacts/:id  → update CRM fields, inbox status, assignment
 *
 * Backs the contact sidebar in the inbox.
 */

import { z } from 'zod'
import { clientPatchSchema, saveClientProfile, versionSchema } from '@/lib/crm/clients'
import { NextRequest, NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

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
          .select('id, name, email, phone, source, version')
          .eq('id', (contact as { lead_id: string }).lead_id)
          .eq('business_id', auth.businessId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ])

  const tags = (tagsRes.data || [])
    .map((row) => (row as { tags: unknown }).tags)
    .filter(Boolean)

  return NextResponse.json({
    contact: leadRes.data ? { ...contact, name: leadRes.data.name, email: leadRes.data.email } : contact,
    tags,
    notes: notesRes.data || [],
    lead: leadRes.data || null,
  })
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission('whatsapp', 'full')
  if (isDenied(auth)) return auth.response

  const { id } = await params

  const parsed = clientPatchSchema.pick({ name: true, email: true }).extend({
    version: versionSchema,
    company: z.string().trim().max(200).nullable().optional(),
    status: z.enum(['open', 'pending', 'closed']).optional(),
    bot_status: z.enum(['active', 'paused']).optional(),
  }).safeParse(await request.json().catch(() => null))
  if (!parsed.success || !z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Enter valid contact details.' }, { status: 400 })
  }
  const { name, email, version, ...contact } = parsed.data
  if (contact.status === 'closed') contact.bot_status = 'paused'
  const profile = { ...(name !== undefined && { name }), ...(email !== undefined && { email }) }
  if (!Object.keys(profile).length && !Object.keys(contact).length) {
    return NextResponse.json({ error: 'No changes supplied' }, { status: 400 })
  }
  const db = createServiceClient()
  if (!db) return NextResponse.json({ error: 'Client service unavailable.' }, { status: 503 })
  return saveClientProfile(db, { businessId: auth.businessId, actorId: auth.userId, isOwner: auth.isOwner, contactId: id, version, profile, contact })
}
