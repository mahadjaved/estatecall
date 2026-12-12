import { NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import type { AuthedBusiness } from '@/lib/whatsapp/auth'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { FlowSession, WorkItem } from './queue'

export async function flowAccess() {
  const auth = await requirePermission('overview', 'view')
  if (isDenied(auth)) return auth
  const db = createServiceClient()
  if (!db) return { response: NextResponse.json({ error: 'Work queue unavailable.' }, { status: 503 }) }
  return { auth, db }
}
export function readQueue(db: SupabaseClient, auth: AuthedBusiness, start: string, end: string, count = false) {
  return db.rpc('crm_work_queue', { p_business: auth.businessId, p_user: auth.userId, p_day_start: start, p_day_end: end }, count ? { count: 'exact', head: true } : undefined)
}
export async function flowSnapshot(db: SupabaseClient, auth: AuthedBusiness, id?: string) {
  let query = db.from('crm_flow_sessions').select(
    'id,state,queue_keys,current_key,completed_keys,skipped_keys,deferred_keys,filter_kind,version,day_start,day_end'
  ).eq('business_id', auth.businessId).eq('user_id', auth.userId)
  query = id ? query.eq('id', id) : query.in('state', ['active', 'paused'])
  const { data, error } = await query.maybeSingle()
  if (error) return NextResponse.json({ error: 'Could not load Flow Mode.' }, { status: 503 })
  if (!data) return id
    ? NextResponse.json({ error: 'Flow session unavailable.' }, { status: 404 })
    : NextResponse.json({ session: null, items: [], partial: false })

  const { day_start, day_end, ...session } = data as FlowSession & { day_start: string; day_end: string }
  if (session.state === 'ended' || session.state === 'completed') {
    return NextResponse.json({ session, items: [], partial: false })
  }
  const result = await readQueue(db, auth, day_start, day_end).in('item_key', session.queue_keys)
  return NextResponse.json({
    session, items: (result.data ?? []) as WorkItem[],
    partial: Boolean(result.error),
  })
}
