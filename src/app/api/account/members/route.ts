/**
 * GET /api/account/members — the team roster for the caller's business.
 *
 * Email visibility: only owners/admins see teammates' email addresses.
 * Agents and viewers get names and roles but `email: null`, so the roster
 * stays useful for assignment without leaking contact details.
 */

import { NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { canManageTeam } from '@/lib/business/access'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data, error } = await supabase
    .from('business_members')
    .select('user_id, role, joined_at')
    .eq('business_id', auth.businessId)
    .order('joined_at', { ascending: true })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const canSeeEmails = canManageTeam(auth.role)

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
        joined_at: member.joined_at,
        // Members always see their own email, regardless of role.
        email: canSeeEmails || member.user_id === auth.userId ? user?.email || null : null,
        full_name: fullName,
        avatar_url: (typeof meta.avatar_url === 'string' ? meta.avatar_url : null) || null,
        last_sign_in_at: canSeeEmails ? user?.last_sign_in_at || null : null,
        is_self: member.user_id === auth.userId,
      }
    })
  )

  // Owner first, then admins, agents, viewers — stable and scannable.
  const rank: Record<string, number> = { owner: 0, admin: 1, agent: 2, viewer: 3 }
  members.sort((a, b) => (rank[a.role] ?? 9) - (rank[b.role] ?? 9) || a.full_name.localeCompare(b.full_name))

  return NextResponse.json({
    members,
    can_manage: canManageTeam(auth.role),
    is_owner: auth.role === 'owner',
    current_user_id: auth.userId,
    current_role: auth.role,
  })
}
