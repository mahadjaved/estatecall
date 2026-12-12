import { NextResponse } from 'next/server'
import type { z } from 'zod'
import { isDenied, requirePermission } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

function problem(error: string, status: number) {
  return NextResponse.json({ error }, { status })
}

export async function requireClientWork(clientId: string, access: 'view' | 'full') {
  if (!uuidPattern.test(clientId)) return { response: problem('Client unavailable.', 404) }
  const auth = await requirePermission('clients', access)
  if (isDenied(auth)) return auth
  const db = createServiceClient()
  if (!db) return { response: problem('Client workspace is unavailable.', 503) }
  const { data, error } = await db.rpc('crm_client_work_access', {
    p_business: auth.businessId, p_actor: auth.userId, p_lead: clientId, p_full: access === 'full',
  })
  if (error) return { response: problem('Could not verify client access.', 503) }
  return data === true ? { auth, db } : { response: problem('Client unavailable.', 404) }
}

export async function submitWorkCommand(
  request: Request,
  schema: z.ZodType<{ requestId: string; clientId: string }>,
  input: { command?: string; clientId?: string; opportunityId?: string; taskId?: string } = {},
) {
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return problem(parsed.error.issues[0]?.message || 'Check the submitted details.', 400)
  const { requestId, clientId, ...values } = parsed.data as {
    requestId: string; clientId: string; command?: string; [key: string]: unknown
  }
  if (input.clientId && input.clientId !== clientId) return problem('Client unavailable.', 404)
  if ([input.opportunityId, input.taskId].some((id) => id !== undefined && !uuidPattern.test(id))) {
    return problem('Record unavailable.', 404)
  }
  const scope = await requireClientWork(clientId, 'full')
  if ('response' in scope) return scope.response
  if (input.opportunityId) values.opportunityId = input.opportunityId
  if (input.taskId) values.taskId = input.taskId
  const command = (input.command ?? values.command) === 'pause_without_review' ? 'pause' : input.command ?? values.command
  delete values.command
  const { data, error } = await scope.db.rpc('crm_work_command', {
    p_business: scope.auth.businessId, p_actor: scope.auth.userId, p_lead: clientId,
    p_request: requestId, p_command: command, p_values: values,
  })
  if (!error) return NextResponse.json(data)

  if (error.code === 'P0002') return problem('This record is unavailable to you.', 404)
  if (error.message === 'stale_work') return problem('Someone changed this record. Reload before trying again.', 409)
  if (error.message === 'request_mismatch') return problem('The saved request differs from this attempt. Reload and check the result.', 409)
  if (error.message === 'action_unavailable') return problem('This action is unavailable for the current state or owner.', 409)
  if (error.message === 'ineligible_owner') return problem('The owner needs Full Access to Clients and access to this client.', 400)
  if (error.message === 'call_outcome_required') return problem('Choose a call outcome.', 422)
  if (error.message === 'primary_action_required') return problem('Choose the next action before finishing this one.', 422)
  if (error.code === '22023' || error.code === '23514' || error.code === '23502' || error.code === '22007') {
    return problem('Check stage, due time, and the other action details.', 422)
  }
  return problem('The save could not be confirmed. Retry with the same details.', 503)
}
