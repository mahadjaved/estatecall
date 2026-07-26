/**
 * GET /api/automations/cron
 *
 * Resumes automation runs that were parked on a `wait` step and are now due.
 * Point a scheduler at this URL (Vercel Cron, GitHub Actions, cron-job.org…).
 *
 * Auth, in priority order:
 *   - `Authorization: Bearer <CRON_SECRET>` (Vercel Cron sends this)
 *   - `x-cron-secret: <AUTOMATION_CRON_SECRET>`
 *
 * If neither secret is configured the endpoint refuses to run, so an
 * unprotected deployment cannot be used to drive someone else's queue.
 */

import { timingSafeEqual } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { drainDuePendingExecutions } from '@/lib/automations/queue'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a)
  const bufB = Buffer.from(b)
  if (bufA.length !== bufB.length || bufA.length === 0) return false
  return timingSafeEqual(bufA, bufB)
}

export async function GET(request: NextRequest) {
  const expected = process.env.AUTOMATION_CRON_SECRET || process.env.CRON_SECRET
  if (!expected) {
    return NextResponse.json(
      { error: 'Set AUTOMATION_CRON_SECRET (or CRON_SECRET) to enable the automation scheduler.' },
      { status: 503 }
    )
  }

  const bearer = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  const header = request.headers.get('x-cron-secret') || ''

  if (!safeEqual(bearer, expected) && !safeEqual(header, expected)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const processed = await drainDuePendingExecutions(50)
  return NextResponse.json({ processed })
}
