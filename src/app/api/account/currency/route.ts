/**
 * GET   /api/account/currency → the business's default currency
 * PATCH /api/account/currency → change it (admin+)
 *
 * Backend for Settings → Deals & currency. One column,
 * `businesses.default_currency` (migration
 * `supabase/migrations/add_default_currency.sql`), following the exact
 * pattern wacrm uses for `accounts.default_currency`: a single account-wide
 * preference that seeds new listings/deals and formats aggregated totals,
 * admin-gated because it changes how money displays for the whole team.
 */

import { NextRequest, NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { requireRole, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { isCurrencyCode, DEFAULT_CURRENCY } from '@/lib/currency'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data, error } = await supabase
    .from('businesses')
    .select('default_currency')
    .eq('id', auth.businessId)
    .maybeSingle()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ default_currency: data?.default_currency || DEFAULT_CURRENCY })
}

export async function PATCH(request: NextRequest) {
  const auth = await requireRole('admin')
  if (isDenied(auth)) return auth.response

  let body: { default_currency?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const code = (body.default_currency || '').trim().toUpperCase()
  if (!isCurrencyCode(code)) {
    return NextResponse.json({ error: 'default_currency must be a 3-letter ISO code' }, { status: 400 })
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data, error } = await supabase
    .from('businesses')
    .update({ default_currency: code })
    .eq('id', auth.businessId)
    .select('default_currency')
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ default_currency: data.default_currency })
}
