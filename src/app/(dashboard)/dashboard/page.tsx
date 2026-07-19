'use client'

import { useState, useEffect, useCallback } from 'react'
import { motion } from 'framer-motion'
import {
  Bot,
  Calendar,
  Users,
  UserCheck,
  TrendingUp,
  Clock,
  Home,
  Building2,
  MessageCircle,
} from 'lucide-react'
import {
  LineChart,
  Line,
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
import { createClient } from '@/lib/supabase/client'
import { format, startOfWeek, endOfWeek, eachDayOfInterval, isSameDay } from 'date-fns'
import { type Listing, type Lead } from '@/types'
import Link from 'next/link'

interface Stats {
  totalAgents: number
  upcomingAppointments: number
  totalLeads: number
  activeLeads: number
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
  scheduled: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  confirmed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  completed: 'bg-slate-50 text-slate-600 border-slate-200',
  cancelled: 'bg-red-50 text-red-600 border-red-200',
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
}

const leadStatusColors: Record<string, string> = {
  new: 'bg-blue-50 text-blue-700 border-blue-200',
  contacted: 'bg-amber-50 text-amber-700 border-amber-200',
  qualified: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  converted: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  lost: 'bg-red-50 text-red-600 border-red-200',
}

const listingStatusColors: Record<string, string> = {
  available: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
  sold: 'bg-blue-50 text-blue-700 border-blue-200',
  rented: 'bg-purple-50 text-purple-700 border-purple-200',
  inactive: 'bg-slate-50 text-slate-600 border-slate-200',
}

export default function DashboardPage() {
  const [stats, setStats] = useState<Stats>({
    totalAgents: 0,
    upcomingAppointments: 0,
    totalLeads: 0,
    activeLeads: 0,
  })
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
    { label: 'Total Agents', value: stats.totalAgents, icon: Bot, color: 'var(--teal-600)' },
    { label: 'Upcoming Appointments', value: stats.upcomingAppointments, icon: Calendar, color: '#059669' },
    { label: 'Total Leads', value: stats.totalLeads, icon: Users, color: '#d97706' },
    { label: 'Active Leads', value: stats.activeLeads, icon: UserCheck, color: '#7c3aed' },
  ]

  const formatPrice = (price: number | null) => {
    if (!price) return 'TBD'
    return `$${price.toLocaleString()}`
  }

  function timeAgo(date: string) {
    const seconds = Math.floor((new Date().getTime() - new Date(date).getTime()) / 1000)
    if (seconds < 60) return `${seconds}s ago`
    const minutes = Math.floor(seconds / 60)
    if (minutes < 60) return `${minutes}m ago`
    const hours = Math.floor(minutes / 60)
    if (hours < 24) return `${hours}h ago`
    const days = Math.floor(hours / 24)
    if (days < 30) return `${days}d ago`
    const months = Math.floor(days / 30)
    return `${months}mo ago`
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>Dashboard</h1>
        <p className="text-sm mt-0.5" style={{ color: 'var(--text-3)' }}>Overview of your business performance</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((card, i) => {
          const Icon = card.icon
          return (
            <motion.div
              key={card.label}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }}
              className="stat-card p-4"
            >
              <div className="flex items-center justify-between mb-3">
                <span className="text-[12px] font-medium" style={{ color: 'var(--text-3)' }}>
                  {card.label}
                </span>
                <div
                  className="w-8 h-8 rounded-lg flex items-center justify-center"
                  style={{ background: `${card.color}15` }}
                >
                  <Icon className="w-4 h-4" style={{ color: card.color }} />
                </div>
              </div>
              <div className="text-2xl font-bold" style={{ color: 'var(--text-1)' }}>
                {loading ? (
                  <div className="w-12 h-7 rounded shimmer-bg" />
                ) : (
                  card.value
                )}
              </div>
            </motion.div>
          )
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 card-surface p-5">
          <div className="flex items-center gap-2 mb-4">
            <TrendingUp className="w-4 h-4" style={{ color: 'var(--teal-600)' }} />
            <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>
              Appointments This Week
            </h2>
          </div>
          <div className="h-56">
            {loading ? (
              <div className="w-full h-full rounded shimmer-bg" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weekData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={{ stroke: '#e2e8f0' }}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={{ stroke: '#e2e8f0' }}
                  />
                  <Tooltip
                    contentStyle={{
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border)',
                      borderRadius: '10px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar
                    dataKey="appointments"
                    fill="var(--teal-500)"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="card-surface p-5">
          <div className="flex items-center gap-2 mb-4">
            <Clock className="w-4 h-4" style={{ color: 'var(--teal-600)' }} />
            <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>
              Lead Sources
            </h2>
          </div>
          <div className="h-56">
            {loading ? (
              <div className="w-full h-full rounded shimmer-bg" />
            ) : sourceData.length === 0 ? (
              <div className="w-full h-full flex items-center justify-center">
                <p className="text-[13px]" style={{ color: 'var(--text-4)' }}>No lead data yet</p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={sourceData} layout="vertical" margin={{ left: 20, right: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={{ stroke: '#e2e8f0' }}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={{ stroke: '#e2e8f0' }}
                    tickLine={false}
                    width={70}
                  />
                  <Tooltip
                    contentStyle={{
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border)',
                      borderRadius: '10px',
                      fontSize: '12px',
                    }}
                    cursor={{ fill: 'rgba(99,102,241,0.08)' }}
                  />
                  <Bar
                    dataKey="count"
                    fill="var(--teal-500)"
                    radius={[0, 6, 6, 0]}
                    maxBarSize={32}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      <div className="card-surface">
        <div className="p-5 border-b" style={{ borderColor: 'var(--border)' }}>
          <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>
            Recent Appointments
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--border)' }}>
                <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>
                  Lead
                </th>
                <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>
                  Date & Time
                </th>
                <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>
                  Phone
                </th>
                <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>
                  Status
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <tr key={i} className="border-b last:border-0" style={{ borderColor: 'var(--border)' }}>
                    <td className="px-5 py-3"><div className="w-24 h-4 rounded shimmer-bg" /></td>
                    <td className="px-5 py-3"><div className="w-32 h-4 rounded shimmer-bg" /></td>
                    <td className="px-5 py-3"><div className="w-20 h-4 rounded shimmer-bg" /></td>
                    <td className="px-5 py-3"><div className="w-16 h-5 rounded shimmer-bg" /></td>
                  </tr>
                ))
              ) : appointments.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-8 text-center text-[13px]" style={{ color: 'var(--text-4)' }}>
                    No appointments yet
                  </td>
                </tr>
              ) : (
                appointments.map((apt) => (
                  <tr key={apt.id} className="border-b last:border-0 hover:bg-[var(--bg-raised)] transition-colors" style={{ borderColor: 'var(--border)' }}>
                    <td className="px-5 py-3 text-[13px] font-medium" style={{ color: 'var(--text-1)' }}>
                      {apt.lead_name}
                    </td>
                    <td className="px-5 py-3 text-[13px]" style={{ color: 'var(--text-2)' }}>
                      {format(new Date(apt.scheduled_at), 'MMM d, yyyy h:mm a')}
                    </td>
                    <td className="px-5 py-3 text-[13px]" style={{ color: 'var(--text-3)' }}>
                      {apt.lead_phone || '—'}
                    </td>
                    <td className="px-5 py-3">
                      <span className={`badge ${statusColors[apt.status] || 'bg-gray-50 text-gray-600 border-gray-200'}`}>
                        {apt.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="card-surface p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4" style={{ color: 'var(--teal-600)' }} />
              <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>
                Listings
              </h2>
            </div>
            <Link
              href="/dashboard/listings"
              className="text-[12px] font-medium hover:underline"
              style={{ color: 'var(--teal-600)' }}
            >
              View all →
            </Link>
          </div>
          {loading ? (
            <div className="space-y-4">
              <div className="flex gap-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="flex-1 space-y-1">
                    <div className="w-full h-3 rounded shimmer-bg" />
                    <div className="w-2/3 h-2 rounded shimmer-bg" />
                  </div>
                ))}
              </div>
              <div className="flex justify-center">
                <div className="w-32 h-32 rounded-full shimmer-bg" />
              </div>
            </div>
          ) : listings.length === 0 ? (
            <div className="flex items-center justify-center py-10">
              <p className="text-[13px]" style={{ color: 'var(--text-4)' }}>No listings yet</p>
            </div>
          ) : (
            (() => {
              const available = listings.filter(l => l.status === 'available').length
              const pending = listings.filter(l => l.status === 'pending').length
              const sold = listings.filter(l => l.status === 'sold').length
              const rented = listings.filter(l => l.status === 'rented').length
              const pieData = [
                { name: 'Available', value: available },
                { name: 'Pending', value: pending },
                { name: 'Sold', value: sold },
                { name: 'Rented', value: rented },
              ].filter(d => d.value > 0)
              const pieColors = ['#10b981', '#f59e0b', '#3b82f6', '#8b5cf6']
              const featured = listings.filter(l => l.is_featured || l.status === 'available').slice(0, 3)

              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-4 gap-2">
                    <div className="text-center">
                      <p className="text-lg font-bold" style={{ color: 'var(--text-1)' }}>{listings.length}</p>
                      <p className="text-[10px]" style={{ color: 'var(--text-3)' }}>Total</p>
                    </div>
                    <div className="text-center">
                      <p className="text-lg font-bold text-emerald-600">{available}</p>
                      <p className="text-[10px]" style={{ color: 'var(--text-3)' }}>Available</p>
                    </div>
                    <div className="text-center">
                      <p className="text-lg font-bold text-amber-600">{pending}</p>
                      <p className="text-[10px]" style={{ color: 'var(--text-3)' }}>Pending</p>
                    </div>
                    <div className="text-center">
                      <p className="text-lg font-bold text-blue-600">{sold + rented}</p>
                      <p className="text-[10px]" style={{ color: 'var(--text-3)' }}>Sold/Rented</p>
                    </div>
                  </div>
                  <div className="flex justify-center">
                    <div className="w-36 h-36">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={pieData}
                            cx="50%"
                            cy="50%"
                            innerRadius={30}
                            outerRadius={55}
                            paddingAngle={3}
                            dataKey="value"
                          >
                            {pieData.map((entry, index) => (
                              <Cell key={`cell-${index}`} fill={pieColors[index % pieColors.length]} />
                            ))}
                          </Pie>
                          <Tooltip
                            contentStyle={{
                              background: 'var(--bg-surface)',
                              border: '1px solid var(--border)',
                              borderRadius: '10px',
                              fontSize: '12px',
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                  <div className="space-y-2">
                    {featured.map(listing => (
                      <div
                        key={listing.id}
                        className="flex items-center gap-3 p-2 rounded-lg hover:bg-[var(--bg-raised)] transition-colors"
                      >
                        <div className="w-10 h-10 rounded-md overflow-hidden flex-shrink-0 bg-[var(--bg-raised)] flex items-center justify-center">
                          {listing.photos && listing.photos.length > 0 ? (
                            <img
                              src={listing.photos[0]}
                              alt={listing.title}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Home className="w-4 h-4" style={{ color: 'var(--text-4)' }} />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[12px] font-medium truncate" style={{ color: 'var(--text-1)' }}>
                            {listing.title}
                          </p>
                          <p className="text-[11px] font-semibold" style={{ color: 'var(--teal-600)' }}>
                            {formatPrice(listing.price)}
                          </p>
                        </div>
                        <span
                          className={`badge text-[10px] px-1.5 py-0.5 flex-shrink-0 ${listingStatusColors[listing.status] || 'bg-gray-50 text-gray-600 border-gray-200'}`}
                        >
                          {listing.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })()
          )}
        </div>

        <div className="card-surface p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4" style={{ color: 'var(--teal-600)' }} />
              <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>
                Clients
              </h2>
            </div>
            <Link
              href="/dashboard/leads"
              className="text-[12px] font-medium hover:underline"
              style={{ color: 'var(--teal-600)' }}
            >
              View all →
            </Link>
          </div>
          {loading ? (
            <div className="space-y-4">
              <div className="flex gap-3">
                {Array.from({ length: 2 }).map((_, i) => (
                  <div key={i} className="flex-1 space-y-1">
                    <div className="w-full h-3 rounded shimmer-bg" />
                    <div className="w-2/3 h-2 rounded shimmer-bg" />
                  </div>
                ))}
              </div>
              <div className="h-40 rounded shimmer-bg" />
            </div>
          ) : clients.length === 0 ? (
            <div className="flex items-center justify-center py-10">
              <p className="text-[13px]" style={{ color: 'var(--text-4)' }}>No clients yet</p>
            </div>
          ) : (
            (() => {
              const totalClients = clients.length
              const newClients = clients.filter(c => c.status === 'new').length
              const convertedClients = clients.filter(c => c.status === 'converted').length
              const recentClients = clients.slice(0, 5)

              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-2">
                    <div className="text-center">
                      <p className="text-lg font-bold" style={{ color: 'var(--text-1)' }}>{totalClients}</p>
                      <p className="text-[10px]" style={{ color: 'var(--text-3)' }}>Total</p>
                    </div>
                    <div className="text-center">
                      <p className="text-lg font-bold text-blue-600">{newClients}</p>
                      <p className="text-[10px]" style={{ color: 'var(--text-3)' }}>New</p>
                    </div>
                    <div className="text-center">
                      <p className="text-lg font-bold text-emerald-600">{convertedClients}</p>
                      <p className="text-[10px]" style={{ color: 'var(--text-3)' }}>Converted</p>
                    </div>
                  </div>
                  <div className="h-40">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={sourceData} layout="vertical" margin={{ left: 10, right: 20, top: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                        <XAxis
                          type="number"
                          allowDecimals={false}
                          tick={{ fontSize: 10, fill: '#64748b' }}
                          axisLine={{ stroke: '#e2e8f0' }}
                          tickLine={false}
                        />
                        <YAxis
                          type="category"
                          dataKey="name"
                          tick={{ fontSize: 10, fill: '#64748b' }}
                          axisLine={{ stroke: '#e2e8f0' }}
                          tickLine={false}
                          width={65}
                        />
                        <Tooltip
                          contentStyle={{
                            background: 'var(--bg-surface)',
                            border: '1px solid var(--border)',
                            borderRadius: '10px',
                            fontSize: '11px',
                          }}
                          cursor={{ fill: 'rgba(99,102,241,0.08)' }}
                        />
                        <Bar
                          dataKey="count"
                          fill="var(--teal-500)"
                          radius={[0, 4, 4, 0]}
                          maxBarSize={20}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="space-y-2">
                    {recentClients.map(client => (
                      <div
                        key={client.id}
                        className="flex items-center justify-between py-1.5"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-[12px] font-medium truncate" style={{ color: 'var(--text-1)' }}>
                            {client.name}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 ml-2 flex-shrink-0">
                          <span
                            className={`badge text-[10px] px-1.5 py-0.5 ${leadStatusColors[client.status] || 'bg-gray-50 text-gray-600 border-gray-200'}`}
                          >
                            {client.status}
                          </span>
                          <span className="text-[10px] whitespace-nowrap" style={{ color: 'var(--text-4)' }}>
                            {format(new Date(client.created_at), 'MMM d')}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })()
          )}
        </div>

        <div className="card-surface p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <MessageCircle className="w-4 h-4" style={{ color: 'var(--teal-600)' }} />
              <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>
                Chat Activity
              </h2>
            </div>
            <Link
              href="/dashboard/chat"
              className="text-[12px] font-medium hover:underline"
              style={{ color: 'var(--teal-600)' }}
            >
              View all →
            </Link>
          </div>
          {loading ? (
            <div className="space-y-4">
              <div className="flex gap-3">
                {Array.from({ length: 2 }).map((_, i) => (
                  <div key={i} className="flex-1 space-y-1">
                    <div className="w-full h-3 rounded shimmer-bg" />
                    <div className="w-2/3 h-2 rounded shimmer-bg" />
                  </div>
                ))}
              </div>
              <div className="space-y-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full shimmer-bg" />
                    <div className="flex-1 space-y-1">
                      <div className="w-3/4 h-3 rounded shimmer-bg" />
                      <div className="w-1/2 h-2 rounded shimmer-bg" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : chatLogs.length === 0 ? (
            <div className="flex items-center justify-center py-10">
              <p className="text-[13px]" style={{ color: 'var(--text-4)' }}>No chat logs yet</p>
            </div>
          ) : (
            (() => {
              const today = new Date()
              today.setHours(0, 0, 0, 0)
              const todayCount = chatLogs.filter(log => new Date(log.created_at) >= today).length
              const recentLogs = chatLogs.slice(0, 6)

              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="text-center">
                      <p className="text-lg font-bold" style={{ color: 'var(--text-1)' }}>{chatLogs.length}</p>
                      <p className="text-[10px]" style={{ color: 'var(--text-3)' }}>Total</p>
                    </div>
                    <div className="text-center">
                      <p className="text-lg font-bold text-teal-600">{todayCount}</p>
                      <p className="text-[10px]" style={{ color: 'var(--text-3)' }}>Today</p>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    {recentLogs.map(log => {
                      const msgCount = Array.isArray(log.messages) ? log.messages.length : 0
                      return (
                        <div
                          key={log.id}
                          className="flex items-center gap-3 py-2 px-2 rounded-lg hover:bg-[var(--bg-raised)] transition-colors"
                        >
                          <div
                            className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 text-[11px] font-semibold"
                            style={{ background: 'var(--teal-500)', color: '#fff' }}
                          >
                            {(log.visitor_name || 'A')[0].toUpperCase()}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-[12px] font-medium truncate" style={{ color: 'var(--text-1)' }}>
                              {log.visitor_name || 'Anonymous'}
                            </p>
                            <p className="text-[10px]" style={{ color: 'var(--text-3)' }}>
                              {timeAgo(log.created_at)}
                            </p>
                          </div>
                          <span
                            className="flex-shrink-0 text-[10px] font-medium px-2 py-0.5 rounded-full"
                            style={{ background: 'var(--bg-raised)', color: 'var(--text-2)' }}
                          >
                            {msgCount} msgs
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })()
          )}
        </div>
      </div>
    </div>
  )
}
