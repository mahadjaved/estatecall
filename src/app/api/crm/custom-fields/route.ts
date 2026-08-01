/**
 * GET    /api/crm/custom-fields  → all custom contact fields for the business
 * POST   /api/crm/custom-fields  → create a field
 * DELETE /api/crm/custom-fields?id=… → remove a field (and its stored values)
 *
 * Backend for the Settings → Fields & tags → "Custom fields" panel.
 * `custom_fields` / `contact_custom_values` already existed (added in
 * `platform_homepage_and_crm.sql` for the wacrm CRM port) but had no API
 * route and no UI — this was a real gap, not a decorative control.
 */

import { NextRequest, NextResponse } from 'next/server'
import { requirePermission, requireAnyPermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const FIELD_TYPES = ['text', 'number', 'date', 'select', 'boolean'] as const
type FieldType = (typeof FIELD_TYPES)[number]

function isFieldType(value: unknown): value is FieldType {
  return typeof value === 'string' && (FIELD_TYPES as readonly string[]).includes(value)
}

export async function GET() {
  // Reading the catalogue is needed to render the Clients table, so this is
  // gated on `clients` rather than `settings` — an agent who can see clients
  // must be able to see the field definitions. Creating and deleting fields
  // below stays Full Access on `settings`.
  const auth = await requireAnyPermission(['clients', 'settings'], 'view')
  if (isDenied(auth)) return auth.response

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data, error } = await supabase
    .from('custom_fields')
    .select('*')
    .eq('business_id', auth.businessId)
    .order('created_at')

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ fields: data || [] })
}

export async function POST(request: NextRequest) {
  const auth = await requirePermission('settings', 'full')
  if (isDenied(auth)) return auth.response

  let body: { name?: string; field_type?: string; options?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const name = (body.name || '').trim()
  if (!name) return NextResponse.json({ error: 'Field name is required' }, { status: 400 })
  if (name.length > 60) return NextResponse.json({ error: 'Field name is too long' }, { status: 400 })

  const fieldType: FieldType = isFieldType(body.field_type) ? body.field_type : 'text'

  let options: string[] = []
  if (fieldType === 'select') {
    if (!Array.isArray(body.options)) {
      return NextResponse.json({ error: 'Select fields need at least one option' }, { status: 400 })
    }
    options = body.options.map((o) => String(o).trim()).filter(Boolean).slice(0, 50)
    if (options.length === 0) {
      return NextResponse.json({ error: 'Select fields need at least one option' }, { status: 400 })
    }
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data, error } = await supabase
    .from('custom_fields')
    .insert({ business_id: auth.businessId, name, field_type: fieldType, options })
    .select('*')
    .single()

  if (error) {
    if (error.code === '23505') {
      return NextResponse.json({ error: 'A field with that name already exists' }, { status: 409 })
    }
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ field: data }, { status: 201 })
}

export async function DELETE(request: NextRequest) {
  const auth = await requirePermission('settings', 'full')
  if (isDenied(auth)) return auth.response

  const id = request.nextUrl.searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { error } = await supabase
    .from('custom_fields')
    .delete()
    .eq('id', id)
    .eq('business_id', auth.businessId)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ success: true })
}
