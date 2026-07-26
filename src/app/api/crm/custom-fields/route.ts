/**
 * GET /api/crm/custom-fields → the business's custom contact fields.
 *
 * Used by the automation builder's "Update contact field" step so a rule can
 * write into the same custom fields the inbox sidebar shows.
 */

import { NextResponse } from 'next/server'
import { getAuthedBusiness } from '@/lib/whatsapp/auth'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const auth = await getAuthedBusiness()
  if (!auth) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const { data, error } = await supabase
    .from('custom_fields')
    .select('id, name, field_type, options')
    .eq('business_id', auth.businessId)
    .order('name')

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ custom_fields: data || [] })
}
