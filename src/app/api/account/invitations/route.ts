import { NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { canManageTeam } from '@/lib/business/access'
import { generateInviteToken, inviteExpiresAt, inviteUrl } from '@/lib/invitations'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!canManageTeam(auth.role)) return NextResponse.json({ invitations: [] })
  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })
  const { data, error } = await supabase
    .from('business_invitations')
    .select('id, role, label, created_at, expires_at')
    .eq('business_id', auth.businessId)
    .is('accepted_at', null)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ invitations: data || [] })
}

export async function POST(request: Request) {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!canManageTeam(auth.role)) return NextResponse.json({ error: 'Only admins can invite members' }, { status: 403 })

  const body = await request.json().catch(() => null) as { role?: string; label?: string; expiresInDays?: number } | null
  const role = body?.role || 'agent'
  if (!['admin', 'agent', 'viewer'].includes(role)) return NextResponse.json({ error: 'Invalid role' }, { status: 400 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const token = generateInviteToken()
  const expiresAt = inviteExpiresAt(body?.expiresInDays || 7)
  const { data, error } = await supabase
    .from('business_invitations')
    .insert({ business_id: auth.businessId, token_hash: token.hash, role, label: body?.label || null, created_by: auth.userId, expires_at: expiresAt })
    .select('id, role, label, created_at, expires_at')
    .single()

  if (error || !data) return NextResponse.json({ error: error?.message || 'Could not create invitation' }, { status: 500 })
  const origin = process.env.NEXT_PUBLIC_APP_URL || process.env.VERCEL_URL || 'http://localhost:3000'
  const baseUrl = origin.startsWith('http') ? origin : `https://${origin}`
  return NextResponse.json({ invitation: data, token: token.token, url: inviteUrl(token.token, baseUrl) }, { status: 201 })
}
