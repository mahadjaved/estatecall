/**
 * GET    /api/account/created-accounts — owner-only list of all created user accounts (verified and unverified).
 * DELETE /api/account/created-accounts?id=... — owner-only delete user account.
 */

import { NextResponse } from 'next/server'
import { requireOwner, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const auth = await requireOwner()
  if (isDenied(auth)) return auth.response

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data, error } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const rawUsers = data?.users || []

  const accounts = rawUsers.map((user: any) => {
    const meta = (user.user_metadata || {}) as Record<string, unknown>
    const fullName =
      (typeof meta.full_name === 'string' && meta.full_name) ||
      (typeof meta.name === 'string' && meta.name) ||
      null

    const isVerified = Boolean(user.email_confirmed_at)

    return {
      id: user.id,
      email: user.email || 'No email',
      full_name: fullName,
      created_at: user.created_at,
      email_confirmed_at: user.email_confirmed_at || null,
      is_verified: isVerified,
      last_sign_in_at: user.last_sign_in_at || null,
      is_self: user.id === auth.userId,
    }
  })

  // Newest accounts first
  accounts.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())

  return NextResponse.json({
    accounts,
    can_delete: true,
    is_owner: true,
    current_user_id: auth.userId,
  })
}

export async function DELETE(request: Request) {
  const url = new URL(request.url)
  const id = url.searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'Account ID is required' }, { status: 400 })

  return deleteAccountById(id)
}

export async function deleteAccountById(id: string) {
  const auth = await requireOwner()
  if (isDenied(auth)) return auth.response

  if (id === auth.userId) {
    return NextResponse.json({ error: 'You cannot delete your own active owner account.' }, { status: 400 })
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  // Clean up any business_members rows first (idempotent)
  await supabase.from('business_members').delete().eq('user_id', id)

  const { error } = await supabase.auth.admin.deleteUser(id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ ok: true, id })
}
