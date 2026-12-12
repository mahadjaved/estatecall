import { NextResponse } from 'next/server'
import { z } from 'zod'
import { isDenied, requireAnyPermission } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'

const querySchema = z.object({
  start: z.string().datetime({ offset: true }),
  zone: z.string().min(1).max(100),
  minutes: z.coerce.number().int().refine((n) => [15,30,45,60,90,120].includes(n)),
})

export async function GET(request: Request) {
  const auth = await requireAnyPermission(['viewings', 'schedule', 'whatsapp'], 'full')
  if (isDenied(auth)) return auth.response
  const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams))
  if (!query.success) return NextResponse.json({ error: 'Supply an explicit start, time zone and duration.' }, { status: 400 })
  const db = createServiceClient()
  if (!db) return NextResponse.json({ error: 'Availability temporarily unavailable.' }, { status: 503 })
  const { start, zone, minutes } = query.data
  const { error: invalid } = await db.rpc('crm_booking_check_time', {
    p_business: auth.businessId, p_start: start, p_zone: zone, p_duration: minutes,
  })
  if (invalid) return NextResponse.json({ error: 'Could not check this time.' }, { status: invalid.code.startsWith('22') ? 400 : 503 })
  const { data, error } = await db.rpc('crm_booking_has_conflict', {
    p_business: auth.businessId, p_id: null, p_person: auth.userId, p_listing: null,
    p_start: start, p_end: new Date(Date.parse(start) + minutes * 60_000).toISOString(),
  })
  if (error) return NextResponse.json({ error: 'Availability temporarily unavailable.' }, { status: 503 })
  return NextResponse.json({ available: data === false }, { headers: { 'Cache-Control': 'no-store' } })
}
