/**
 * GET /api/ai/agents
 * Returns the active (or all) AI agents belonging to the signed-in business.
 * Used by selectors in the website builder, WhatsApp settings, listing editor, etc.
 */

import { NextResponse } from 'next/server'
import { requireAnyPermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const auth = await requireAnyPermission(['ai_agent', 'website', 'listings', 'whatsapp'], 'view')
  if (isDenied(auth)) return auth.response

  const { searchParams } = new URL(request.url)
  const includeInactive = searchParams.get('all') === '1'

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  let q = supabase
    .from('agents')
    .select('id, name, description, is_active, system_prompt, created_at')
    .eq('business_id', auth.businessId)
    .order('name')

  if (!includeInactive) q = q.eq('is_active', true)

  const { data, error } = await q
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ agents: data || [] })
}
