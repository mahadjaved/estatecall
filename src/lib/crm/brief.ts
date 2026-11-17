/**
 * Today's Brief numbers, shared by GET /api/dashboard/brief and the
 * assistant's `get_today_brief` tool (section 6.2 rule 2: one code path).
 *
 * The caller passes the database client so each side keeps its own guard: the
 * route uses the service client behind `requirePermission`, the tool uses the
 * caller's cookie-bound session under RLS. Both state the Sales Agent
 * narrowing explicitly, because a service client bypasses RLS.
 */

import type { SupabaseClient } from '@supabase/supabase-js'

/** Statuses that still occupy a slot in the day. */
const LIVE_APPOINTMENT_STATUSES = ['scheduled', 'confirmed', 'pending']

/** A lead is "waiting" once it has sat unworked for this long. */
const FOLLOW_UP_AFTER_HOURS = 24

export interface BriefRange {
  todayStart: string
  todayEnd: string
  yesterdayStart: string
}

export interface BriefNumbers {
  today: {
    viewings: number
    viewings_completed: number
    unread_messages: number
    follow_ups: number
    unpublished_listings: number
  }
  yesterday: {
    viewings_completed: number
    new_leads: number
    avg_response_minutes: number | null
  }
}

export interface BriefScope {
  businessId: string
  /** Sales Agents only ever see their own book of work. */
  userId: string
  isOwner: boolean
}

/**
 * Day boundaries in the viewer's timezone: the local start of today, of
 * tomorrow and of yesterday, as ISO instants. An agent in Dubai and one in
 * London each get their own idea of "today" without the server guessing.
 *
 * Pure: fixed in tests for `Asia/Karachi` and a DST-shifting zone.
 */
export function dayRangeFor(now: Date, timezone: string): BriefRange {
  const partsOf = (date: Date) => {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date)
    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0)
    return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute'), second: get('second') }
  }
  /** The instant of the local midnight of the calendar day `date` falls on. */
  const startOfDay = (date: Date): number => {
    const p = partsOf(date)
    const utcGuess = Date.UTC(p.year, p.month - 1, p.day)
    const offsetAt = (instant: number) => {
      const q = partsOf(new Date(instant))
      return Date.UTC(q.year, q.month - 1, q.day, q.hour, q.minute, q.second) - instant
    }
    const first = utcGuess - offsetAt(utcGuess)
    const second = utcGuess - offsetAt(first)
    return second
  }

  const todayStart = startOfDay(now)
  // +36h is always the next calendar day locally (never two, even with a
  // DST shift), and −12h is always the previous one.
  const todayEnd = startOfDay(new Date(todayStart + 36 * 60 * 60 * 1000))
  const yesterdayStart = startOfDay(new Date(todayStart - 12 * 60 * 60 * 1000))
  return {
    todayStart: new Date(todayStart).toISOString(),
    todayEnd: new Date(todayEnd).toISOString(),
    yesterdayStart: new Date(yesterdayStart).toISOString(),
  }
}

/**
 * Median-free mean of first-response times, in whole minutes.
 *
 * For each conversation we walk yesterday's messages in order and measure the
 * gap between an inbound message and the first outbound reply that follows it.
 * Consecutive inbound messages collapse into one wait (a customer sending
 * three lines in a row is still one question).
 */
export function averageResponseMinutes(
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

/** Load the brief numbers through the given client. */
export async function loadDashboardBrief(
  db: SupabaseClient,
  scope: BriefScope,
  range: BriefRange
): Promise<BriefNumbers> {
  const { businessId, isOwner, userId } = scope
  /** Sales Agents only ever see their own book of work. */
  const mine = <T>(query: T): T =>
    isOwner ? query : ((query as any).eq('assigned_to', userId) as T)

  const followUpBefore = new Date(Date.now() - FOLLOW_UP_AFTER_HOURS * 60 * 60 * 1000).toISOString()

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
    mine(
      db
        .from('appointments')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', businessId)
        .gte('scheduled_at', range.todayStart)
        .lt('scheduled_at', range.todayEnd)
        .in('status', LIVE_APPOINTMENT_STATUSES)
    ),
    // Today's completions drive the "making good progress" greeting.
    mine(
      db
        .from('appointments')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', businessId)
        .gte('scheduled_at', range.todayStart)
        .lt('scheduled_at', range.todayEnd)
        .eq('status', 'completed')
    ),
    mine(
      db
        .from('contacts')
        .select('unread_count')
        .eq('business_id', businessId)
        .gt('unread_count', 0)
    ),
    mine(
      db
        .from('leads')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', businessId)
        .in('status', ['new', 'contacted'])
        .lt('created_at', followUpBefore)
    ),
    mine(
      db
        .from('listings')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', businessId)
        .eq('is_active', false)
    ),
    mine(
      db
        .from('appointments')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', businessId)
        .gte('scheduled_at', range.yesterdayStart)
        .lt('scheduled_at', range.todayStart)
        .eq('status', 'completed')
    ),
    mine(
      db
        .from('leads')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', businessId)
        .gte('created_at', range.yesterdayStart)
        .lt('created_at', range.todayStart)
    ),
    db
      .from('messages')
      .select('contact_id, sender, timestamp')
      .eq('business_id', businessId)
      .gte('timestamp', range.yesterdayStart)
      .lt('timestamp', range.todayStart)
      .order('timestamp', { ascending: true })
      .limit(2000),
  ])

  const unread = ((unreadContacts.data as Array<{ unread_count: number }> | null) || []).reduce(
    (total, contact) => total + (contact.unread_count || 0),
    0
  )

  return {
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
  }
}
