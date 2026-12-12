import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'

const nullableText = (max: number) => z.string().trim().max(max).transform((value) => value || null).nullable()
const email = nullableText(254).refine((value) => value === null || z.string().email().safeParse(value).success, 'Enter a valid email')

export const clientProfileFields = {
  name: z.string().trim().min(1).max(200),
  email,
  phone: nullableText(80),
  notes: nullableText(4000),
}

export const clientCreateSchema = z.object({
  ...clientProfileFields,
  email: email.optional(), phone: clientProfileFields.phone.optional(), notes: clientProfileFields.notes.optional(),
  source: nullableText(100).optional(),
  requestId: z.string().uuid(),
}).strict()

export const clientPatchSchema = z.object(clientProfileFields).partial().strict()
export const versionSchema = z.number().int().positive().optional()

export async function saveClientProfile(db: SupabaseClient, input: {
  businessId: string
  actorId: string
  isOwner: boolean
  leadId?: string
  contactId?: string
  version?: number
  profile: Record<string, unknown>
  contact?: Record<string, unknown>
}) {
  const { data, error } = await db.rpc('crm_save_client_profile', {
    p_business: input.businessId, p_actor: input.actorId, p_owner: input.isOwner,
    p_lead: input.leadId ?? null, p_contact: input.contactId ?? null,
    p_version: input.version ?? null, p_patch: input.profile,
    p_contact_patch: input.contact ?? {},
  })
  if (error) {
    const status = error.code === 'P0002' ? 404 : error.code === '22023' ? 400 : 503
    return NextResponse.json({ error: status === 404 ? 'Client or conversation unavailable' : 'Could not save client details' }, { status })
  }
  if (data?.conflict) {
    return NextResponse.json({
      error: data.conflict === 'stale_profile'
        ? 'This profile changed. Reload it before editing again.'
        : 'These details match another client. The owner can check them in Identity reviews.',
      reviewId: data.review_id,
    }, { status: 409 })
  }
  if (input.contactId) {
    const lead = data?.lead
    return NextResponse.json({
      contact: data?.contact,
      lead: lead?.id ? { id: lead.id, name: lead.name, email: lead.email, source: lead.source, version: lead.version } : null,
    })
  }
  return NextResponse.json(data)
}
