'use client'

import { useState, useEffect, useCallback } from 'react'
import { motion } from 'framer-motion'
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
import { type Listing, type Lead } from '@/types'
import { DashboardLink } from '@/components/dashboard-navigation-progress'
import { cn, formatPrice } from '@/lib/utils'
import { useBusinessCurrency } from '@/hooks/use-business-currency'
import { getAccessibleBusiness } from '@/lib/business/access'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Skeleton } from '@/components/ui/skeleton'
import { SelectMenu } from '@/components/ui/select-menu'
import { WorkQueue } from '@/components/crm/flow-mode/work-queue'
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

export default function DashboardPage() {
  const { currency } = useBusinessCurrency()
  const [stats, setStats] = useState<Stats>({
    totalAgents: 0,
    upcomingAppointments: 0,
    newLeadsToday: 0,
    availableListings: 0,
  })
  const [deltas, setDeltas] = useState<Deltas>({ agents: null, appointments: null, newLeads: null, availableListings: null })
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [weekData, setWeekData] = useState<WeekAppointment[]>([])
  const [chartRange, setChartRange] = useState<ChartRange>('week')
  const [sourceData, setSourceData] = useState<LeadSource[]>([])
  const [loading, setLoading] = useState(true)
  const [listings, setListings] = useState<Listing[]>([])
  const [clients, setClients] = useState<Lead[]>([])
  const [chatLogs, setChatLogs] = useState<ChatLog[]>([])

  const fetchData = useCallback(async (range: ChartRange) => {
    const supabase = createClient()

    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    const business = await getAccessibleBusiness(supabase, user, 'id')

    if (!business) {
      setLoading(false)
      return
    }

    const todayStart = startOfDay(new Date())
    const tomorrowStart = addDays(todayStart, 1)
    const yesterdayStart = addDays(todayStart, -1)

    const [agentsRes, appointmentsRes, newLeadsTodayRes, availableListingsRes] = await Promise.all([
      supabase.from('agents').select('id', { count: 'exact', head: true }).eq('business_id', business.id),
      supabase.from('appointments').select('id', { count: 'exact', head: true })
        .eq('business_id', business.id)
        .gte('scheduled_at', new Date().toISOString()),
      supabase.from('leads').select('id', { count: 'exact', head: true })
        .eq('business_id', business.id)
        .gte('created_at', todayStart.toISOString())
        .lt('created_at', tomorrowStart.toISOString()),
      supabase.from('listings').select('id', { count: 'exact', head: true })
        .eq('business_id', business.id)
        .eq('status', 'available'),
    ])

    setStats({
      totalAgents: agentsRes.count ?? 0,
      upcomingAppointments: appointmentsRes.count ?? 0,
      newLeadsToday: newLeadsTodayRes.count ?? 0,
      availableListings: availableListingsRes.count ?? 0,
    })

    const now30 = new Date()
    const windowStart = new Date(now30.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString()
    const priorStart = new Date(now30.getTime() - 60 * 24 * 60 * 60 * 1000).toISOString()

    const countBetween = async (table: string, from: string, to: string) => {
      const { count } = await supabase
        .from(table)
        .select('id', { count: 'exact', head: true })
        .eq('business_id', business.id)
        .gte('created_at', from)
        .lt('created_at', to)
      return count ?? 0
    }

    const [
      agentsRecent, agentsPrior,
      apptRecent, apptPrior,
      newLeadsYesterday,
    ] = await Promise.all([
      countBetween('agents', windowStart, now30.toISOString()),
      countBetween('agents', priorStart, windowStart),
      countBetween('appointments', windowStart, now30.toISOString()),
      countBetween('appointments', priorStart, windowStart),
      countBetween('leads', yesterdayStart.toISOString(), todayStart.toISOString()),
    ])

    setDeltas({
      agents: agentsRecent - agentsPrior,
      appointments: apptRecent - apptPrior,
      newLeads: (newLeadsTodayRes.count ?? 0) - newLeadsYesterday,
      availableListings: null,
    })

    const { data: recentAppointments } = await supabase
      .from('appointments')
      .select('id, lead_name, scheduled_at, status, lead_phone')
      .eq('business_id', business.id)
      .order('scheduled_at', { ascending: false })
      .limit(5)

    setAppointments(recentAppointments ?? [])

    const now = new Date()
    const isMonth = range === 'month'
    const rangeStart = isMonth ? startOfMonth(now) : startOfDay(now)
    const rangeEnd = isMonth ? endOfMonth(now) : endOfDay(addDays(rangeStart, 6))
    const rangeDays = eachDayOfInterval({ start: rangeStart, end: rangeEnd })

    const { data: rangeAppointments } = await supabase
      .from('appointments')
      .select('scheduled_at')
      .eq('business_id', business.id)
      .gte('scheduled_at', rangeStart.toISOString())
      .lte('scheduled_at', rangeEnd.toISOString())

    // Keyed by calendar date, not weekday name: across a month the same
    // weekday recurs four or five times, so 'EEE' would collapse them all
    // into one bucket.
    const appointmentCounts: Record<string, number> = {}
    rangeDays.forEach((day) => {
      appointmentCounts[format(day, 'yyyy-MM-dd')] = 0
    })
    ;(rangeAppointments ?? []).forEach((apt: { scheduled_at: string }) => {
      const key = format(new Date(apt.scheduled_at), 'yyyy-MM-dd')
      if (key in appointmentCounts) {
        appointmentCounts[key]++
      }
    })
    setWeekData(rangeDays.map((day) => ({
      // A month of 'MMM d' labels will not fit, so only some are drawn — the
      // tick formatter below thins them out.
      name: isMonth ? format(day, 'd') : format(day, 'EEE'),
      fullDate: format(day, 'MMM d'),
      appointments: appointmentCounts[format(day, 'yyyy-MM-dd')],
    })))

    const { data: leads } = await supabase
      .from('leads')
      .select('source')
      .eq('business_id', business.id)

    const sourceCounts: Record<string, number> = {}
    ;(leads ?? []).forEach((lead: { source: string | null }) => {
      const src = lead.source || 'Unknown'
      sourceCounts[src] = (sourceCounts[src] || 0) + 1
    })
    const totalLeads = Object.values(sourceCounts).reduce((a, b) => a + b, 0)
    const sorted = Object.entries(sourceCounts)
      .map(([name, count]) => ({ name, count, percentage: totalLeads ? Math.round((count / totalLeads) * 100) : 0 }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6)
    setSourceData(sorted)

    const { data: recentListings } = await supabase
      .from('listings')
      .select('*')
      .eq('business_id', business.id)
      .order('is_featured', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(10)

    setListings(recentListings ?? [])

    const { data: recentClients } = await supabase
      .from('leads')
      .select('*')
      .eq('business_id', business.id)
      .order('created_at', { ascending: false })
      .limit(8)

    setClients(recentClients ?? [])

    const { data: recentChatLogs } = await supabase
      .from('chat_logs')
      .select('*')
      .eq('business_id', business.id)
      .order('created_at', { ascending: false })
      .limit(8)

    setChatLogs(recentChatLogs ?? [])

    setLoading(false)
  }, [])

  useEffect(() => {
    fetchData(chartRange)
  }, [fetchData, chartRange])

  const statCards = [
    { label: 'Total Agents', value: stats.totalAgents, icon: Bot, delta: deltas.agents, unit: 'Agents', fallback: 'No change this month' },
    { label: 'Viewings Scheduled', value: stats.upcomingAppointments, icon: Calendar, delta: deltas.appointments, unit: 'Viewings', fallback: 'Next 7 days' },
    { label: 'New Leads Today', value: stats.newLeadsToday, icon: UserCheck, delta: deltas.newLeads, unit: 'vs yesterday', fallback: 'Same as yesterday' },
    { label: 'Available Listings', value: stats.availableListings, icon: Building2, delta: deltas.availableListings, unit: 'Listings', fallback: 'Currently available' },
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
    <div className="space-y-8 animate-in fade-in duration-700">
      {/* The brief carries the page heading — its greeting replaces the old
          static "Dashboard Overview" title and welcome subtitle. */}
      <TodaysBrief />
      <WorkQueue />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((card, i) => {
          const Icon = card.icon
          return (
            <motion.div
              key={card.label}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.1 }}
            >
              <Card className="hover:shadow-md transition-shadow">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">
                    {card.label}
                  </CardTitle>
                  <Icon className="h-4 w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold">
                    {loading ? <Skeleton className="h-8 w-16" /> : card.value}
                  </div>
                  <StatDelta delta={card.delta} unit={card.unit} fallback={card.fallback} loading={loading} />
                </CardContent>
              </Card>
            </motion.div>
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

          {loading ? (
            <Skeleton className="w-full flex-1 min-h-[370px] rounded-[20px]" />
          ) : (
            <CrmPeakChart
              className="flex-1"
              height={370}
              fillHeight
              points={weekData.map(day => ({ label: day.fullDate, value: day.appointments }))}
              value={weekData.reduce((sum, day) => sum + day.appointments, 0)}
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

          {loading ? (
            <Skeleton className="w-full flex-1 min-h-[370px] rounded-[20px]" />
          ) : sourceData.length === 0 ? (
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
              <DashboardLink href="/admin/calendar">
                View Calendar <ArrowUpRight className="w-3 h-3" />
              </DashboardLink>
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y">
              {loading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="p-4 flex items-center gap-4">
                    <Skeleton className="w-10 h-10 rounded-full" />
                    <div className="flex-1 space-y-2">
                      <Skeleton className="h-4 w-32" />
                      <Skeleton className="h-3 w-48" />
                    </div>
                  </div>
                ))
              ) : appointments.length === 0 ? (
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
              <DashboardLink href="/admin/logs">
                Full History <ArrowUpRight className="w-3 h-3" />
              </DashboardLink>
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y">
              {loading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="p-4 flex items-center gap-4">
                    <Skeleton className="w-10 h-10 rounded-full" />
                    <div className="flex-1 space-y-2">
                      <Skeleton className="h-4 w-32" />
                      <Skeleton className="h-3 w-48" />
                    </div>
                  </div>
                ))
              ) : chatLogs.length === 0 ? (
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
              <DashboardLink href="/admin/listings">Manage</DashboardLink>
            </Button>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {listings.slice(0, 3).map(listing => (
                <div key={listing.id} className="flex items-center gap-3 group">
                  <div className="w-12 h-12 rounded-lg bg-muted overflow-hidden flex-shrink-0">
                    {listing.photos?.[0] ? (
                      <img src={listing.photos[0]} alt="" className="w-full h-full object-cover group-hover:scale-110 transition-transform" />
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
              {listings.length === 0 && <p className="text-sm text-muted-foreground text-center py-4">No listings active</p>}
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

          {loading ? (
            <Skeleton className="w-full h-[260px] rounded-[20px]" />
          ) : (
            <CrmPeakChart
              height={250}
              collapsibleData={false}
              points={[
                { label: 'Available', value: listings.filter(l => l.status === 'available').length },
                { label: 'Sold/Rented', value: listings.filter(l => ['sold', 'rented'].includes(l.status)).length },
                { label: 'Pending', value: listings.filter(l => l.status === 'pending').length },
              ]}
              value={listings.filter(l => ['available', 'sold', 'rented', 'pending'].includes(l.status)).length}
              valueLabel="listings"
              title="Listing status"
              caption="From recent listings"
              updatedText="Status comparison"
            />
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Available', value: listings.filter(l => l.status === 'available').length, dot: '--chart-1' },
              { label: 'Contracted', value: listings.filter(l => ['sold', 'rented', 'pending'].includes(l.status)).length, dot: '--chart-2' },
              { label: 'Leads Converted', value: clients.filter(c => c.status === 'converted').length, dot: '--chart-4' },
              { label: 'Active Agents', value: stats.totalAgents, dot: '--chart-3' },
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
