import { NextResponse } from 'next/server'
import { requireAnyPermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export async function GET(request: Request) {
  const auth = await requireAnyPermission(['clients', 'listings', 'viewings', 'schedule'], 'view')
  if (isDenied(auth)) return auth.response
  const query = new URL(request.url).searchParams.get('q')?.trim() ?? ''
  if (query.length < 2 || query.length > 100) return NextResponse.json({ results: [] })
  const db = createServiceClient()
  if (!db) return NextResponse.json({ error: 'Record search unavailable.' }, { status: 503 })
  const { data, error } = await db.rpc('crm_search_records', {
    p_business: auth.businessId, p_user: auth.userId, p_query: query,
  })
  if (error) return NextResponse.json({ error: 'Could not search records.' }, { status: 503 })
  return NextResponse.json({ results: data ?? [] })
}
