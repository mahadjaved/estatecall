import { NextResponse } from 'next/server'
import { isDenied, requirePermission } from '@/lib/business/require-role'
import { clientCreateSchema } from '@/lib/crm/clients'
import { resolveClient } from '@/lib/crm/identity'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export async function POST(request: Request) {
  const auth = await requirePermission('clients', 'full')
  if (isDenied(auth)) return auth.response
  const data = clientCreateSchema.safeParse(await request.json().catch(() => null))
  if (!data.success) return NextResponse.json({ error: 'Enter valid client details.' }, { status: 400 })
  const db = createServiceClient()
  if (!db) return NextResponse.json({ error: 'Client service unavailable.' }, { status: 503 })
  const { requestId, ...profile } = data.data
  try {
    const client = await resolveClient(db, { businessId: auth.businessId, source: 'manual', eventId: requestId, profile, actorId: auth.userId })
    return NextResponse.json({ id: client.lead_id, reviewId: client.review_id }, { status: client.created ? 201 : 200 })
  } catch {
    return NextResponse.json({ error: 'Could not confirm the save. Try again with the same details.' }, { status: 503 })
  }
}
