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

  const members = await Promise.all((data || []).map(async (member: any) => {
    const { data: userData } = await supabase.auth.admin.getUserById(member.user_id)
    const user = userData?.user
    const name = (user?.user_metadata?.full_name || user?.user_metadata?.name || user?.email || 'Team member') as string
    return { user_id: member.user_id, role: member.role, joined_at: member.joined_at, email: user?.email || null, full_name: name }
  }))

  return NextResponse.json({ members, can_manage: canManageTeam(auth.role), current_user_id: auth.userId, current_role: auth.role })
}
