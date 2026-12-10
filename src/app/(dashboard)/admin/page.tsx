'use client'

import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  Bot,
  Calendar,
  Users,
  UserCheck,
  TrendingUp,
  TrendingDown,
  Clock,
  Home,
  Building2,
  MessageCircle,
  ArrowUpRight,
  Globe,
  Search,
  Share2,
  Mail,
  Link2,
  MousePointer,
} from 'lucide-react'
import { CrmPeakChart } from '@/components/ui/crm-peak-chart'
import { createClient } from '@/lib/supabase/client'
import {
  format,
  addDays,
  endOfDay,
  startOfDay,
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
} from 'date-fns'
import type { Listing } from '@/types'
import Link from 'next/link'
import { cn, formatPrice } from '@/lib/utils'
import { useBusinessCurrency } from '@/hooks/use-business-currency'
import { getAccessibleBusiness } from '@/lib/business/access'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Skeleton } from '@/components/ui/skeleton'
import { SelectMenu } from '@/components/ui/select-menu'
import { TodaysBrief } from './todays-brief'

interface Stats {
  totalAgents: number
  upcomingAppointments: number
  newLeadsToday: number
  availableListings: number
}

interface Deltas {
  agents: number | null
  appointments: number | null
  newLeads: number | null
  availableListings: number | null
}

interface Appointment {
  id: string
  lead_name: string
  scheduled_at: string
  status: string
  lead_phone: string | null
}

interface WeekAppointment {
  name: string
  appointments: number
  fullDate: string
}

/** Range shown by the Appointments chart. */
type ChartRange = 'week' | 'month'

const RANGE_OPTIONS = [
  { value: 'week', label: 'Next 7 days' },
  { value: 'month', label: 'This month' },
]

interface LeadSource {
  name: string
  count: number
  percentage?: number
}

interface ChatLog {
  id: string
  visitor_name: string | null
  messages: unknown[]
  created_at: string
}

const statusVariant: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  scheduled: "secondary",
  confirmed: "default",
  completed: "outline",
  cancelled: "destructive",
  pending: "secondary",
}

const statusClass: Record<string, string> = {
  scheduled: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400 border-blue-200',
  confirmed: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400 border-emerald-200',
  completed: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-400',
  cancelled: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400 border-red-200',
  pending: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 border-amber-200',
}

function StatDelta({
  delta,
  unit,
  fallback,
  loading,
}: {
  delta: number | null
  unit: string
  fallback: string
  loading: boolean
}) {
  if (loading) {
    return <Skeleton className="h-4 w-24 mt-1" />
  }

  if (delta === null || delta === 0) {
    return <p className="text-xs text-muted-foreground mt-1">{fallback}</p>
  }

  const positive = delta > 0
  const Arrow = positive ? TrendingUp : TrendingDown

  return (
    <p
      className={cn(
        'text-xs font-semibold mt-1 flex items-center gap-1',
        positive
          ? 'text-emerald-600 dark:text-emerald-400'
          : 'text-red-600 dark:text-red-400'
      )}
    >
      <Arrow className="w-3 h-3" />
      {positive ? '+' : '−'}
      {Math.abs(delta)} {unit}
    </p>
  )
}

function getSourceIcon(name: string) {
  const key = name.toLowerCase()
  if (key.includes('ai') || key.includes('bot') || key.includes('chat')) return Bot
  if (key.includes('whatsapp') || key.includes('wa')) return MessageCircle
  if (key.includes('web')) return Globe
  if (key.includes('refer')) return Share2
  if (key.includes('social') || key.includes('instagram') || key.includes('facebook')) return MousePointer
  if (key.includes('google') || key.includes('search')) return Search
  if (key.includes('direct')) return Link2
  if (key.includes('email')) return Mail
  return Users
}

const KNOWN_SOURCE_LABELS: Record<string, string> = {
  ai_chat: 'AI Chat',
  aichat: 'AI Chat',
  whatsapp: 'WhatsApp',
  website: 'Website',
  social: 'Social',
  referral: 'Referral',
  google: 'Google',
  direct: 'Direct',
  email: 'Email',
  unknown: 'Unknown',
}

function formatSourceLabel(name: string): string {
  const normalized = name.trim().toLowerCase()
  if (KNOWN_SOURCE_LABELS[normalized]) return KNOWN_SOURCE_LABELS[normalized]
  if (!name.includes('_') && !name.includes('-')) return name
  return name
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
}

type ListingSummary = Pick<Listing, 'id' | 'title' | 'price' | 'photos' | 'status'>

export default function DashboardPage() {
  const { currency } = useBusinessCurrency()
  const [businessId, setBusinessId] = useState<string | null | undefined>(undefined)
  const [stats, setStats] = useState<Stats | null>(null)
  const [deltas, setDeltas] = useState<Deltas | null>(null)
  const [appointments, setAppointments] = useState<Appointment[] | null>(null)
  const [chartRange, setChartRange] = useState<ChartRange>('week')
  const [chart, setChart] = useState<{ range: ChartRange; days: WeekAppointment[] } | null>(null)
  const [sourceData, setSourceData] = useState<LeadSource[] | null>(null)
  const [listings, setListings] = useState<ListingSummary[] | null>(null)
  const [convertedLeads, setConvertedLeads] = useState<number | null>(null)
  const [chatLogs, setChatLogs] = useState<ChatLog[] | null>(null)

  useEffect(() => {
    let active = true
    async function resolveBusiness() {
      const supabase: SupabaseClient | null = createClient()
      if (!supabase) {
        if (active) setBusinessId(null)
        return
      }
      const { data: { user } } = await supabase.auth.getUser()
      const business = user ? await getAccessibleBusiness(supabase, user, 'id') : null
      if (active) setBusinessId(business?.id ?? null)
    }
    void resolveBusiness().catch(() => { if (active) setBusinessId(null) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!businessId) return

    const supabase: SupabaseClient | null = createClient()
    if (!supabase) return
    const controller = new AbortController()
    const { signal } = controller
    const now = new Date()
    const todayStart = startOfDay(now)
    const tomorrowStart = addDays(todayStart, 1)
    const yesterdayStart = addDays(todayStart, -1)
    const windowStart = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString()
    const priorStart = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000).toISOString()

    const count = (table: string) => supabase.from(table)
      .select('id', { count: 'exact', head: true }).eq('business_id', businessId)
    const countBetween = (table: string, from: string, to: string) => count(table)
      .gte('created_at', from).lt('created_at', to).abortSignal(signal)
    const newLeadsToday = Promise.resolve(countBetween('leads', todayStart.toISOString(), tomorrowStart.toISOString()))

    void Promise.all([
      count('agents').abortSignal(signal),
      count('appointments').gte('scheduled_at', now.toISOString()).abortSignal(signal),
      newLeadsToday,
      count('listings').eq('status', 'available').abortSignal(signal),
    ]).then(([agents, upcoming, leads, available]) => {
      if (!signal.aborted) setStats({
        totalAgents: agents.count ?? 0,
        upcomingAppointments: upcoming.count ?? 0,
        newLeadsToday: leads.count ?? 0,
        availableListings: available.count ?? 0,
      })
    })

    void Promise.all([
      countBetween('agents', windowStart, now.toISOString()),
      countBetween('agents', priorStart, windowStart),
      countBetween('appointments', windowStart, now.toISOString()),
      countBetween('appointments', priorStart, windowStart),
      newLeadsToday,
      countBetween('leads', yesterdayStart.toISOString(), todayStart.toISOString()),
    ]).then(([agentsRecent, agentsPrior, apptRecent, apptPrior, today, yesterday]) => {
      if (!signal.aborted) setDeltas({
        agents: (agentsRecent.count ?? 0) - (agentsPrior.count ?? 0),
        appointments: (apptRecent.count ?? 0) - (apptPrior.count ?? 0),
        newLeads: (today.count ?? 0) - (yesterday.count ?? 0),
        availableListings: null,
      })
    })

    void supabase.from('appointments').select('id, lead_name, scheduled_at, status, lead_phone')
      .eq('business_id', businessId).order('scheduled_at', { ascending: false }).limit(5)
      .abortSignal(signal).then(({ data }) => {
        if (!signal.aborted) setAppointments(data ?? [])
      })

    void supabase.from('leads').select('source').eq('business_id', businessId)
      .abortSignal(signal).then(({ data }) => {
        if (signal.aborted) return
        const counts = new Map<string, number>()
        for (const lead of data ?? []) {
          const source = lead.source || 'Unknown'
          counts.set(source, (counts.get(source) ?? 0) + 1)
        }
        const total = data?.length ?? 0
        setSourceData(Array.from(counts, ([name, count]) => ({
          name, count, percentage: total ? Math.round((count / total) * 100) : 0,
        })).sort((a, b) => b.count - a.count).slice(0, 6))
      })

    void supabase.from('listings').select('id, title, price, photos, status')
      .eq('business_id', businessId).order('is_featured', { ascending: false })
      .order('created_at', { ascending: false }).limit(10).abortSignal(signal).then(({ data }) => {
        if (!signal.aborted) setListings(data ?? [])
      })

    void supabase.from('leads').select('status').eq('business_id', businessId)
      .order('created_at', { ascending: false }).limit(8).abortSignal(signal).then(({ data }) => {
        if (!signal.aborted) setConvertedLeads((data ?? []).filter(lead => lead.status === 'converted').length)
      })

    void supabase.from('chat_logs').select('id, visitor_name, messages, created_at')
      .eq('business_id', businessId).order('created_at', { ascending: false }).limit(5)
      .abortSignal(signal).then(({ data }) => {
        if (!signal.aborted) setChatLogs(data ?? [])
      })

    return () => controller.abort()
  }, [businessId])

  useEffect(() => {
    if (!businessId) return

    const controller = new AbortController()
    const now = new Date()
    const isMonth = chartRange === 'month'
    const rangeStart = isMonth ? startOfMonth(now) : startOfDay(now)
    const rangeEnd = isMonth ? endOfMonth(now) : endOfDay(addDays(rangeStart, 6))
    const supabase: SupabaseClient | null = createClient()
    if (!supabase) return

    void supabase.from('appointments').select('scheduled_at')
      .eq('business_id', businessId)
      .gte('scheduled_at', rangeStart.toISOString())
      .lte('scheduled_at', rangeEnd.toISOString())
      .abortSignal(controller.signal).then(({ data }) => {
        if (controller.signal.aborted) return
        const counts = new Map<string, number>()
        for (const appointment of data ?? []) {
          const key = format(new Date(appointment.scheduled_at), 'yyyy-MM-dd')
          counts.set(key, (counts.get(key) ?? 0) + 1)
        }
        setChart({
          range: chartRange,
          days: eachDayOfInterval({ start: rangeStart, end: rangeEnd }).map(day => ({
            name: isMonth ? format(day, 'd') : format(day, 'EEE'),
            fullDate: format(day, 'MMM d'),
            appointments: counts.get(format(day, 'yyyy-MM-dd')) ?? 0,
          })),
        })
      })

    return () => controller.abort()
  }, [businessId, chartRange])

  const weekData = chart?.range === chartRange ? chart.days : null
  const hasBusinessOrPending = businessId !== null

  const statCards = [
    { label: 'Total Agents', value: stats?.totalAgents ?? 0, icon: Bot, delta: deltas?.agents ?? null, unit: 'Agents', fallback: 'No change this month' },
    { label: 'Viewings Scheduled', value: stats?.upcomingAppointments ?? 0, icon: Calendar, delta: deltas?.appointments ?? null, unit: 'Viewings', fallback: 'Next 7 days' },
    { label: 'New Leads Today', value: stats?.newLeadsToday ?? 0, icon: UserCheck, delta: deltas?.newLeads ?? null, unit: 'vs yesterday', fallback: 'Same as yesterday' },
    { label: 'Available Listings', value: stats?.availableListings ?? 0, icon: Building2, delta: deltas?.availableListings ?? null, unit: 'Listings', fallback: 'Currently available' },
  ]

  function timeAgo(date: string) {
    const seconds = Math.floor((new Date().getTime() - new Date(date).getTime()) / 1000)
    if (seconds < 60) return `${seconds}s ago`
    const minutes = Math.floor(seconds / 60)
    if (minutes < 60) return `${minutes}m ago`
    const hours = Math.floor(minutes / 60)
    if (hours < 24) return `${hours}h ago`
    const days = Math.floor(hours / 24)
    if (days < 30) return `${days}d ago`
    return format(new Date(date), 'MMM d')
  }

  const trafficColorVars = [
    '--chart-1',
    '--chart-2',
    '--chart-3',
    '--chart-4',
    '--chart-5',
    '--muted-foreground',
  ]

  return (
    <div className="space-y-8">
      {/* The brief carries the page heading — its greeting replaces the old
          static "Dashboard Overview" title and welcome subtitle. */}
      <TodaysBrief />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((card) => {
          const Icon = card.icon
          return (
            <Card key={card.label}>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  {card.label}
                </CardTitle>
                <Icon className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">
                  {!stats && hasBusinessOrPending ? <Skeleton className="h-8 w-16" /> : card.value}
                </div>
                <StatDelta delta={card.delta} unit={card.unit} fallback={card.fallback} loading={!deltas && hasBusinessOrPending} />
              </CardContent>
            </Card>
          )
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-7 gap-6 items-stretch">
        {/* Appointments — Frameless wide & tall hero graph widget */}
        <section className="lg:col-span-4 flex flex-col gap-3.5 min-w-0">
          <div className="flex items-start justify-between gap-3 px-0.5">
            <div>
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-primary" />
                <h2 className="text-base font-semibold leading-none tracking-tight">Appointments</h2>
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                {chartRange === 'month'
                  ? 'Appointments scheduled per day this month'
                  : 'Appointments scheduled over the next 7 days'}
              </p>
            </div>
            <SelectMenu
              size="sm"
              className="w-[136px] shrink-0"
              aria-label="Appointments range"
              value={chartRange}
              options={RANGE_OPTIONS}
              onChange={(value) => setChartRange(value as ChartRange)}
            />
          </div>

          {!weekData && hasBusinessOrPending ? (
            <Skeleton className="w-full flex-1 min-h-[370px] rounded-[20px]" />
          ) : (
            <CrmPeakChart
              className="flex-1"
              height={370}
              fillHeight
              points={(weekData ?? []).map(day => ({ label: day.fullDate, value: day.appointments }))}
              value={(weekData ?? []).reduce((sum, day) => sum + day.appointments, 0)}
              valueLabel="appointments"
              title="Appointments"
              caption={chartRange === 'month' ? 'Scheduled this month' : 'Scheduled in the next 7 days'}
              updatedText="Scheduled per day"
            />
          )}
        </section>

        {/* Traffic Sources — Frameless graph widget + polished source breakdown */}
        <section className="lg:col-span-3 flex flex-col gap-3.5 min-w-0">
          <div className="flex items-start justify-between gap-3 px-0.5">
            <div>
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-primary" />
                <h2 className="text-base font-semibold leading-none tracking-tight">Traffic Sources</h2>
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">Where your leads are coming from</p>
            </div>
            <Badge variant="secondary" className="gap-1 shrink-0">
              <Clock className="w-3 h-3" /> Live
            </Badge>
          </div>

          {!sourceData && hasBusinessOrPending ? (
            <Skeleton className="w-full flex-1 min-h-[370px] rounded-[20px]" />
          ) : !sourceData?.length ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-[20px] border border-dashed bg-card/50 py-14 text-center">
              <Users className="w-10 h-10 text-muted-foreground/30 mb-3" />
              <p className="text-sm font-medium text-muted-foreground">No traffic data recorded</p>
              <p className="mt-1 text-xs text-muted-foreground/70">Lead channels will appear here once captured</p>
            </div>
          ) : (
            <div className="flex flex-1 flex-col gap-3">
              <CrmPeakChart
                height={250}
                collapsibleData={false}
                points={sourceData.map(source => ({ label: formatSourceLabel(source.name), value: source.count }))}
                value={sourceData.reduce((sum, source) => sum + source.count, 0)}
                valueLabel="leads"
                title="Leads by source"
                caption="Top sources shown below"
                updatedText="Source comparison"
              />

              <div className="overflow-hidden rounded-xl border border-border/80 bg-card shadow-sm">
                <div className="divide-y divide-border/50">
                  {sourceData.map((source, idx) => {
                    const Icon = getSourceIcon(source.name)
                    const colorVar = trafficColorVars[idx % trafficColorVars.length]
                    const pct = source.percentage ?? 0
                    return (
                      <div key={source.name} className="flex items-center gap-3 px-3.5 py-2.5 transition-colors hover:bg-muted/35">
                        <div
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                          style={{
                            backgroundColor: `hsl(var(${colorVar}) / 0.14)`,
                            color: `hsl(var(${colorVar}))`,
                          }}
                        >
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-semibold text-foreground">
                              {formatSourceLabel(source.name)}
                            </span>
                            <div className="flex items-center gap-2 shrink-0 tabular-nums">
                              <span className="text-[11px] text-muted-foreground">
                                {source.count} {source.count === 1 ? 'lead' : 'leads'}
                              </span>
                              <span className="min-w-[2.25rem] rounded-md bg-muted px-1.5 py-0.5 text-right text-[11px] font-semibold text-foreground">
                                {pct}%
                              </span>
                            </div>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted/80">
                            <div
                              className="h-full rounded-full transition-all duration-500"
                              style={{
                                width: `${Math.max(pct, source.count > 0 ? 3 : 0)}%`,
                                backgroundColor: `hsl(var(${colorVar}))`,
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-border/60 bg-muted/25 px-3.5 py-2 text-xs">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <TrendingUp className="w-3.5 h-3.5 text-primary" /> Top performer
                  </span>
                  <span className="font-semibold text-foreground">
                    {formatSourceLabel(sourceData[0]?.name || '')} — {sourceData[0]?.percentage}% of traffic
                  </span>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="overflow-hidden">
          <CardHeader className="border-b bg-muted/20 flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">Recent Appointments</CardTitle>
            <Button variant="ghost" size="sm" asChild className="h-7 text-xs gap-1">
              <Link href="/admin/calendar">
                View Calendar <ArrowUpRight className="w-3 h-3" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y">
              {!appointments && hasBusinessOrPending ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="p-4 flex items-center gap-4">
                    <Skeleton className="w-10 h-10 rounded-full" />
                    <div className="flex-1 space-y-2">
                      <Skeleton className="h-4 w-32" />
                      <Skeleton className="h-3 w-48" />
                    </div>
                  </div>
                ))
              ) : !appointments?.length ? (
                <div className="p-12 text-center text-sm text-muted-foreground">No recent activity</div>
              ) : (
                appointments.map((apt) => (
                  <div key={apt.id} className="p-4 flex items-center justify-between hover:bg-muted/30 transition-colors">
                    <div className="flex items-center gap-3">
                      <Avatar className="w-10 h-10">
                        <AvatarFallback className="bg-primary/10 text-primary font-bold text-xs">
                          {apt.lead_name[0]}
                        </AvatarFallback>
                      </Avatar>
                      <div>
                        <p className="text-sm font-medium leading-none">{apt.lead_name}</p>
                        <p className="text-xs text-muted-foreground mt-1">
                          {format(new Date(apt.scheduled_at), 'MMMM d, h:mm a')}
                        </p>
                      </div>
                    </div>
                    <Badge variant={statusVariant[apt.status] || "secondary"} className={cn("text-[10px] uppercase tracking-wider", statusClass[apt.status])}>
                      {apt.status}
                    </Badge>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="overflow-hidden">
          <CardHeader className="border-b bg-muted/20 flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">Chat Logs</CardTitle>
            <Button variant="ghost" size="sm" asChild className="h-7 text-xs gap-1">
              <Link href="/admin/logs">
                Full History <ArrowUpRight className="w-3 h-3" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y">
              {!chatLogs && hasBusinessOrPending ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="p-4 flex items-center gap-4">
                    <Skeleton className="w-10 h-10 rounded-full" />
                    <div className="flex-1 space-y-2">
                      <Skeleton className="h-4 w-32" />
                      <Skeleton className="h-3 w-48" />
                    </div>
                  </div>
                ))
              ) : !chatLogs?.length ? (
                <div className="p-12 text-center text-sm text-muted-foreground">No chat logs yet</div>
              ) : (
                chatLogs.slice(0, 5).map((log) => {
                  const msgCount = Array.isArray(log.messages) ? log.messages.length : 0
                  return (
                    <div key={log.id} className="p-4 flex items-center justify-between hover:bg-muted/30 transition-colors">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-full bg-muted flex items-center justify-center">
                          <MessageCircle className="w-4 h-4 text-muted-foreground" />
                        </div>
                        <div>
                          <p className="text-sm font-medium leading-none">{log.visitor_name || 'Anonymous Visitor'}</p>
                          <p className="text-xs text-muted-foreground mt-1">{timeAgo(log.created_at)}</p>
                        </div>
                      </div>
                      <Badge variant="outline" className="text-xs font-medium">
                        {msgCount} messages
                      </Badge>
                    </div>
                  )
                })
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base flex items-center gap-2"><Building2 className="w-4 h-4" /> Listings</CardTitle>
            <Button variant="link" size="sm" asChild className="h-7 text-xs p-0">
              <Link href="/admin/listings">Manage</Link>
            </Button>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {!listings && hasBusinessOrPending && <Skeleton className="h-12 w-full" />}
              {listings?.slice(0, 3).map(listing => (
                <div key={listing.id} className="flex items-center gap-3 group">
                  <div className="w-12 h-12 rounded-lg bg-muted overflow-hidden flex-shrink-0">
                    {listing.photos?.[0] ? (
                      <img src={listing.photos[0]} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center"><Home className="w-5 h-5 text-muted/30" /></div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate">{listing.title}</p>
                    <p className="text-xs text-primary font-bold">{formatPrice(listing.price, currency)}</p>
                  </div>
                </div>
              ))}
              {((!listings && !hasBusinessOrPending) || listings?.length === 0) && <p className="text-sm text-muted-foreground text-center py-4">No listings active</p>}
            </div>
          </CardContent>
        </Card>

        <section className="lg:col-span-2 flex flex-col gap-3.5 min-w-0">
          <div className="flex items-center justify-between gap-3 px-0.5">
            <div>
              <div className="flex items-center gap-2">
                <ArrowUpRight className="w-4 h-4 text-primary" />
                <h2 className="text-base font-semibold leading-none tracking-tight">Market Share</h2>
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">Portfolio status and conversion snapshot</p>
            </div>
            <Badge variant="outline" className="text-[10px] uppercase tracking-widest shrink-0">Real-time</Badge>
          </div>

          {hasBusinessOrPending && (!listings || convertedLeads === null || !stats) ? (
            <Skeleton className="w-full h-[260px] rounded-[20px]" />
          ) : (
            <CrmPeakChart
              height={250}
              collapsibleData={false}
              points={[
                { label: 'Available', value: (listings ?? []).filter(l => l.status === 'available').length },
                { label: 'Sold/Rented', value: (listings ?? []).filter(l => ['sold', 'rented'].includes(l.status)).length },
                { label: 'Pending', value: (listings ?? []).filter(l => l.status === 'pending').length },
              ]}
              value={(listings ?? []).filter(l => ['available', 'sold', 'rented', 'pending'].includes(l.status)).length}
              valueLabel="listings"
              title="Listing status"
              caption="From recent listings"
              updatedText="Status comparison"
            />
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Available', value: (listings ?? []).filter(l => l.status === 'available').length, dot: '--chart-1' },
              { label: 'Contracted', value: (listings ?? []).filter(l => ['sold', 'rented', 'pending'].includes(l.status)).length, dot: '--chart-2' },
              { label: 'Leads Converted', value: convertedLeads ?? 0, dot: '--chart-4' },
              { label: 'Active Agents', value: stats?.totalAgents ?? 0, dot: '--chart-3' },
            ].map((metric) => (
              <div
                key={metric.label}
                className="rounded-xl border border-border/80 bg-card px-3.5 py-3 shadow-sm transition-colors hover:bg-muted/30"
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: `hsl(var(${metric.dot}))` }}
                  />
                  <span className="truncate text-[11px] font-medium text-muted-foreground">{metric.label}</span>
                </div>
                <p className="mt-1.5 text-xl font-bold tabular-nums tracking-tight">{metric.value}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
