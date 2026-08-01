/**
 * GET  /api/crm/lead-custom-values?lead_ids=a,b,c → stored values for those leads
 * PUT  /api/crm/lead-custom-values                → set one lead/field value
 *
 * Backs the inline-editable custom field columns on the Clients table.
 *
 * Values live in `lead_custom_values` (see add_lead_custom_values.sql). The
 * pre-existing `contact_custom_values` is keyed to `contacts`, which is the
 * WhatsApp CRM's table — the Clients page reads `leads`, so values could not
 * be attached to a client at all before this route existed.
 */

import { NextRequest, NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Cap on ids per request, matching the table's page size with headroom. */
const MAX_LEADS = 200

interface ValueRow {
  lead_id: string
  field_id: string
  value: string | null
}

/**
 * Confirm every id belongs to the caller's business.
 *
 * The service client bypasses RLS, so ownership has to be proven here — the
 * `lead_id` arrives from the browser and cannot be trusted.
 */
async function ownedLeadIds(
  supabase: ReturnType<typeof createServiceClient>,
  businessId: string,
  ids: string[]
): Promise<string[]> {
  if (!supabase || ids.length === 0) return []
  const { data } = await supabase
    .from('leads')
    .select('id')
    .eq('business_id', businessId)
    .in('id', ids)
  return ((data as Array<{ id: string }> | null) || []).map((row) => row.id)
}

export async function GET(request: NextRequest) {
  const auth = await requirePermission('clients', 'view')
  if (isDenied(auth)) return auth.response

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const raw = (request.nextUrl.searchParams.get('lead_ids') || '').trim()
  const ids = raw ? raw.split(',').map((id) => id.trim()).filter(Boolean).slice(0, MAX_LEADS) : []
  if (ids.length === 0) return NextResponse.json({ values: [] })

  const owned = await ownedLeadIds(supabase, auth.businessId, ids)
  if (owned.length === 0) return NextResponse.json({ values: [] })

  const { data, error } = await supabase
    .from('lead_custom_values')
    .select('lead_id, field_id, value')
    .in('lead_id', owned)

  if (error) {
    // The migration may not have been applied yet — degrade to "no values"
    // rather than breaking the whole Clients table.
    console.error('[crm] lead_custom_values read failed:', error.message)
    return NextResponse.json({ values: [], unavailable: true })
  }

  return NextResponse.json({ values: (data as ValueRow[]) || [] })
}

export async function PUT(request: NextRequest) {
  const auth = await requirePermission('clients', 'full')
  if (isDenied(auth)) return auth.response

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  let body: { lead_id?: string; field_id?: string; value?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const leadId = (body.lead_id || '').trim()
  const fieldId = (body.field_id || '').trim()
  if (!leadId || !fieldId) {
    return NextResponse.json({ error: 'lead_id and field_id are required' }, { status: 400 })
  }

  const owned = await ownedLeadIds(supabase, auth.businessId, [leadId])
  if (owned.length === 0) {
    return NextResponse.json({ error: 'Client not found' }, { status: 404 })
  }

  // The field must belong to the same business, or a caller could write a
  // value against another workspace's field definition.
  const { data: field } = await supabase
    .from('custom_fields')
    .select('id')
    .eq('id', fieldId)
    .eq('business_id', auth.businessId)
    .maybeSingle()
  if (!field) return NextResponse.json({ error: 'Field not found' }, { status: 404 })

  const raw = body.value
  const value =
    raw === null || raw === undefined || String(raw).trim() === '' ? null : String(raw).trim()

  // Clearing a value removes the row rather than storing an empty string, so
  // "no value" has exactly one representation.
  if (value === null) {
    const { error } = await supabase
      .from('lead_custom_values')
      .delete()
      .eq('lead_id', leadId)
      .eq('field_id', fieldId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ value: null })
  }

  const { error } = await supabase
    .from('lead_custom_values')
    .upsert({ lead_id: leadId, field_id: fieldId, value }, { onConflict: 'lead_id,field_id' })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ value })
}
