import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { hashInviteToken } from '@/lib/invitations'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(_request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params
  const client = await createClient()
  if (!client) return NextResponse.json({ error: 'Authentication is not configured' }, { status: 503 })
  const { data: { user } } = await client.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in before accepting this invitation' }, { status: 401 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data: invite, error } = await supabase
    .from('business_invitations')
    .select('id, business_id, permissions, expires_at, accepted_at')
    .eq('token_hash', hashInviteToken(token))
    .maybeSingle()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!invite) return NextResponse.json({ error: 'Invite not found' }, { status: 404 })
  if ((invite as any).accepted_at) return NextResponse.json({ error: 'Invite already used' }, { status: 409 })
  if (new Date((invite as any).expires_at).getTime() < Date.now()) return NextResponse.json({ error: 'Invite expired' }, { status: 410 })

  const { error: memberError } = await supabase.from('business_members').upsert({
    business_id: (invite as any).business_id,
    user_id: user.id,
    role: 'agent',
    permissions: (invite as any).permissions || {},
    joined_at: new Date().toISOString(),
  }, { onConflict: 'business_id,user_id' })
  if (memberError) return NextResponse.json({ error: memberError.message }, { status: 500 })

  await supabase
    .from('business_invitations')
    .update({ accepted_at: new Date().toISOString(), accepted_by: user.id })
    .eq('id', (invite as any).id)

  return NextResponse.json({ ok: true, permissions: (invite as any).permissions || {} })
}
