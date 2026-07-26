/**
 * Wait-step queue drainer.
 *
 * Runs from two places:
 *  1. GET /api/automations/cron — a scheduled ping (Vercel Cron or any
 *     external pinger), which is the reliable path.
 *  2. Opportunistically at the end of webhook processing, so a deployment
 *     with no cron configured still resumes waits whenever traffic arrives.
 *
 * Claiming flips the row to 'running' first, which acts as a cheap lock so
 * two overlapping invocations do not both resume the same run.
 */

import { createServiceClient } from '@/lib/whatsapp/supabase'
import { resumePendingExecution, type PendingExecutionRow } from './engine'

export async function drainDuePendingExecutions(limit = 25, businessId?: string): Promise<number> {
  const supabase = createServiceClient()
  if (!supabase) return 0

  let query = supabase
    .from('automation_pending_executions')
    .select('*')
    .eq('status', 'pending')
    .lte('run_at', new Date().toISOString())
    .order('run_at', { ascending: true })
    .limit(limit)

  if (businessId) query = query.eq('business_id', businessId)

  const { data, error } = await query
  if (error || !data || data.length === 0) return 0

  let processed = 0
  for (const row of data as PendingExecutionRow[]) {
    const { data: claimed } = await supabase
      .from('automation_pending_executions')
      .update({ status: 'running' })
      .eq('id', row.id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle()
    if (!claimed) continue

    try {
      await resumePendingExecution(row)
    } catch (err) {
      console.error('[automations] resume threw:', err)
    }
    processed += 1
  }

  return processed
}
