import { NextResponse } from 'next/server'
import { z } from 'zod'
import { isDenied, requireOwner } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'

const pageSize = 25

export async function GET(request: Request) {
  const auth = await requireOwner()
  if (isDenied(auth)) return auth.response
  const db = createServiceClient()
  if (!db) return NextResponse.json({ error: 'Identity review unavailable.' }, { status: 503 })
  const params = new URL(request.url).searchParams
  const offset = Number(params.get('offset') ?? 0)
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100_000) {
    return NextResponse.json({ error: 'Invalid page.' }, { status: 400 })
  }
  const { data, error } = await db.from('crm_identity_reviews')
    .select('id, legacy_kind, legacy_id, candidate_ids, reason, created_at, inquiry:crm_inquiries(lead_id, source, external_event_id, claimed_profile)')
    .eq('business_id', auth.businessId).eq('status', 'open')
    .order('created_at', { ascending: false }).order('id', { ascending: false })
    .range(offset, offset + pageSize)
  if (error) return NextResponse.json({ error: 'Could not load identity reviews.' }, { status: 503 })

  const rows = (data ?? []).slice(0, pageSize)
  const ids = (kind: string) => rows.filter((row) => row.legacy_kind === kind).map((row) => row.legacy_id)
  const candidateIds = [...new Set(rows.flatMap((row) => row.candidate_ids))]
  const [viewings, transcripts, candidates] = await Promise.all([
    ids('viewing').length
      ? db.from('appointments').select('id, lead_name, lead_email, scheduled_at').eq('business_id', auth.businessId).in('id', ids('viewing'))
      : { data: [], error: null },
    ids('transcript').length
      ? db.from('chat_logs').select('id, visitor_name, visitor_email, created_at').eq('business_id', auth.businessId).in('id', ids('transcript'))
      : { data: [], error: null },
    candidateIds.length
      ? db.from('leads').select('id, name, email, phone').eq('business_id', auth.businessId).in('id', candidateIds)
      : { data: [], error: null },
  ])
  if (viewings.error || transcripts.error || candidates.error) {
    return NextResponse.json({ error: 'Could not load review context.' }, { status: 503 })
  }
  return NextResponse.json({
    reviews: rows.map((row) => {
      const inquiry = Array.isArray(row.inquiry) ? row.inquiry[0] : row.inquiry
      return {
        id: row.id, kind: row.legacy_kind || inquiry?.source, reason: row.reason,
        canLink: !inquiry?.external_event_id?.startsWith('profile:'),
        claimed: inquiry?.claimed_profile,
        legacy: [...(viewings.data ?? []), ...(transcripts.data ?? [])].find((record) => record.id === row.legacy_id),
        candidates: (candidates.data ?? []).filter((candidate) => row.candidate_ids.includes(candidate.id)),
      }
    }),
    next: data.length > pageSize ? offset + pageSize : null,
  })
}

const resolution = z.object({ reviewId: z.string().uuid(), clientId: z.string().uuid().nullable() }).strict()

export async function PATCH(request: Request) {
  const auth = await requireOwner()
  if (isDenied(auth)) return auth.response
  const parsed = resolution.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Choose a client or keep the records separate.' }, { status: 400 })
  const db = createServiceClient()
  if (!db) return NextResponse.json({ error: 'Identity review unavailable.' }, { status: 503 })
  const { data, error } = await db.rpc('crm_review_identity', {
    p_business: auth.businessId, p_review: parsed.data.reviewId, p_actor: auth.userId, p_lead: parsed.data.clientId,
  })
  if (error || data !== true) return NextResponse.json({ error: 'This review could not be saved. Reload and try again.' }, { status: 409 })
  return NextResponse.json({ ok: true })
}
