import { NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { canManageTeam } from '@/lib/business/access'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function PATCH(request: Request, context: { params: Promise<{ userId: string }> }) {
  const { userId } = await context.params
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!canManageTeam(auth.role)) return NextResponse.json({ error: 'Only admins can manage members' }, { status: 403 })
  if (userId === auth.userId) return NextResponse.json({ error: 'You cannot change your own role' }, { status: 400 })

  const body = await request.json().catch(() => null) as { role?: string } | null
  if (!body?.role || !['admin', 'agent', 'viewer'].includes(body.role)) return NextResponse.json({ error: 'Invalid role' }, { status: 400 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data: target } = await supabase.from('business_members').select('role').eq('business_id', auth.businessId).eq('user_id', userId).maybeSingle()
  if (!target) return NextResponse.json({ error: 'Member not found' }, { status: 404 })
  if ((target as any).role === 'owner') return NextResponse.json({ error: 'Owner role cannot be changed' }, { status: 400 })

  const { error } = await supabase.from('business_members').update({ role: body.role }).eq('business_id', auth.businessId).eq('user_id', userId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export async function DELETE(_request: Request, context: { params: Promise<{ userId: string }> }) {
  const { userId } = await context.params
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!canManageTeam(auth.role)) return NextResponse.json({ error: 'Only admins can manage members' }, { status: 403 })
  if (userId === auth.userId) return NextResponse.json({ error: 'You cannot remove yourself' }, { status: 400 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
  const { data: target } = await supabase.from('business_members').select('role').eq('business_id', auth.businessId).eq('user_id', userId).maybeSingle()
  if (!target) return NextResponse.json({ error: 'Member not found' }, { status: 404 })
  if ((target as any).role === 'owner') return NextResponse.json({ error: 'Owner cannot be removed' }, { status: 400 })

  const { error } = await supabase.from('business_members').delete().eq('business_id', auth.businessId).eq('user_id', userId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
