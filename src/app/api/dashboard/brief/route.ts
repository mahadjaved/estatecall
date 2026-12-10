/**
 * GET /api/dashboard/brief
 *
 * Numbers behind the "Today's Brief" card at the top of the dashboard.
 *
 * Day boundaries are the *viewer's*, not the server's: the client sends the
 * local start of today / end of today / start of yesterday as ISO instants, so
 * an agent in Dubai and one in London each get their own idea of "today"
 * without the server guessing at a timezone.
 *
 * The counts themselves live in `src/lib/crm/brief.ts`, shared with the
 * assistant's `get_today_brief` tool so the two can never drift.
 */

import { NextRequest, NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { createServiceClient } from '@/lib/whatsapp/supabase'
import { loadDashboardBrief, type BriefRange } from '@/lib/crm/brief'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function parseRange(request: NextRequest): BriefRange | null {
  const params = request.nextUrl.searchParams
  const todayStart = params.get('today_start')
  const todayEnd = params.get('today_end')
  const yesterdayStart = params.get('yesterday_start')

  const valid = [todayStart, todayEnd, yesterdayStart].every(
    (value) => value && !Number.isNaN(Date.parse(value))
  )
  if (!valid) return null

  // Guard against a malformed/hostile window: the three instants must be in
  // order and describe roughly two calendar days.
  const start = Date.parse(yesterdayStart!)
  const mid = Date.parse(todayStart!)
  const end = Date.parse(todayEnd!)
  if (!(start < mid && mid < end)) return null
  if (end - start > 3 * 24 * 60 * 60 * 1000) return null

  return { todayStart: todayStart!, todayEnd: todayEnd!, yesterdayStart: yesterdayStart! }
}

export async function GET(request: NextRequest) {
  const auth = await requirePermission('overview', 'view')
  if (isDenied(auth)) return auth.response

  const range = parseRange(request)
  if (!range) {
    return NextResponse.json({ error: 'Invalid day range' }, { status: 400 })
  }

  const supabase = createServiceClient()
  if (!supabase) return NextResponse.json({ error: 'Database not configured' }, { status: 503 })

  const brief = await loadDashboardBrief(
    supabase,
    { businessId: auth.businessId, userId: auth.userId, isOwner: auth.isOwner },
    range
  )
  return NextResponse.json(brief)
}
