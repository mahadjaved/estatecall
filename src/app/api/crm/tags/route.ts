/**
 * GET  /api/crm/tags  → all tags for the business
 * POST /api/crm/tags  → create a tag
 *
 * Tags are the shared labelling primitive for the inbox and the CRM
 * (ported from wacrm, adapted to business_id tenancy).
 */

import { NextRequest, NextResponse } from 'next/server'
import { requireAnyPermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const DEFAULT_COLOR = '#25D366'
const HEX = /^#[0-9a-fA-F]{6}$/

export async function GET() {
  const auth = await requireAnyPermission(['whatsapp', 'clients', 'settings'], 'view')
  if (isDenied(auth)) return auth.response

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data, error } = await supabase
    .from('tags')
    .select('*')
    .eq('business_id', auth.businessId)
    .order('name')

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ tags: data || [] })
}

export async function POST(request: NextRequest) {
  const auth = await requireAnyPermission(['whatsapp', 'clients', 'settings'], 'full')
  if (isDenied(auth)) return auth.response

  let body: { name?: string; color?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const name = (body.name || '').trim()
  if (!name) return NextResponse.json({ error: 'Tag name is required' }, { status: 400 })
  if (name.length > 40) return NextResponse.json({ error: 'Tag name is too long' }, { status: 400 })

  const color = HEX.test(body.color || '') ? body.color : DEFAULT_COLOR

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data, error } = await supabase
    .from('tags')
    .insert({ business_id: auth.businessId, name, color })
    .select('*')
    .single()

  if (error) {
    // Unique (business_id, name) — return the existing tag instead of erroring.
    const { data: existing } = await supabase
      .from('tags')
      .select('*')
      .eq('business_id', auth.businessId)
      .eq('name', name)
      .maybeSingle()
    if (existing) return NextResponse.json({ tag: existing })
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ tag: data }, { status: 201 })
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAnyPermission(['whatsapp', 'clients', 'settings'], 'full')
  if (isDenied(auth)) return auth.response

  const id = request.nextUrl.searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { error } = await supabase.from('tags').delete().eq('id', id).eq('business_id', auth.businessId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ success: true })
}
