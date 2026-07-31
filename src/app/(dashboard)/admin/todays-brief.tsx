'use client'

/**
 * Today's Brief — the opening of the dashboard.
 *
 * Not a card. It sits directly on the page: the greeting is the page's
 * heading, and the lines below it are plain sentences rather than a boxed
 * widget.
 *
 * Every line is a real number pulled from the workspace, and lines that would
 * read as "0 something" are dropped rather than displayed as noise.
 *
 * The greeting and the day boundaries both come from the browser, so a viewer
 * in Karachi and one in London see their own time of day and their own
 * "yesterday". Everything is recomputed on mount, so a refresh is current.
 */

import { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  Building2,
  CalendarCheck,
  CalendarDays,
  MessageCircle,
  Timer,
  UserPlus,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'

interface BriefData {
  today: {
    viewings: number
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

interface BriefItem {
  key: string
  icon: LucideIcon
  text: string
  href?: string
}

/**
 * Greeting for the viewer's own wall-clock hour.
 *
 * The night boundary is the subtle one: 1am is not morning, even though the
 * hour number is small. Anything from 5pm until 5am closes the day out —
 * a 1am "good morning" is wrong, and a 1am "good evening" reads like a prompt
 * to start work.
 */
function greetingFor(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Good morning'
  if (hour >= 12 && hour < 17) return 'Good afternoon'
  return 'Nice work today'
}

function plural(count: number, singular: string, pluralForm = `${singular}s`) {
  return count === 1 ? singular : pluralForm
}

/** "1 minute" / "12 minutes" / "1 hour 5 minutes" — spelled out, for prose. */
function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} ${plural(minutes, 'minute')}`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  const hourPart = `${hours} ${plural(hours, 'hour')}`
  return rest ? `${hourPart} ${rest} ${plural(rest, 'minute')}` : hourPart
}

function BriefLine({ item }: { item: BriefItem }) {
  const Icon = item.icon
  const body = (
    <>
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <span className="text-sm leading-snug text-muted-foreground">{item.text}</span>
    </>
  )

  if (!item.href) {
    return <li className="flex items-start gap-2.5">{body}</li>
  }

  return (
    <li>
      <Link
        href={item.href}
        className="flex items-start gap-2.5 py-0.5 transition-colors [&>span]:hover:text-foreground [&>svg]:hover:text-foreground"
      >
        {body}
      </Link>
    </li>
  )
}

function Section({
  title,
  items,
  empty,
}: {
  title: string
  items: BriefItem[]
  empty: string
}) {
  return (
    <div className="min-w-0 flex-1">
      <p className="mb-2.5 text-sm font-medium text-muted-foreground">{title}</p>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => (
            <BriefLine key={item.key} item={item} />
          ))}
        </ul>
      )}
    </div>
  )
}

export function TodaysBrief() {
  // Rendered as a skeleton on the server: the greeting depends on the viewer's
  // clock, so committing to one before hydration would flash the wrong time of
  // day.
  const [greeting, setGreeting] = useState<string | null>(null)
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

      setGreeting(greetingFor(now.getHours()))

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

  const todayItems: BriefItem[] = []
  const yesterdayItems: BriefItem[] = []

  if (data) {
    const { today, yesterday } = data

    if (today.viewings > 0) {
      todayItems.push({
        key: 'viewings',
        icon: CalendarDays,
        text: `${today.viewings} ${plural(today.viewings, 'viewing')} ${
          today.viewings === 1 ? 'is' : 'are'
        } scheduled for today.`,
        href: '/admin/calendar',
      })
    }
    if (today.unread_messages > 0) {
      todayItems.push({
        key: 'unread',
        icon: MessageCircle,
        text: `You have ${today.unread_messages} unread WhatsApp ${plural(
          today.unread_messages,
          'message'
        )}.`,
        href: '/admin/whatsapp',
      })
    }
    if (today.follow_ups > 0) {
      todayItems.push({
        key: 'follow-ups',
        icon: Users,
        text: `${today.follow_ups} ${plural(today.follow_ups, 'lead')} ${
          today.follow_ups === 1 ? 'is' : 'are'
        } waiting for a follow-up.`,
        href: '/admin/leads',
      })
    }
    if (today.unpublished_listings > 0) {
      todayItems.push({
        key: 'listings',
        icon: Building2,
        text: `${today.unpublished_listings} ${plural(
          today.unpublished_listings,
          'listing'
        )} ${today.unpublished_listings === 1 ? 'is' : 'are'} not published yet.`,
        href: '/admin/listings',
      })
    }

    if (yesterday.viewings_completed > 0) {
      yesterdayItems.push({
        key: 'completed',
        icon: CalendarCheck,
        text: `You completed ${yesterday.viewings_completed} ${plural(
          yesterday.viewings_completed,
          'viewing'
        )}.`,
        href: '/admin/appointments',
      })
    }
    if (yesterday.new_leads > 0) {
      yesterdayItems.push({
        key: 'new-leads',
        icon: UserPlus,
        text: `${yesterday.new_leads} new ${plural(yesterday.new_leads, 'lead')} came in.`,
        href: '/admin/leads',
      })
    }
    if (yesterday.avg_response_minutes !== null) {
      yesterdayItems.push({
        key: 'response',
        icon: Timer,
        text: `Your average response time was ${formatDuration(
          yesterday.avg_response_minutes
        )}.`,
      })
    }
  }

  return (
    <div>
      {greeting ? (
        <h1 className="text-3xl font-bold tracking-tight">{greeting}</h1>
      ) : (
        <Skeleton className="h-9 w-64" />
      )}

      {/* The counts are supplementary — if they fail to load the greeting still
          stands on its own as the page heading. */}
      {!failed && (
        <div className="mt-6 flex flex-col gap-6 sm:flex-row sm:gap-16">
          {data ? (
            <>
              <Section title="Today" items={todayItems} empty="Nothing needs your attention." />
              <Section title="Yesterday" items={yesterdayItems} empty="No activity recorded." />
            </>
          ) : (
            <>
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-16" />
                <Skeleton className="h-4 w-56" />
                <Skeleton className="h-4 w-64" />
                <Skeleton className="h-4 w-48" />
              </div>
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-4 w-52" />
                <Skeleton className="h-4 w-44" />
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
