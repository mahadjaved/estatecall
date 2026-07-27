/**
 * GET /api/flows/cron
 *
 * Sweeps flow runs: resumes `delay` nodes whose timer has elapsed and closes
 * runs the customer has abandoned past the flow's timeout policy.
 *
 * Point a scheduler at this (Vercel Cron, GitHub Actions, or any external
 * pinger) every few minutes. Protected by `CRON_SECRET` when set — either as
 * an `Authorization: Bearer` header (what Vercel Cron sends) or `?secret=`.
 */

import { NextRequest, NextResponse } from 'next/server'
import { sweepFlowRuns } from '@/lib/flows/engine'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

function isAuthorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim()
  // No secret configured → open endpoint (fine for self-hosted/private setups).
  if (!secret) return true

  const header = request.headers.get('authorization')
  if (header === `Bearer ${secret}`) return true

  return request.nextUrl.searchParams.get('secret') === secret
}

export async function GET(request: NextRequest) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const result = await sweepFlowRuns()
    return NextResponse.json({ ok: true, ...result })
  } catch (err) {
    console.error('[flows] cron sweep failed:', err)
    return NextResponse.json({ error: 'Sweep failed' }, { status: 500 })
  }
}

// Some schedulers only issue POSTs.
export const POST = GET
