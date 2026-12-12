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
 * Every count is scoped to the caller's business, and for a Sales Agent it is
 * narrowed again to the rows assigned to them — the service client bypasses
 * RLS, so those predicates are stated explicitly here.
 */

import { NextRequest, NextResponse } from 'next/server'
import { requirePermission, isDenied } from '@/lib/business/require-role'
import { readQueue } from '@/lib/crm/flow-mode/server'
import { createServiceClient } from '@/lib/whatsapp/supabase'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Statuses that still occupy a slot in the day. */
const LIVE_APPOINTMENT_STATUSES = ['scheduled', 'confirmed']

interface Range {
  todayStart: string
  todayEnd: string
  yesterdayStart: string
}

function parseRange(request: NextRequest): Range | null {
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

/**
 * Median-free mean of first-response times, in whole minutes.
 *
 * For each conversation we walk yesterday's messages in order and measure the
 * gap between an inbound message and the first outbound reply that follows it.
 * Consecutive inbound messages collapse into one wait (a customer sending
 * three lines in a row is still one question).
 */
function averageResponseMinutes(
  messages: Array<{ contact_id: string; sender: string; timestamp: string }>
): number | null {
  const byContact = new Map<string, Array<{ sender: string; at: number }>>()
  for (const message of messages) {
    const list = byContact.get(message.contact_id) || []
    list.push({ sender: message.sender, at: Date.parse(message.timestamp) })
    byContact.set(message.contact_id, list)
  }

  const waits: number[] = []
  for (const list of byContact.values()) {
    list.sort((a, b) => a.at - b.at)
    let askedAt: number | null = null
    for (const message of list) {
      if (message.sender === 'user') {
        if (askedAt === null) askedAt = message.at
      } else if (askedAt !== null) {
        waits.push(message.at - askedAt)
        askedAt = null
      }
    }
  }

  if (waits.length === 0) return null
  const mean = waits.reduce((total, wait) => total + wait, 0) / waits.length
  return Math.max(1, Math.round(mean / 60000))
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

  const { businessId, isOwner, userId } = auth
  /** Sales Agents only ever see their own book of work. */
  const mine = <T>(query: T): T =>
    isOwner ? query : ((query as any).eq('assigned_to', userId) as T)

  const canView = (key: 'clients' | 'listings' | 'viewings' | 'schedule' | 'whatsapp') =>
    isOwner || ['view', 'full'].includes(auth.permissions[key] ?? '')
  const viewings = canView('viewings') || canView('schedule')
  const empty = Promise.resolve({ count: 0, data: [], error: null })
  const history = supabase.from('messages')
    .select('contact_id, sender, timestamp, contacts!inner(id)')
    .eq('business_id', businessId).eq('contacts.business_id', businessId)
    .gte('timestamp', range.yesterdayStart).lt('timestamp', range.todayStart)
    .order('timestamp', { ascending: true }).limit(2000)
  if (!isOwner) history.eq('contacts.assigned_to', userId)

  const [
    viewingsToday,
    completedToday,
    unreadContacts,
    followUps,
    unpublishedListings,
    completedYesterday,
    newLeadsYesterday,
    messagesYesterday,
  ] = await Promise.all([
    viewings ? mine(
      supabase
        .from('appointments')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', businessId)
        .gte('scheduled_at', range.todayStart)
        .lt('scheduled_at', range.todayEnd)
        .in('status', LIVE_APPOINTMENT_STATUSES)
    ) : empty,
    // Today's completions drive the "making good progress" greeting.
    viewings ? mine(
      supabase
        .from('appointments')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', businessId)
        .gte('scheduled_at', range.todayStart)
        .lt('scheduled_at', range.todayEnd)
        .eq('status', 'completed')
    ) : empty,
    canView('whatsapp') ? mine(
      supabase
        .from('contacts')
        .select('unread_count')
        .eq('business_id', businessId)
        .gt('unread_count', 0)
    ) : empty,
    readQueue(supabase, auth, range.todayStart, range.todayEnd, true).eq('kind', 'task'),
    canView('listings') ? mine(
      supabase
        .from('listings')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', businessId)
        .eq('is_active', false)
    ) : empty,
    viewings ? mine(
      supabase
        .from('appointments')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', businessId)
        .gte('scheduled_at', range.yesterdayStart)
        .lt('scheduled_at', range.todayStart)
        .eq('status', 'completed')
    ) : empty,
    canView('clients') ? mine(
      supabase
        .from('leads')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', businessId)
        .gte('created_at', range.yesterdayStart)
        .lt('created_at', range.todayStart)
    ) : empty,
    canView('whatsapp') ? history : empty,
  ])

  const unread = ((unreadContacts.data as Array<{ unread_count: number }> | null) || []).reduce(
    (total, contact) => total + (contact.unread_count || 0),
    0
  )

  const partial = [viewingsToday, completedToday, unreadContacts, followUps, unpublishedListings,
    completedYesterday, newLeadsYesterday, messagesYesterday].some((result) => Boolean(result.error))
  return NextResponse.json({
    partial,
    today: {
      viewings: viewingsToday.count ?? 0,
      viewings_completed: completedToday.count ?? 0,
      unread_messages: unread,
      follow_ups: followUps.count ?? 0,
      unpublished_listings: unpublishedListings.count ?? 0,
    },
    yesterday: {
      viewings_completed: completedYesterday.count ?? 0,
      new_leads: newLeadsYesterday.count ?? 0,
      avg_response_minutes: averageResponseMinutes(
        (messagesYesterday.data as Array<{ contact_id: string; sender: string; timestamp: string }> | null) || []
      ),
    },
  })
}
