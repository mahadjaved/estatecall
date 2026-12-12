'use client'

/**
 * Today's Brief — the opening of the dashboard.
 *
 * Not a card and not a widget: the greeting is the page's heading and the
 * lines below it are plain sentences sitting directly on the page.
 *
 * There are no "Today" / "Yesterday" labels. Today's lines are written in the
 * present tense and speak for themselves; the few lines that look back are
 * prefixed with "Yesterday," inside the sentence itself.
 *
 * Every line is a real number from the workspace, and lines that would read as
 * "0 something" are dropped rather than shown as noise.
 *
 * The greeting and the day boundaries both come from the browser, so a viewer
 * in Karachi and one in London see their own time of day and their own
 * "yesterday". Everything is recomputed on mount, so a refresh is current.
 */

import { useEffect, useState } from 'react'
import { DashboardLink } from '@/components/dashboard-navigation-progress'
import { Skeleton } from '@/components/ui/skeleton'

interface BriefData {
  partial?: boolean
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

interface BriefLine {
  key: string
  text: string
  href?: string
}

/** A packed calendar. At or above this, today reads as a busy day. */
const BUSY_VIEWINGS = 5

/** Below this much total activity, today reads as a quiet day. */
const QUIET_THRESHOLD = 2

function plural(count: number, singular: string, pluralForm = `${singular}s`) {
  return count === 1 ? singular : pluralForm
}

/** "1 minute" / "12 minutes" / "1 hour 30 minutes" — spelled out, for prose. */
function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} ${plural(minutes, 'minute')}`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  const hourPart = `${hours} ${plural(hours, 'hour')}`
  return rest ? `${hourPart} ${rest} ${plural(rest, 'minute')}` : hourPart
}

/**
 * The heading, chosen from the viewer's clock and what the day actually looks
 * like.
 *
 * Time of day wins at the two ends. Evening and night always close the day out
 * — telling someone their day is busy at 11pm is useless, the day is over. The
 * small hours matter here: 1am is night, not morning, even though the hour
 * number is small.
 *
 * Between 5am and 5pm the day still has room to change, so the shape of the
 * day is allowed to speak instead of the clock:
 *
 *   - progress   — things have actually been completed today
 *   - busy       — the calendar is packed
 *   - quiet      — almost nothing on the books
 *   - otherwise  — plain morning / afternoon
 *
 * Progress outranks busy: having closed three viewings out of eight is a
 * better thing to hear than being told the day is full. `data` is null while
 * the counts load, in which case the plain clock greeting is used.
 */
function greetingFor(hour: number, data: BriefData | null): string {
  const isNight = hour < 5 || hour >= 17
  if (isNight) return 'Nice work today'

  const clock = hour < 12 ? 'Good morning' : 'Good afternoon'
  if (!data || data.partial) return clock

  const { today } = data

  if (today.viewings_completed > 0) return "You're making good progress today"
  if (today.viewings >= BUSY_VIEWINGS) return 'Busy day ahead'

  const load =
    today.viewings + today.unread_messages + today.follow_ups + today.unpublished_listings
  if (load < QUIET_THRESHOLD) return 'Quiet day today'

  return clock
}

function Line({ line }: { line: BriefLine }) {
  if (!line.href) {
    return <li className="text-sm leading-relaxed text-muted-foreground">{line.text}</li>
  }

  return (
    <li className="text-sm leading-relaxed text-muted-foreground">
      <DashboardLink href={line.href} className="transition-colors hover:text-foreground">
        {line.text}
      </DashboardLink>
    </li>
  )
}

export function TodaysBrief() {
  // Rendered as a skeleton on the server: the greeting depends on the viewer's
  // clock, so committing to one before hydration would flash the wrong time of
  // day.
  const [hour, setHour] = useState<number | null>(null)
  const [data, setData] = useState<BriefData | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let active = true

    async function load() {
      const now = new Date()
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate())
      const todayEnd = new Date(todayStart)
      todayEnd.setDate(todayEnd.getDate() + 1)
      const yesterdayStart = new Date(todayStart)
      yesterdayStart.setDate(yesterdayStart.getDate() - 1)

      setHour(now.getHours())

      try {
        const params = new URLSearchParams({
          today_start: todayStart.toISOString(),
          today_end: todayEnd.toISOString(),
          yesterday_start: yesterdayStart.toISOString(),
        })
        const response = await fetch(`/api/dashboard/brief?${params}`, { cache: 'no-store' })
        if (!active) return
        if (!response.ok) {
          setFailed(true)
          return
        }
        setData((await response.json()) as BriefData)
      } catch {
        if (active) setFailed(true)
      }
    }

    void load()
    return () => {
      active = false
    }
  }, [])

  const lines: BriefLine[] = []

  if (data) {
    const { today, yesterday } = data

    if (today.viewings > 0) {
      lines.push({
        key: 'viewings',
        text: `${today.viewings} ${plural(today.viewings, 'viewing')} ${
          today.viewings === 1 ? 'is' : 'are'
        } scheduled for today.`,
        href: '/admin/calendar',
      })
    }
    if (today.unread_messages > 0) {
      lines.push({
        key: 'unread',
        text: `You have ${today.unread_messages} unread WhatsApp ${plural(
          today.unread_messages,
          'message'
        )}.`,
        href: '/admin/whatsapp',
      })
    }
    if (today.follow_ups > 0) {
      lines.push({
        key: 'follow-ups',
        text: `${today.follow_ups} follow-up ${plural(today.follow_ups, 'task')} due today or overdue.`,
        href: '/admin#today-work',
      })
    }
    if (today.unpublished_listings > 0) {
      lines.push({
        key: 'listings',
        text: `${today.unpublished_listings} ${plural(
          today.unpublished_listings,
          'listing'
        )} ${today.unpublished_listings === 1 ? 'is' : 'are'} not published yet.`,
        href: '/admin/listings',
      })
    }

    // Looking back. These carry "Yesterday," in the sentence, which is what
    // removing the section labels costs — and reads better than a header.
    if (yesterday.viewings_completed > 0) {
      lines.push({
        key: 'completed',
        text: `Yesterday, you completed ${yesterday.viewings_completed} ${plural(
          yesterday.viewings_completed,
          'viewing'
        )}.`,
        href: '/admin/appointments',
      })
    }
    if (yesterday.new_leads > 0) {
      lines.push({
        key: 'new-leads',
        text: `Yesterday, ${yesterday.new_leads} new ${plural(
          yesterday.new_leads,
          'lead'
        )} came in.`,
        href: '/admin/leads',
      })
    }
    if (yesterday.avg_response_minutes !== null) {
      lines.push({
        key: 'response',
        text: `Yesterday, your average response time was ${formatDuration(
          yesterday.avg_response_minutes
        )}.`,
      })
    }
  }

  // ml-[10px]: the brief is plain text sitting directly on the page, with no
  // card border to define its left edge like the widgets below it. The nudge
  // keeps it from looking flush against the gutter.
  return (
    <div className="ml-[10px]">
      {hour === null ? (
        <Skeleton className="h-9 w-64" />
      ) : (
        <h1 className="text-3xl font-bold tracking-tight">{greetingFor(hour, data)}</h1>
      )}

      {/* The lines are supplementary — if they fail to load the greeting still
          stands on its own as the page heading. */}
      {(failed || data?.partial) && <p role="status" className="mt-3 text-sm text-muted-foreground">Some brief totals are unavailable.</p>}
      {!failed && (
        <div className="mt-4">
          {data ? (
            lines.length > 0 && (
              <ul className="list-disc space-y-1.5 pl-5 marker:text-muted-foreground/50">
                {lines.map((line) => (
                  <Line key={line.key} line={line} />
                ))}
              </ul>
            )
          ) : (
            <div className="space-y-2">
              <Skeleton className="h-4 w-72" />
              <Skeleton className="h-4 w-64" />
              <Skeleton className="h-4 w-80" />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
