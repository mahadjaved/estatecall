import { NextResponse } from 'next/server'
import { z } from 'zod'
import { flowAccess, readQueue } from '@/lib/crm/flow-mode/server'
import { queueKinds, queueFilters, validDay, type WorkItem } from '@/lib/crm/flow-mode/queue'

export async function GET(request: Request) {
  const scope = await flowAccess()
  if ('response' in scope) return scope.response
  const params = new URL(request.url).searchParams
  const start = params.get('start') ?? ''
  const end = params.get('end') ?? ''
  const filter = z.enum(queueFilters).safeParse(params.get('filter') ?? 'all')
  const offset = Number(params.get('offset') ?? 0)
  if (!validDay(start, end) || !filter.success || !Number.isInteger(offset) || offset < 0 || offset > 10000) {
    return NextResponse.json({ error: 'Invalid queue filters.' }, { status: 400 })
  }
  const query = readQueue(scope.db, scope.auth, start, end)
  if (filter.data !== 'all') query.in('kind', queueKinds[filter.data])
  const { data, error } = await query.order('pinned', { ascending: false }).order('priority').order('work_at').order('item_key').range(offset, offset + 20)
  if (error) return NextResponse.json({ error: 'Could not load the work queue. Try again.' }, { status: 503 })
  const rows = (data ?? []) as WorkItem[]
  return NextResponse.json({ items: rows.slice(0, 20), next: rows.length > 20 ? offset + 20 : null })
}

const pin = z.object({ start: z.string(), end: z.string(), key: z.string().min(1).max(80), pinned: z.boolean() }).strict()

export async function PATCH(request: Request) {
  const scope = await flowAccess()
  if ('response' in scope) return scope.response
  const input = pin.safeParse(await request.json().catch(() => null))
  if (!input.success || !validDay(input.data.start, input.data.end)) {
    return NextResponse.json({ error: 'Invalid work pin.' }, { status: 400 })
  }
  const { start, end, key, pinned } = input.data
  const { error } = await scope.db.rpc('crm_set_work_pin', {
    p_business: scope.auth.businessId, p_user: scope.auth.userId,
    p_start: start, p_end: end, p_key: key, p_pinned: pinned,
  })
  if (error?.code === 'P0002') return NextResponse.json({ error: 'This item is no longer available.' }, { status: 404 })
  if (error) return NextResponse.json({ error: 'Could not save the pin.' }, { status: 503 })
  return NextResponse.json({ pinned })
}
