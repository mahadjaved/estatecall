/**
 * PATCH  /api/account/members/[userId] — change a teammate's role.
 * DELETE /api/account/members/[userId] — remove a teammate, or leave yourself.
 *
 * The owner row is immutable here: ownership moves only through
 * /api/account/transfer-ownership.
 */

import { NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { canManageTeam } from '@/lib/business/access'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ASSIGNABLE_ROLES = ['admin', 'agent', 'viewer']

export async function PATCH(request: Request, context: { params: Promise<{ userId: string }> }) {
  const { userId } = await context.params
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!canManageTeam(auth.role)) {
    return NextResponse.json({ error: 'Only owners and admins can manage members' }, { status: 403 })
  }
  if (userId === auth.userId) {
    return NextResponse.json({ error: 'You cannot change your own role' }, { status: 400 })
  }

  const body = (await request.json().catch(() => null)) as { role?: string } | null
  if (!body?.role || !ASSIGNABLE_ROLES.includes(body.role)) {
    return NextResponse.json({ error: "role must be one of 'admin', 'agent', or 'viewer'" }, { status: 400 })
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data: target } = await supabase
    .from('business_members')
    .select('role')
    .eq('business_id', auth.businessId)
    .eq('user_id', userId)
    .maybeSingle()

  if (!target) return NextResponse.json({ error: 'Member not found' }, { status: 404 })
  if ((target as any).role === 'owner') {
    return NextResponse.json({ error: 'Transfer ownership to change the owner role' }, { status: 400 })
  }
  // An admin may not touch another admin; only the owner can.
  if ((target as any).role === 'admin' && auth.role !== 'owner') {
    return NextResponse.json({ error: 'Only the owner can change another admin’s role' }, { status: 403 })
  }

  const { error } = await supabase
    .from('business_members')
    .update({ role: body.role })
    .eq('business_id', auth.businessId)
    .eq('user_id', userId)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, role: body.role })
}

export async function DELETE(_request: Request, context: { params: Promise<{ userId: string }> }) {
  const { userId } = await context.params
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const isSelf = userId === auth.userId
  // Anyone may remove themselves (leave); removing others needs admin+.
  if (!isSelf && !canManageTeam(auth.role)) {
    return NextResponse.json({ error: 'Only owners and admins can remove members' }, { status: 403 })
  }
  if (isSelf && auth.role === 'owner') {
    return NextResponse.json({ error: 'Transfer ownership before leaving this workspace' }, { status: 400 })
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data: target } = await supabase
    .from('business_members')
    .select('role')
    .eq('business_id', auth.businessId)
    .eq('user_id', userId)
    .maybeSingle()

  if (!target) return NextResponse.json({ error: 'Member not found' }, { status: 404 })
  if ((target as any).role === 'owner') {
    return NextResponse.json({ error: 'The owner cannot be removed' }, { status: 400 })
  }
  if ((target as any).role === 'admin' && !isSelf && auth.role !== 'owner') {
    return NextResponse.json({ error: 'Only the owner can remove another admin' }, { status: 403 })
  }

  const { error } = await supabase
    .from('business_members')
    .delete()
    .eq('business_id', auth.businessId)
    .eq('user_id', userId)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, left: isSelf })
}
