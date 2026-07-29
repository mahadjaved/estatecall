/**
 * GET /api/account/members — owner-only roster used to manage invitations,
 * ownership and page-level Sales Agent permissions.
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

  const { data, error } = await supabase
    .from('business_members')
    .select('user_id, role, permissions, is_active, joined_at')
    .eq('business_id', auth.businessId)
    .order('joined_at', { ascending: true })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const members = await Promise.all(
    (data || []).map(async (member: any) => {
      const { data: userData } = await supabase.auth.admin.getUserById(member.user_id)
      const user = userData?.user
      const meta = (user?.user_metadata || {}) as Record<string, unknown>
      const fullName =
        (typeof meta.full_name === 'string' && meta.full_name) ||
        (typeof meta.name === 'string' && meta.name) ||
        user?.email ||
        'Team member'

      return {
        user_id: member.user_id,
        role: member.role,
        permissions: member.permissions || {},
        is_active: member.is_active !== false,
        joined_at: member.joined_at,
        email: user?.email || null,
        full_name: fullName,
        avatar_url: (typeof meta.avatar_url === 'string' ? meta.avatar_url : null) || null,
        last_sign_in_at: user?.last_sign_in_at || null,
        is_self: member.user_id === auth.userId,
      }
    })
  )

  // Owner first, then admins, agents, viewers — stable and scannable.
  const rank: Record<string, number> = { owner: 0, admin: 1, agent: 2, viewer: 3 }
  members.sort((a, b) => (rank[a.role] ?? 9) - (rank[b.role] ?? 9) || a.full_name.localeCompare(b.full_name))

  return NextResponse.json({
    members,
    can_manage: true,
    is_owner: true,
    current_user_id: auth.userId,
    current_role: auth.role,
  })
}
