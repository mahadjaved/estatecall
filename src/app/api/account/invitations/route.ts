/**
 * /api/account/invitations
 *
 *   GET  — list outstanding (un-redeemed, non-expired) invite links.
 *   POST — mint a new invite link.
 *
 * Both admin+. The plaintext token is returned exactly once, in the POST
 * response: only its SHA-256 hash is persisted, so a lost link can never be
 * resurfaced — it has to be revoked and re-issued.
 */

import { NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { canManageTeam } from '@/lib/business/access'
import {
  MAX_INVITE_LABEL_LENGTH,
  clampExpiryDays,
  generateInviteToken,
  inviteExpiresAt,
  inviteUrl,
  isInvitableRole,
  resolveInviteBaseUrl,
} from '@/lib/invitations'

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
    .select('id, role, label, created_at, expires_at, created_by')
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
  if (!canManageTeam(auth.role)) {
    return NextResponse.json({ error: 'Only owners and admins can invite members' }, { status: 403 })
  }

  const body = (await request.json().catch(() => null)) as
    | { role?: unknown; label?: unknown; expiresInDays?: unknown }
    | null

  const role = body?.role ?? 'agent'
  if (!isInvitableRole(role)) {
    return NextResponse.json({ error: "role must be one of 'admin', 'agent', or 'viewer'" }, { status: 400 })
  }

  let label: string | null = null
  if (typeof body?.label === 'string') {
    const trimmed = body.label.trim()
    if (trimmed.length > MAX_INVITE_LABEL_LENGTH) {
      return NextResponse.json(
        { error: `Label must be ${MAX_INVITE_LABEL_LENGTH} characters or fewer` },
        { status: 400 }
      )
    }
    label = trimmed || null
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const expiresInDays = clampExpiryDays(body?.expiresInDays)
  const { token, hash } = generateInviteToken()

  const { data, error } = await supabase
    .from('business_invitations')
    .insert({
      business_id: auth.businessId,
      token_hash: hash,
      role,
      label,
      created_by: auth.userId,
      expires_at: inviteExpiresAt(expiresInDays),
    })
    .select('id, role, label, created_at, expires_at')
    .single()

  if (error || !data) {
    console.error('[POST /api/account/invitations] insert failed:', error)
    return NextResponse.json({ error: error?.message || 'Could not create invitation' }, { status: 500 })
  }

  return NextResponse.json(
    {
      invitation: data,
      token,
      url: inviteUrl(token, resolveInviteBaseUrl(request)),
      expiresInDays,
    },
    { status: 201 }
  )
}
