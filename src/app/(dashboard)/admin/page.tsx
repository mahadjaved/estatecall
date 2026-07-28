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
} from 'lucide-react'
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
} from 'recharts'
import { useId } from 'react'
import { createClient } from '@/lib/supabase/client'
import { format, startOfWeek, endOfWeek, eachDayOfInterval } from 'date-fns'
import { type Listing, type Lead } from '@/types'
import Link from 'next/link'
import { cn, formatPrice } from '@/lib/utils'
import { useBusinessCurrency } from '@/hooks/use-business-currency'

interface Stats {
  totalAgents: number
  upcomingAppointments: number
  totalLeads: number
  activeLeads: number
}

/**
 * Period-over-period change for a stat card. `null` means "no comparable
 * history yet", which renders as neutral copy instead of a fake +0.
 */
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
}

interface LeadSource {
  name: string
  count: number
}

interface ChatLog {
  id: string
  visitor_name: string | null
  messages: unknown[]
  created_at: string
}

const statusColors: Record<string, string> = {
  scheduled: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
  confirmed: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400',
  completed: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-400',
  cancelled: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
  pending: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
}

/**
 * Signed period-over-period delta for a stat widget.
 *
 * Colour encodes direction, not magnitude: any positive movement is green,
 * any negative movement is red, and a flat/unknown period stays muted so we
 * never paint a meaningless "+0" in a success colour.
 */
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
    return <div className="h-4 w-24 bg-muted animate-pulse rounded mt-1" />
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

    const { data: business } = await supabase
      .from('businesses')
      .select('id')
      .eq('user_id', user.id)
      .single()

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

    // Period-over-period deltas: "created in the last 30 days" minus "created
    // in the 30 days before that". A positive result is growth (green), a
    // negative one is contraction (red).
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
    const sorted = Object.entries(sourceCounts)
      .map(([name, count]) => ({ name, count }))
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

  return (
    <div className="space-y-8 animate-in fade-in duration-700">
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl font-bold tracking-tight">Dashboard Overview</h1>
        <p className="text-muted-foreground text-sm">Welcome back. Here is what's happening today.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((card, i) => {
          const Icon = card.icon
          return (
            <motion.div
              key={card.label}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.1 }}
              className="bg-card border rounded-xl p-6 shadow-sm hover:shadow-md transition-shadow"
            >
              <div className="flex items-center justify-between space-y-0 pb-2">
                <p className="text-sm font-medium text-muted-foreground">{card.label}</p>
                <Icon className="h-4 w-4 text-muted-foreground" />
              </div>
              <div className="flex flex-col">
                <h2 className="text-2xl font-bold">
                  {loading ? (
                    <div className="h-8 w-16 bg-muted animate-pulse rounded" />
                  ) : (
                    card.value
                  )}
                </h2>
                <StatDelta delta={card.delta} unit={card.unit} fallback={card.fallback} loading={loading} />
              </div>
            </motion.div>
          )
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-7 gap-6">
        {/* Main Chart */}
        <div className="lg:col-span-4 bg-card border rounded-xl shadow-sm overflow-hidden">
          <div className="p-6 border-b bg-muted/20">
            <div className="flex items-center gap-2">
               <TrendingUp className="w-4 h-4 text-primary" />
               <h2 className="font-semibold">Weekly Activity</h2>
            </div>
          </div>
          <div className="p-6">
            <div className="h-[300px]">
              {loading ? (
                <div className="w-full h-full bg-muted animate-pulse rounded" />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={weekData}>
                    <defs>
                      <linearGradient id={`barGrad-${chartGradId}`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.95} />
                        <stop offset="55%" stopColor="hsl(var(--primary))" stopOpacity={0.55} />
                        <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0.12} />
                      </linearGradient>
                      <linearGradient id={`barGlow-${chartGradId}`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.35} />
                        <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="currentColor" className="text-muted/20" />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: `url(#barGlow-${chartGradId})` }}
                      contentStyle={{
                        backgroundColor: 'hsl(var(--card))',
                        border: '1px solid hsl(var(--divider))',
                        borderRadius: '8px',
                      }}
                    />
                    <Bar
                      dataKey="appointments"
                      fill={`url(#barGrad-${chartGradId})`}
                      radius={[6, 6, 2, 2]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>

        {/* Lead Sources */}
        <div className="lg:col-span-3 bg-card border rounded-xl shadow-sm flex flex-col">
          <div className="p-6 border-b bg-muted/20">
             <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-primary" />
                <h2 className="font-semibold">Traffic Sources</h2>
             </div>
          </div>
          <div className="p-6 flex-1 flex flex-col justify-center">
            {loading ? (
              <div className="h-[200px] w-full bg-muted animate-pulse rounded" />
            ) : sourceData.length === 0 ? (
              <div className="flex flex-col items-center justify-center text-center py-12">
                 <Users className="w-12 h-12 text-muted/30 mb-4" />
                 <p className="text-sm text-muted-foreground">No traffic data recorded</p>
              </div>
            ) : (
              <div className="space-y-4">
                {sourceData.map((source, idx) => (
                  <div key={source.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                       <span className="font-medium">{source.name}</span>
                       <span className="text-muted-foreground">{source.count} leads</span>
                    </div>
                    <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                       <div
                         className="h-full rounded-full"
                         style={{
                           width: `${(source.count / Math.max(...sourceData.map(s => s.count))) * 100}%`,
                           background: 'linear-gradient(90deg, hsl(var(--primary) / 0.35), hsl(var(--primary)))',
                         }}
                       />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent Appointments */}
        <div className="bg-card border rounded-xl shadow-sm overflow-hidden">
           <div className="p-6 border-b bg-muted/20 flex items-center justify-between">
              <h2 className="font-semibold">Recent Appointments</h2>
              <Link href="/admin/calendar" className="text-xs text-primary hover:underline flex items-center gap-1">
                View Calendar <ArrowUpRight className="w-3 h-3" />
              </Link>
           </div>
           <div className="divide-y">
              {loading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="p-4 flex items-center gap-4">
                    <div className="w-10 h-10 rounded bg-muted animate-pulse" />
                    <div className="flex-1 space-y-2">
                       <div className="h-4 w-32 bg-muted animate-pulse rounded" />
                       <div className="h-3 w-48 bg-muted animate-pulse rounded" />
                    </div>
                  </div>
                ))
              ) : appointments.length === 0 ? (
                <div className="p-12 text-center text-sm text-muted-foreground">No recent activity</div>
              ) : (
                appointments.map((apt) => (
                  <div key={apt.id} className="p-4 flex items-center justify-between hover:bg-muted/30 transition-colors">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-xs">
                         {apt.lead_name[0]}
                      </div>
                      <div>
                        <p className="text-sm font-medium leading-none">{apt.lead_name}</p>
                        <p className="text-xs text-muted-foreground mt-1">
                           {format(new Date(apt.scheduled_at), 'MMMM d, h:mm a')}
                        </p>
                      </div>
                    </div>
                    <span className={cn("text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded-full border", statusColors[apt.status])}>
                      {apt.status}
                    </span>
                  </div>
                ))
              )}
           </div>
        </div>

        {/* Recent Chat Activity */}
        <div className="bg-card border rounded-xl shadow-sm overflow-hidden">
           <div className="p-6 border-b bg-muted/20 flex items-center justify-between">
              <h2 className="font-semibold">Chat Logs</h2>
              <Link href="/admin/logs" className="text-xs text-primary hover:underline flex items-center gap-1">
                Full History <ArrowUpRight className="w-3 h-3" />
              </Link>
           </div>
           <div className="divide-y">
              {loading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="p-4 flex items-center gap-4">
                    <div className="w-10 h-10 rounded-full bg-muted animate-pulse" />
                    <div className="flex-1 space-y-2">
                       <div className="h-4 w-32 bg-muted animate-pulse rounded" />
                       <div className="h-3 w-48 bg-muted animate-pulse rounded" />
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
                         <div className="w-9 h-9 rounded-full bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center">
                            <MessageCircle className="w-4 h-4 text-muted-foreground" />
                         </div>
                         <div>
                            <p className="text-sm font-medium leading-none">{log.visitor_name || 'Anonymous Visitor'}</p>
                            <p className="text-xs text-muted-foreground mt-1">{timeAgo(log.created_at)}</p>
                         </div>
                      </div>
                      <div className="text-xs font-medium text-muted-foreground">
                         {msgCount} messages
                      </div>
                    </div>
                  )
                })
              )}
           </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
         {/* Listings Summary Card */}
         <div className="bg-card border rounded-xl shadow-sm p-6">
            <div className="flex items-center justify-between mb-6">
               <h3 className="font-semibold flex items-center gap-2"><Building2 className="w-4 h-4" /> Listings</h3>
               <Link href="/admin/listings" className="text-xs text-primary hover:underline">Manage</Link>
            </div>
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
         </div>

         {/* Stats and Mini-Pie */}
         <div className="lg:col-span-2 bg-card border rounded-xl shadow-sm p-6">
            <div className="flex items-center justify-between mb-6">
               <h3 className="font-semibold flex items-center gap-2"><ArrowUpRight className="w-4 h-4" /> Market Share</h3>
               <span className="text-[10px] text-muted-foreground font-bold uppercase tracking-widest">Real-time</span>
            </div>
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
                          <stop offset="0%" stopColor="#10b981" stopOpacity={1} />
                          <stop offset="100%" stopColor="#10b981" stopOpacity={0.4} />
                        </linearGradient>
                        <linearGradient id={`piePend-${chartGradId}`} x1="0" y1="0" x2="1" y2="1">
                          <stop offset="0%" stopColor="#f59e0b" stopOpacity={1} />
                          <stop offset="100%" stopColor="#f59e0b" stopOpacity={0.4} />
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
         </div>
      </div>
    </div>
  )
}
