import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { hashInviteToken } from '@/lib/invitations'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params
  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ ok: false, reason: 'server_error' })

  const { data, error } = await supabase
    .from('business_invitations')
    .select('permissions, expires_at, accepted_at, businesses(name)')
    .eq('token_hash', hashInviteToken(token))
    .maybeSingle()

  if (error) return NextResponse.json({ ok: false, reason: 'server_error' })
  if (!data) return NextResponse.json({ ok: false, reason: 'not_found' })
  if ((data as any).accepted_at) return NextResponse.json({ ok: false, reason: 'used' })
  if (new Date((data as any).expires_at).getTime() < Date.now()) return NextResponse.json({ ok: false, reason: 'expired' })

  const business = Array.isArray((data as any).businesses) ? (data as any).businesses[0] : (data as any).businesses
  return NextResponse.json({
    ok: true,
    business_name: business?.name || 'Workspace',
    permissions: (data as any).permissions || {},
    expires_at: (data as any).expires_at,
  })
}
