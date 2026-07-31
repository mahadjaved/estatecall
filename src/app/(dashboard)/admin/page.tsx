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
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area,
  Legend,
} from 'recharts'
import { useId } from 'react'
import { createClient } from '@/lib/supabase/client'
import { format, startOfWeek, endOfWeek, eachDayOfInterval } from 'date-fns'
import { type Listing, type Lead } from '@/types'
import Link from 'next/link'
import { cn, formatPrice } from '@/lib/utils'
import { useBusinessCurrency } from '@/hooks/use-business-currency'
import { getAccessibleBusiness } from '@/lib/business/access'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { TodaysBrief } from './todays-brief'

interface Stats {
  totalAgents: number
  upcomingAppointments: number
  totalLeads: number
  activeLeads: number
}

interface Deltas {
  agents: number | null
  appointments: number | null
  leads: number | null
  activeLeads: number | null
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

const sourceIcons: Record<string, any> = {
  website: Globe,
  referral: Share2,
  social: MousePointer,
  google: Search,
  direct: Link2,
  email: Mail,
  unknown: Users,
}

function getSourceIcon(name: string) {
  const key = name.toLowerCase()
  if (key.includes('web')) return Globe
  if (key.includes('refer')) return Share2
  if (key.includes('social') || key.includes('instagram') || key.includes('facebook')) return MousePointer
  if (key.includes('google') || key.includes('search')) return Search
  if (key.includes('direct')) return Link2
  if (key.includes('email')) return Mail
  return Users
}

export default function DashboardPage() {
  const { currency } = useBusinessCurrency()
  const chartGradId = useId().replace(/:/g, '')
  const [stats, setStats] = useState<Stats>({
    totalAgents: 0,
    upcomingAppointments: 0,
    totalLeads: 0,
    activeLeads: 0,
  })
  const [deltas, setDeltas] = useState<Deltas>({ agents: null, appointments: null, leads: null, activeLeads: null })
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [weekData, setWeekData] = useState<WeekAppointment[]>([])
  const [sourceData, setSourceData] = useState<LeadSource[]>([])
  const [loading, setLoading] = useState(true)
  const [listings, setListings] = useState<Listing[]>([])
  const [clients, setClients] = useState<Lead[]>([])
  const [chatLogs, setChatLogs] = useState<ChatLog[]>([])

  const fetchData = useCallback(async () => {
    const supabase = createClient()

    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    const business = await getAccessibleBusiness(supabase, user, 'id')

    if (!business) {
      setLoading(false)
      return
    }

    const [agentsRes, appointmentsRes, leadsRes, activeLeadsRes] = await Promise.all([
      supabase.from('agents').select('id', { count: 'exact', head: true }).eq('business_id', business.id),
      supabase.from('appointments').select('id', { count: 'exact', head: true })
        .eq('business_id', business.id)
        .gte('scheduled_at', new Date().toISOString()),
      supabase.from('leads').select('id', { count: 'exact', head: true }).eq('business_id', business.id),
      supabase.from('leads').select('id', { count: 'exact', head: true })
        .eq('business_id', business.id)
        .eq('status', 'new'),
    ])

    setStats({
      totalAgents: agentsRes.count ?? 0,
      upcomingAppointments: appointmentsRes.count ?? 0,
      totalLeads: leadsRes.count ?? 0,
      activeLeads: activeLeadsRes.count ?? 0,
    })

    const now30 = new Date()
    const windowStart = new Date(now30.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString()
    const priorStart = new Date(now30.getTime() - 60 * 24 * 60 * 60 * 1000).toISOString()

    const countBetween = async (table: string, from: string, to: string, extra?: (q: any) => any) => {
      let query = supabase
        .from(table)
        .select('id', { count: 'exact', head: true })
        .eq('business_id', business.id)
        .gte('created_at', from)
        .lt('created_at', to)
      if (extra) query = extra(query)
      const { count } = await query
      return count ?? 0
    }

    const [
      agentsRecent, agentsPrior,
      apptRecent, apptPrior,
      leadsRecent, leadsPrior,
      newLeadsRecent, newLeadsPrior,
    ] = await Promise.all([
      countBetween('agents', windowStart, now30.toISOString()),
      countBetween('agents', priorStart, windowStart),
      countBetween('appointments', windowStart, now30.toISOString()),
      countBetween('appointments', priorStart, windowStart),
      countBetween('leads', windowStart, now30.toISOString()),
      countBetween('leads', priorStart, windowStart),
      countBetween('leads', windowStart, now30.toISOString(), (q: any) => q.eq('status', 'new')),
      countBetween('leads', priorStart, windowStart, (q: any) => q.eq('status', 'new')),
    ])

    setDeltas({
      agents: agentsRecent - agentsPrior,
      appointments: apptRecent - apptPrior,
      leads: leadsRecent - leadsPrior,
      activeLeads: newLeadsRecent - newLeadsPrior,
    })

    const { data: recentAppointments } = await supabase
      .from('appointments')
      .select('id, lead_name, scheduled_at, status, lead_phone')
      .eq('business_id', business.id)
      .order('scheduled_at', { ascending: false })
      .limit(5)

    setAppointments(recentAppointments ?? [])

    const now = new Date()
    const weekStart = startOfWeek(now, { weekStartsOn: 1 })
    const weekEnd = endOfWeek(now, { weekStartsOn: 1 })
    const weekDays = eachDayOfInterval({ start: weekStart, end: weekEnd })

    const { data: weekAppointments } = await supabase
      .from('appointments')
      .select('scheduled_at')
      .eq('business_id', business.id)
      .gte('scheduled_at', weekStart.toISOString())
      .lte('scheduled_at', weekEnd.toISOString())

    const appointmentCounts: Record<string, number> = {}
    weekDays.forEach((day) => {
      appointmentCounts[format(day, 'EEE')] = 0
    })
    ;(weekAppointments ?? []).forEach((apt: { scheduled_at: string }) => {
      const dayName = format(new Date(apt.scheduled_at), 'EEE')
      if (dayName in appointmentCounts) {
        appointmentCounts[dayName]++
      }
    })
    setWeekData(weekDays.map((day) => ({
      name: format(day, 'EEE'),
      fullDate: format(day, 'MMM d'),
      appointments: appointmentCounts[format(day, 'EEE')],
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
    fetchData()
  }, [fetchData])

  const statCards = [
    { label: 'Total Agents', value: stats.totalAgents, icon: Bot, delta: deltas.agents, unit: 'Agents', fallback: 'No change this month' },
    { label: 'Viewings Scheduled', value: stats.upcomingAppointments, icon: Calendar, delta: deltas.appointments, unit: 'Viewings', fallback: 'Next 7 days' },
    { label: 'New Leads', value: stats.activeLeads, icon: UserCheck, delta: deltas.activeLeads, unit: 'Leads', fallback: 'Action required' },
    { label: 'Total Clients', value: stats.totalLeads, icon: Users, delta: deltas.leads, unit: 'Clients', fallback: 'Database size' },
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

  const trafficColors = [
    'hsl(var(--chart-1))',
    'hsl(var(--chart-2))',
    'hsl(var(--chart-3))',
    'hsl(var(--chart-4))',
    'hsl(var(--chart-5))',
    'hsl(var(--muted-foreground))',
  ]

  return (
    <div className="space-y-8 animate-in fade-in duration-700">
      <h1 className="text-3xl font-bold tracking-tight">Dashboard Overview</h1>

      {/* The brief answers "what's happening today", so the old static
          "Welcome back…" subtitle under the title was dropped with it. */}
      <TodaysBrief />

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

      <div className="grid grid-cols-1 lg:grid-cols-7 gap-6">
        {/* Weekly Activity — Area Chart Gradient */}
        <Card className="lg:col-span-4 overflow-hidden">
          <CardHeader className="border-b bg-muted/20">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-primary" />
                  <CardTitle className="text-base">Weekly Activity</CardTitle>
                </div>
              </div>
            <CardDescription>Appointments scheduled per day this week</CardDescription>
          </CardHeader>
          <CardContent className="p-6">
            <div className="h-[300px]">
              {loading ? (
                <Skeleton className="w-full h-full" />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={weekData} margin={{ left: -10, right: 10, top: 10, bottom: 0 }}>
                    <defs>
                      <linearGradient id={`areaGrad-${chartGradId}`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.4} />
                        <stop offset="40%" stopColor="hsl(var(--primary))" stopOpacity={0.15} />
                        <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id={`lineGrad-${chartGradId}`} x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.8} />
                        <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={1} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-muted/30" />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'hsl(var(--card))',
                        border: '1px solid hsl(var(--border))',
                        borderRadius: '12px',
                        color: 'hsl(var(--card-foreground))',
                        boxShadow: '0 8px 30px -10px rgba(0,0,0,0.2)',
                      }}
                      labelStyle={{ color: 'hsl(var(--card-foreground))', fontWeight: 600 }}
                      itemStyle={{ color: 'hsl(var(--card-foreground))' }}
                      formatter={(value: any) => [`${value} appointments`, 'Count']}
                    />
                    <Area
                      type="monotone"
                      dataKey="appointments"
                      stroke={`url(#lineGrad-${chartGradId})`}
                      strokeWidth={2.5}
                      fill={`url(#areaGrad-${chartGradId})`}
                      dot={{ stroke: 'hsl(var(--primary))', strokeWidth: 2, r: 4, fill: 'hsl(var(--background))' }}
                      activeDot={{ r: 6, stroke: 'hsl(var(--primary))', strokeWidth: 2, fill: 'hsl(var(--primary))' }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Traffic Sources — More Intuitive Widget */}
        <Card className="lg:col-span-3 flex flex-col">
          <CardHeader className="border-b bg-muted/20">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-primary" />
                <CardTitle className="text-base">Traffic Sources</CardTitle>
              </div>
              <Badge variant="secondary" className="gap-1">
                <Clock className="w-3 h-3" /> Live
              </Badge>
            </div>
            <CardDescription>Where your leads are coming from</CardDescription>
          </CardHeader>
          <CardContent className="p-6 flex-1 flex flex-col">
            {loading ? (
              <Skeleton className="h-[260px] w-full" />
            ) : sourceData.length === 0 ? (
              <div className="flex flex-col items-center justify-center text-center py-12">
                <Users className="w-12 h-12 text-muted/30 mb-4" />
                <p className="text-sm text-muted-foreground">No traffic data recorded</p>
              </div>
            ) : (
              <div className="space-y-6">
                <div className="h-[180px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={sourceData}
                        innerRadius={55}
                        outerRadius={85}
                        paddingAngle={3}
                        dataKey="count"
                        nameKey="name"
                        stroke="none"
                      >
                        {sourceData.map((_, idx) => (
                          <Cell key={idx} fill={trafficColors[idx % trafficColors.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'hsl(var(--card))',
                          border: '1px solid hsl(var(--border))',
                          borderRadius: '8px',
                          color: 'hsl(var(--card-foreground))',
                        }}
                        labelStyle={{ color: 'hsl(var(--card-foreground))' }}
                        itemStyle={{ color: 'hsl(var(--card-foreground))' }}
                        formatter={(value: any, name: any, props: any) => [`${value} leads (${props.payload.percentage}%)`, props.payload.name]}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>

                <div className="space-y-2.5">
                  {sourceData.map((source, idx) => {
                    const Icon = getSourceIcon(source.name)
                    return (
                      <div key={source.name} className="group flex items-center gap-3 p-2 rounded-lg hover:bg-muted/50 transition-colors">
                        <div
                          className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
                          style={{ backgroundColor: `${trafficColors[idx % trafficColors.length]}15`, color: trafficColors[idx % trafficColors.length] }}
                        >
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-medium truncate">{source.name}</p>
                            <span className="text-xs text-muted-foreground">{source.percentage}%</span>
                          </div>
                          <div className="mt-1.5 flex items-center gap-2">
                            <div className="h-1.5 flex-1 bg-muted rounded-full overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all duration-500"
                                style={{
                                  width: `${source.percentage}%`,
                                  background: trafficColors[idx % trafficColors.length],
                                }}
                              />
                            </div>
                            <span className="text-[11px] text-muted-foreground font-medium min-w-[3ch] text-right">
                              {source.count}
                            </span>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>

                <Separator />
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground flex items-center gap-1">
                    <TrendingUp className="w-3 h-3" /> Top performer
                  </span>
                  <span className="font-medium">
                    {sourceData[0]?.name} — {sourceData[0]?.percentage}% of traffic
                  </span>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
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
              <Link href="/admin/logs">
                Full History <ArrowUpRight className="w-3 h-3" />
              </Link>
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
              <Link href="/admin/listings">Manage</Link>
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

        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base flex items-center gap-2"><ArrowUpRight className="w-4 h-4" /> Market Share</CardTitle>
            <Badge variant="outline" className="text-[10px] uppercase tracking-widest">Real-time</Badge>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col md:flex-row items-center gap-8">
              <div className="w-40 h-40">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <defs>
                      <linearGradient id={`pieAvail-${chartGradId}`} x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={1} />
                        <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0.45} />
                      </linearGradient>
                      <linearGradient id={`pieSold-${chartGradId}`} x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="hsl(var(--success))" stopOpacity={1} />
                        <stop offset="100%" stopColor="hsl(var(--success))" stopOpacity={0.4} />
                      </linearGradient>
                      <linearGradient id={`piePend-${chartGradId}`} x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="hsl(var(--warning))" stopOpacity={1} />
                        <stop offset="100%" stopColor="hsl(var(--warning))" stopOpacity={0.4} />
                      </linearGradient>
                    </defs>
                    <Pie
                      data={[
                        { name: 'Available', value: listings.filter(l => l.status === 'available').length || 1 },
                        { name: 'Sold/Rented', value: listings.filter(l => ['sold', 'rented'].includes(l.status)).length || 0 },
                        { name: 'Pending', value: listings.filter(l => l.status === 'pending').length || 0 },
                      ]}
                      innerRadius={50}
                      outerRadius={80}
                      paddingAngle={5}
                      dataKey="value"
                      stroke="none"
                    >
                      <Cell fill={`url(#pieAvail-${chartGradId})`} />
                      <Cell fill={`url(#pieSold-${chartGradId})`} />
                      <Cell fill={`url(#piePend-${chartGradId})`} />
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'hsl(var(--card))',
                        border: '1px solid hsl(var(--border))',
                        borderRadius: '8px',
                        color: 'hsl(var(--card-foreground))',
                      }}
                      labelStyle={{ color: 'hsl(var(--card-foreground))' }}
                      itemStyle={{ color: 'hsl(var(--card-foreground))' }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex-1 grid grid-cols-2 gap-4 w-full">
                <div className="p-3 rounded-lg bg-muted/30 border">
                  <p className="text-xs text-muted-foreground">Available</p>
                  <p className="text-xl font-bold">{listings.filter(l => l.status === 'available').length}</p>
                </div>
                <div className="p-3 rounded-lg bg-muted/30 border">
                  <p className="text-xs text-muted-foreground">Contracted</p>
                  <p className="text-xl font-bold">{listings.filter(l => ['sold', 'rented', 'pending'].includes(l.status)).length}</p>
                </div>
                <div className="p-3 rounded-lg bg-muted/30 border">
                  <p className="text-xs text-muted-foreground">Leads Converted</p>
                  <p className="text-xl font-bold">{clients.filter(c => c.status === 'converted').length}</p>
                </div>
                <div className="p-3 rounded-lg bg-muted/30 border">
                  <p className="text-xs text-muted-foreground">Active Agents</p>
                  <p className="text-xl font-bold">{stats.totalAgents}</p>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
