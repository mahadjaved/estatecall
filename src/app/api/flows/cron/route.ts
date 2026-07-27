/**
 * GET /api/flows/cron — the flow engine's timer.
 *
 * Three jobs on every tick:
 *   1. Drain due `flow_pending_runs` (wait nodes) and resume their runs.
 *   2. Fire schedule-triggered flows whose `next_run_at` has passed.
 *   3. Retire runs idle past their flow's `on_timeout_hours`.
 *
 * wacrm runs the equivalent (`/api/automations/cron`) on Vercel Cron
 * with a shared secret. We keep the same mechanism: the request must
 * carry `x-cron-secret` matching `FLOWS_CRON_SECRET`, compared with
 * `timingSafeEqual` so the check can't be probed a byte at a time.
 * Vercel's own `Authorization: Bearer $CRON_SECRET` header is accepted
 * too, so a `vercel.json` cron entry works with no extra config.
 *
 * The claim step (flipping a pending row to `running` only when it is
 * still `pending`) is a cheap lock that keeps two overlapping
 * invocations from double-processing a row.
 */

import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { resumePendingRun, runDueScheduledFlows, sweepTimedOutRuns } from '@/lib/flows/engine'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

const BATCH = 50

function secretMatches(supplied: string, expected: string): boolean {
  const a = Buffer.from(supplied)
  const b = Buffer.from(expected)
  // timingSafeEqual throws on length mismatch, so compare lengths first
  // — that leaks only the length, which the caller already controls.
  return a.length === b.length && timingSafeEqual(a, b)
}

export async function GET(request: Request) {
  const expected = process.env.FLOWS_CRON_SECRET || process.env.CRON_SECRET
  if (!expected) {
    return NextResponse.json(
      { error: 'Cron is not configured. Set FLOWS_CRON_SECRET.' },
      { status: 503 }
    )
  }

  const headerSecret = request.headers.get('x-cron-secret') ?? ''
  const bearer = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')

  if (!secretMatches(headerSecret, expected) && !secretMatches(bearer, expected)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  // ---- 1. wait-step queue ----------------------------------------
  const { data: due, error } = await supabase
    .from('flow_pending_runs')
    .select('id, flow_run_id, resume_node_key')
    .eq('status', 'pending')
    .lte('run_at', new Date().toISOString())
    .order('run_at', { ascending: true })
    .limit(BATCH)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  let resumed = 0
  for (const row of ((due as { id: string; flow_run_id: string; resume_node_key: string }[] | null) ?? [])) {
    const { data: claim } = await supabase
      .from('flow_pending_runs')
      .update({ status: 'running' })
      .eq('id', row.id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle()

    // Lost the claim to a parallel invocation — skip it.
    if (!claim) continue

    try {
      await resumePendingRun(row)
      resumed += 1
    } catch (err) {
      console.error('[flows] cron resume failed:', err)
      await supabase.from('flow_pending_runs').update({ status: 'failed' }).eq('id', row.id)
    }
  }

  // ---- 2. scheduled flows ----------------------------------------
  let scheduled = 0
  try {
    scheduled = await runDueScheduledFlows()
  } catch (err) {
    console.error('[flows] cron schedule pass failed:', err)
  }

  // ---- 3. idle-run sweep -----------------------------------------
  let timedOut = 0
  try {
    timedOut = await sweepTimedOutRuns()
  } catch (err) {
    console.error('[flows] cron timeout sweep failed:', err)
  }

  return NextResponse.json({ resumed, scheduled, timed_out: timedOut })
}
