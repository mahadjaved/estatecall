/**
 * PATCH  /api/account/members/[userId] — owner updates page permissions.
 * DELETE /api/account/members/[userId] — owner removes an agent, or an agent leaves.
 * The owner row is immutable; ownership moves through the dedicated endpoint.
 */

import { NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { requireOwner, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { parseInvitePermissions } from '@/lib/invitations'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function PATCH(request: Request, context: { params: Promise<{ userId: string }> }) {
  const { userId } = await context.params
  const auth = await requireOwner()
  if (isDenied(auth)) return auth.response
  if (userId === auth.userId) {
    return NextResponse.json({ error: 'The owner always has Full Access.' }, { status: 400 })
  }

  const body = (await request.json().catch(() => null)) as { permissions?: unknown; is_active?: unknown } | null
  const permissions = parseInvitePermissions(body?.permissions)
  if (!permissions) {
    return NextResponse.json({ error: 'permissions must be a valid page access object.' }, { status: 400 })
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
    return NextResponse.json({ error: 'The owner permissions cannot be restricted.' }, { status: 400 })
  }

  const { error } = await supabase
    .from('business_members')
    .update({
      role: 'agent',
      permissions,
      ...(typeof body?.is_active === 'boolean' ? { is_active: body.is_active } : {}),
    })
    .eq('business_id', auth.businessId)
    .eq('user_id', userId)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, permissions })
}

export async function DELETE(_request: Request, context: { params: Promise<{ userId: string }> }) {
  const { userId } = await context.params
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const isSelf = userId === auth.userId
  // Anyone may leave; only the workspace owner may remove someone else.
  if (!isSelf && !auth.isOwner) {
    return NextResponse.json({ error: 'Only the workspace owner can remove Sales Agents' }, { status: 403 })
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

  const { error } = await supabase
    .from('business_members')
    .delete()
    .eq('business_id', auth.businessId)
    .eq('user_id', userId)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, left: isSelf })
}
