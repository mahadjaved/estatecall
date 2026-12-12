import { createHash, randomBytes } from 'node:crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { isDenied, requireAnyPermission } from '@/lib/business/require-role'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/whatsapp/supabase'

type Context = { params: Promise<{ id: string }> }

async function changeAccess({ params }: Context, revoke: boolean) {
  const auth = await requireAnyPermission(['viewings', 'schedule'], 'full')
  if (isDenied(auth)) return auth.response
  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'Viewing unavailable.' }, { status: 404 })
  const reader = await createClient()
  const { data: appointment } = await reader.from('appointments').select('id, assigned_to, created_by')
    .eq('business_id', auth.businessId).eq('id', id).maybeSingle()
  if (!appointment || (!auth.isOwner && appointment.assigned_to !== auth.userId && appointment.created_by !== auth.userId)) {
    return NextResponse.json({ error: 'Viewing unavailable.' }, { status: 404 })
  }
  const db = createServiceClient()
  if (!db) return NextResponse.json({ error: 'Customer access temporarily unavailable.' }, { status: 503 })
  if (revoke) {
    const { error } = await db.from('crm_booking_portal_tokens').update({ revoked_at: new Date().toISOString() })
      .eq('appointment_id', id).is('revoked_at', null)
    return NextResponse.json(error ? { error: 'Could not revoke links.' } : { revoked: true }, { status: error ? 503 : 200 })
  }
  if (process.env.BOOKING_CUSTOMER_PORTAL !== 'true') {
    return NextResponse.json({ error: 'Customer links are disabled for this deployment.' }, { status: 403 })
  }
  const token = randomBytes(32).toString('base64url')
  const expiresAt = new Date(Date.now() + 7 * 86_400_000).toISOString()
  const { error } = await db.from('crm_booking_portal_tokens').insert({
    appointment_id: id, token_hash: createHash('sha256').update(token).digest('hex'), expires_at: expiresAt,
  })
  if (error) return NextResponse.json({ error: 'Could not issue a customer link.' }, { status: 503 })
  return NextResponse.json({ path: '/portal#' + token, expiresAt }, { status: 201, headers: { 'Cache-Control': 'no-store' } })
}

export function POST(_request: Request, context: Context) {
  return changeAccess(context, false)
}

export function DELETE(_request: Request, context: Context) {
  return changeAccess(context, true)
}
