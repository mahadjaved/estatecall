import { z } from 'zod'
import { NextResponse } from 'next/server'
import { flowAccess, flowSnapshot } from '@/lib/crm/flow-mode/server'
import { queueFilters, validDay } from '@/lib/crm/flow-mode/queue'

export async function GET() {
  const scope = await flowAccess()
  if ('response' in scope) return scope.response
  return flowSnapshot(scope.db, scope.auth)
}

const startSession = z.object({
  start: z.string(), end: z.string(), first: z.string().max(80).optional(), filter: z.enum(queueFilters).default('all'),
}).strict()

export async function POST(request: Request) {
  const scope = await flowAccess()
  if ('response' in scope) return scope.response
  const parsed = startSession.safeParse(await request.json().catch(() => null))
  if (!parsed.success || !validDay(parsed.data.start, parsed.data.end)) {
    return NextResponse.json({ error: 'Invalid session filters.' }, { status: 400 })
  }
  const { start, end, first, filter } = parsed.data
  const { data, error } = await scope.db.rpc('crm_begin_flow', {
    p_business: scope.auth.businessId, p_user: scope.auth.userId, p_start: start, p_end: end,
    p_first: first ?? null, p_filter: filter,
  })
  if (error || !data) return NextResponse.json({
    error: error?.code === 'P0001' ? 'That work is no longer in the queue. Refresh and try again.' : 'Could not start Flow Mode.',
  }, { status: error?.code === 'P0001' ? 409 : 503 })
  return flowSnapshot(scope.db, scope.auth, data)
}
