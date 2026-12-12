import type { SupabaseClient } from '@supabase/supabase-js'

export const sessionKeyPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i

type InquirySource = 'manual' | 'website' | 'whatsapp'
type Claim = Partial<Record<'name' | 'email' | 'phone' | 'source' | 'notes', unknown>>

export async function resolveClient(db: SupabaseClient, input: {
  businessId: string
  source: InquirySource
  eventId: string
  profile?: Claim
  contactId?: string
  sessionId?: string
  listingId?: string
  trustedPhone?: boolean
  actorId?: string
}) {
  const profile: Record<string, string> = {}
  for (const [field, max] of Object.entries({ name: 200, email: 254, phone: 80, source: 100, notes: 4000 })) {
    const value = input.profile?.[field as keyof Claim]
    if (typeof value === 'string' && value.trim()) profile[field] = value.trim().slice(0, max)
  }
  const { data, error } = await db.rpc('crm_resolve_client', {
    p_business: input.businessId, p_source: input.source, p_event: input.eventId,
    p_profile: profile, p_contact: input.contactId, p_session: input.sessionId,
    p_listing: input.listingId, p_actor: input.actorId, p_trust_phone: input.trustedPhone,
  })
  if (error || !data?.lead_id) throw new Error(error?.code || 'inquiry_save_failed')
  return data as { lead_id: string; inquiry_id: string; review_id: string | null; created: boolean }
}
