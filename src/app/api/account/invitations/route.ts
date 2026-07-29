/**
 * /api/account/invitations
 *
 *   GET  — list outstanding (un-redeemed, non-expired) invite links.
 *   POST — mint a new invite link.
 *
 * Both owner-only. The plaintext token is returned exactly once, in the POST
 * response: only its SHA-256 hash is persisted, so a lost link can never be
 * resurfaced — it has to be revoked and re-issued.
 */

import { NextResponse } from 'next/server'
import { requireOwner, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import {
  MAX_INVITE_LABEL_LENGTH,
  clampExpiryDays,
  generateInviteToken,
  inviteExpiresAt,
  inviteUrl,
  parseInvitePermissions,
  resolveInviteBaseUrl,
} from '@/lib/invitations'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const auth = await requireOwner()
  if (isDenied(auth)) return auth.response

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data, error } = await supabase
    .from('business_invitations')
    .select('id, permissions, label, created_at, expires_at, created_by')
    .eq('business_id', auth.businessId)
    .is('accepted_at', null)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ invitations: data || [] })
}

export async function POST(request: Request) {
  const auth = await requireOwner()
  if (isDenied(auth)) return auth.response

  const body = (await request.json().catch(() => null)) as
    | { permissions?: unknown; label?: unknown; expiresInDays?: unknown }
    | null

  const permissions = parseInvitePermissions(body?.permissions)
  if (!permissions) {
    return NextResponse.json({ error: 'permissions must be a valid page access object.' }, { status: 400 })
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
      role: 'agent',
      permissions,
      label,
      created_by: auth.userId,
      expires_at: inviteExpiresAt(expiresInDays),
    })
    .select('id, permissions, label, created_at, expires_at')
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
