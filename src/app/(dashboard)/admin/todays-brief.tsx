'use client'

/**
 * Today's Brief — the first thing on the dashboard.
 *
 * A plain-language summary of what needs attention now and how yesterday went.
 * Deliberately text-first: no charts, no status dots, no decoration. Every row
 * is a real number pulled from the workspace, and rows that would read as
 * "0 something" are dropped rather than displayed as noise.
 *
 * The greeting and the day boundaries both come from the browser, so a viewer
 * in Dubai and one in London see their own morning and their own "yesterday".
 * Everything is recomputed on mount, so a refresh is always current.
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
import { createClient } from '@/lib/supabase/client'
import { Card, CardContent } from '@/components/ui/card'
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
  value: string
  label: string
  href?: string
}

/**
 * Morning and afternoon greet by name; evenings close the day out instead of
 * opening it, because a 9pm "good evening" reads like a prompt to start work.
 */
function greetingFor(hour: number, name: string | null): string {
  if (hour < 12) return name ? `Good morning, ${name}` : 'Good morning'
  if (hour < 17) return name ? `Good afternoon, ${name}` : 'Good afternoon'
  return name ? `Nice work today, ${name}` : 'Nice work today'
}

/** "Mahad Javed" / "mahad@estatecall.com" → "Mahad". */
function firstNameOf(metadata: Record<string, unknown>, email: string | undefined): string | null {
  const full =
    (typeof metadata.full_name === 'string' && metadata.full_name) ||
    (typeof metadata.name === 'string' && metadata.name) ||
    ''
  const fromName = full.trim().split(/\s+/)[0]
  if (fromName) return fromName

  const handle = (email || '').split('@')[0].split(/[._-]/)[0]
  if (!handle) return null
  return handle.charAt(0).toUpperCase() + handle.slice(1)
}

function plural(count: number, singular: string, pluralForm = `${singular}s`) {
  return count === 1 ? singular : pluralForm
}

function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours}h ${rest}m` : `${hours}h`
}

function BriefRow({ item }: { item: BriefItem }) {
  const Icon = item.icon
  const body = (
    <>
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <span className="text-sm leading-snug">
        <span className="font-semibold tabular-nums">{item.value}</span>{' '}
        <span className="text-muted-foreground">{item.label}</span>
      </span>
    </>
  )

  if (!item.href) {
    return <li className="flex items-start gap-2.5">{body}</li>
  }

  return (
    <li>
      <Link
        href={item.href}
        className="flex items-start gap-2.5 rounded-md py-0.5 transition-colors hover:text-foreground [&_svg]:hover:text-foreground"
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
      <p className="mb-2.5 text-[11px] font-medium uppercase tracking-widest text-muted-foreground">
        {title}
      </p>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => (
            <BriefRow key={item.key} item={item} />
          ))}
        </ul>
      )}
    </div>
  )
}

export function TodaysBrief() {
  // Rendered empty on the server: the greeting depends on the viewer's clock,
  // so committing to one before hydration would flash the wrong time of day.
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

      const supabase = createClient()
      const { data: auth } = await supabase.auth.getUser()
      if (!active) return
      setGreeting(
        greetingFor(
          now.getHours(),
          auth?.user
            ? firstNameOf((auth.user.user_metadata ?? {}) as Record<string, unknown>, auth.user.email)
            : null
        )
      )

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

  if (failed) return null

  const todayItems: BriefItem[] = []
  const yesterdayItems: BriefItem[] = []

  if (data) {
    const { today, yesterday } = data

    if (today.viewings > 0) {
      todayItems.push({
        key: 'viewings',
        icon: CalendarDays,
        value: String(today.viewings),
        label: `${plural(today.viewings, 'viewing')} scheduled`,
        href: '/admin/calendar',
      })
    }
    if (today.unread_messages > 0) {
      todayItems.push({
        key: 'unread',
        icon: MessageCircle,
        value: String(today.unread_messages),
        label: `unread WhatsApp ${plural(today.unread_messages, 'message')}`,
        href: '/admin/whatsapp',
      })
    }
    if (today.follow_ups > 0) {
      todayItems.push({
        key: 'follow-ups',
        icon: Users,
        value: String(today.follow_ups),
        label: `${plural(today.follow_ups, 'lead')} waiting on follow-up`,
        href: '/admin/leads',
      })
    }
    if (today.unpublished_listings > 0) {
      todayItems.push({
        key: 'listings',
        icon: Building2,
        value: String(today.unpublished_listings),
        label: `${plural(today.unpublished_listings, 'listing')} not published`,
        href: '/admin/listings',
      })
    }

    if (yesterday.viewings_completed > 0) {
      yesterdayItems.push({
        key: 'completed',
        icon: CalendarCheck,
        value: String(yesterday.viewings_completed),
        label: `${plural(yesterday.viewings_completed, 'viewing')} completed`,
        href: '/admin/appointments',
      })
    }
    if (yesterday.new_leads > 0) {
      yesterdayItems.push({
        key: 'new-leads',
        icon: UserPlus,
        value: `+${yesterday.new_leads}`,
        label: `new ${plural(yesterday.new_leads, 'lead')}`,
        href: '/admin/leads',
      })
    }
    if (yesterday.avg_response_minutes !== null) {
      yesterdayItems.push({
        key: 'response',
        icon: Timer,
        value: formatDuration(yesterday.avg_response_minutes),
        label: 'average reply time',
      })
    }
  }

  return (
    <Card>
      <CardContent className="p-6">
        {greeting ? (
          <h2 className="text-lg font-semibold tracking-tight">{greeting}</h2>
        ) : (
          <Skeleton className="h-6 w-52" />
        )}

        <div className="mt-5 flex flex-col gap-6 sm:flex-row sm:gap-10">
          {data ? (
            <>
              <Section title="Today" items={todayItems} empty="Nothing needs your attention." />
              <div className="hidden w-px self-stretch bg-border sm:block" />
              <Section title="Yesterday" items={yesterdayItems} empty="No activity recorded." />
            </>
          ) : (
            <>
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-4 w-44" />
                <Skeleton className="h-4 w-52" />
                <Skeleton className="h-4 w-40" />
              </div>
              <div className="hidden w-px self-stretch bg-border sm:block" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-4 w-36" />
              </div>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
