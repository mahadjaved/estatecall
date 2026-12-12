import { NextResponse } from 'next/server'
import { z } from 'zod'
import { isDenied, requireAnyPermission } from '@/lib/business/require-role'
import { staffBooking } from '@/lib/crm/booking/staff'
import { createClient } from '@/lib/supabase/server'

type Context = { params: Promise<{ id: string }> }

export async function GET(_request: Request, { params }: Context) {
  const auth = await requireAnyPermission(['viewings', 'schedule'])
  if (isDenied(auth)) return auth.response
  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'Viewing unavailable.' }, { status: 404 })
  const db = await createClient()
  const { data, error } = await db.from('appointments').select('*')
    .eq('business_id', auth.businessId).eq('id', id).maybeSingle()
  if (error) return NextResponse.json({ error: 'Could not load the viewing.' }, { status: 503 })
  if (!data) return NextResponse.json({ error: 'Viewing unavailable.' }, { status: 404 })
  return NextResponse.json({ appointment: data }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function PATCH(request: Request, { params }: Context) {
  return staffBooking(request, (await params).id)
}
