/**
 * GET   /api/account/brand → the business's brand name
 * PATCH /api/account/brand → change it (admin+)
 *
 * The brand name is used across the dashboard, emails, widgets, and
 * public-facing pages in place of hardcoded product names.
 */

import { NextRequest, NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { requireRole, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data, error } = await supabase
    .from('businesses')
    .select('brand_name, name')
    .eq('id', auth.businessId)
    .maybeSingle()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ brand_name: data?.brand_name || data?.name || '' })
}

export async function PATCH(request: NextRequest) {
  const auth = await requireRole('admin')
  if (isDenied(auth)) return auth.response

  let body: { brand_name?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const brandName = (body.brand_name || '').trim()
  if (!brandName) {
    return NextResponse.json({ error: 'Brand name is required' }, { status: 400 })
  }
  if (brandName.length > 100) {
    return NextResponse.json({ error: 'Brand name must be 100 characters or fewer' }, { status: 400 })
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data, error } = await supabase
    .from('businesses')
    .update({ brand_name: brandName })
    .eq('id', auth.businessId)
    .select('brand_name')
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ brand_name: data.brand_name })
}
