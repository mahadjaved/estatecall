/**
 * POST /api/account/transfer-ownership
 *
 * Owner only. Promotes a member to `owner`, returns the current owner to
 * a Sales Agent with Full Access, and repoints `businesses.user_id` at the new owner.
 *
 * This is deliberately a separate endpoint rather than a role PATCH: the
 * operation demotes the caller as a side effect, so it should never be
 * reachable by mis-clicking a role dropdown.
 */

import { NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { FULL_PERMISSIONS } from '@/lib/permissions'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function looksLikeUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

export async function POST(request: Request) {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (auth.role !== 'owner') {
    return NextResponse.json({ error: 'Only the current owner can transfer ownership' }, { status: 403 })
  }

  const body = (await request.json().catch(() => null)) as { userId?: unknown } | null
  if (!looksLikeUuid(body?.userId)) {
    return NextResponse.json({ error: 'A valid userId is required' }, { status: 400 })
  }
  const targetId = body!.userId as string
  if (targetId === auth.userId) {
    return NextResponse.json({ error: 'You already own this workspace' }, { status: 400 })
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data: target } = await supabase
    .from('business_members')
    .select('user_id')
    .eq('business_id', auth.businessId)
    .eq('user_id', targetId)
    .maybeSingle()

  if (!target) return NextResponse.json({ error: 'That user is not a member of this workspace' }, { status: 404 })

  // Promote first: if a later step fails we end up with two owners, which is
  // recoverable. Demoting first could leave the workspace with none.
  const { error: promoteError } = await supabase
    .from('business_members')
    .update({ role: 'owner' })
    .eq('business_id', auth.businessId)
    .eq('user_id', targetId)
  if (promoteError) return NextResponse.json({ error: promoteError.message }, { status: 500 })

  const { error: businessError } = await supabase
    .from('businesses')
    .update({ user_id: targetId })
    .eq('id', auth.businessId)
  if (businessError) {
    // Roll the promotion back so we don't leave a half-applied transfer.
    await supabase
      .from('business_members')
      .update({ role: 'agent', permissions: FULL_PERMISSIONS })
      .eq('business_id', auth.businessId)
      .eq('user_id', targetId)
    return NextResponse.json({ error: businessError.message }, { status: 500 })
  }

  const { error: demoteError } = await supabase
    .from('business_members')
    .update({ role: 'agent', permissions: FULL_PERMISSIONS })
    .eq('business_id', auth.businessId)
    .eq('user_id', auth.userId)
  if (demoteError) return NextResponse.json({ error: demoteError.message }, { status: 500 })

  return NextResponse.json({ ok: true, new_owner_id: targetId })
}
