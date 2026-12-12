import { z } from 'zod'
import { NextResponse } from 'next/server'
import { completeTaskSchema, nextActionSchema } from '@/lib/crm/work-contract'
import { uuidPattern } from '@/lib/crm/work-server'
import { flowAccess, flowSnapshot } from '@/lib/crm/flow-mode/server'

const common = { sessionVersion: z.number().int().positive(), requestId: z.string().uuid() }
const completion = completeTaskSchema.omit({ requestId: true, clientId: true })
const command = z.union([
  z.object({ ...common, action: z.enum(['next', 'previous', 'skip', 'pause', 'resume', 'end']) }).strict(),
  z.object({ ...common, action: z.literal('select'), values: z.object({ key: z.string().max(80) }).strict() }).strict(),
  z.object({ ...common, action: z.literal('complete'), values: completion.optional() }).strict(),
  z.object({ ...common, action: z.literal('defer'), values: nextActionSchema.pick({ dueAt: true, timezone: true })
    .extend({ version: z.number().int().positive() }).strict() }).strict(),
])

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const scope = await flowAccess()
  if ('response' in scope) return scope.response
  const { id } = await params
  if (!uuidPattern.test(id)) return NextResponse.json({ error: 'Session unavailable.' }, { status: 404 })
  return flowSnapshot(scope.db, scope.auth, id)
}
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const scope = await flowAccess()
  if ('response' in scope) return scope.response
  const { id } = await params
  if (!uuidPattern.test(id)) return NextResponse.json({ error: 'Session unavailable.' }, { status: 404 })
  const parsed = command.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Check the action and its details.' }, { status: 400 })

  const { action, sessionVersion, requestId } = parsed.data
  const { error } = await scope.db.rpc('crm_change_flow', {
    p_business: scope.auth.businessId, p_user: scope.auth.userId, p_id: id,
    p_version: sessionVersion, p_request: requestId, p_action: action,
    p_values: 'values' in parsed.data ? parsed.data.values ?? {} : {},
  })
  if (error) {
    const message: Record<string, string> = {
      request_mismatch: 'This retry differs from the saved request. Reload to continue.',
      stale_session: 'The session changed. Reload to continue.',
      stale_work: 'The action changed. Reload before trying again.',
      work_still_open: 'This item is still open. Update it in its workspace or skip it for this session.',
      primary_action_required: 'Choose a replacement primary action.',
      call_outcome_required: 'Choose a call outcome.',
      invalid_defer_time: 'Choose a future time and valid timezone.',
    }
    const status = error.code === 'P0002' ? 404 : error.code === 'P0001' ? 409
      : ['22023', '23514', '23502'].includes(error.code) ? 422 : 503
    return NextResponse.json({ error: message[error.message] || 'Could not confirm the session update. Reload or retry.' }, { status })
  }
  return flowSnapshot(scope.db, scope.auth, id)
}
