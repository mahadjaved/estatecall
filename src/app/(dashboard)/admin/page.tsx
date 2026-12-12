'use client'

import { useState, useEffect, useCallback } from 'react'
import { motion } from 'framer-motion'
import { Bot, Calendar, UserCheck, Building2, TrendingUp, TrendingDown } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { addDays, startOfDay } from 'date-fns'
import { cn } from '@/lib/utils'
import { getAccessibleBusiness } from '@/lib/business/access'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

import { Skeleton } from '@/components/ui/skeleton'

import { TodaysBrief } from './todays-brief'
import { DashboardWidgets } from './dashboard-widgets'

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

export default function DashboardPage() {
  const [stats, setStats] = useState<Stats>({
    totalAgents: 0,
    upcomingAppointments: 0,
    newLeadsToday: 0,
    availableListings: 0,
  })
  const [deltas, setDeltas] = useState<Deltas>({ agents: null, appointments: null, newLeads: null, availableListings: null })
  const [loading, setLoading] = useState(true)

  const fetchData = useCallback(async () => {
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

    setLoading(false)
  }, [])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  const statCards = [
    { label: 'Total Agents', value: stats.totalAgents, icon: Bot, delta: deltas.agents, unit: 'Agents', fallback: 'No change this month' },
    { label: 'Viewings Scheduled', value: stats.upcomingAppointments, icon: Calendar, delta: deltas.appointments, unit: 'Viewings', fallback: 'Next 7 days' },
    { label: 'New Leads Today', value: stats.newLeadsToday, icon: UserCheck, delta: deltas.newLeads, unit: 'vs yesterday', fallback: 'Same as yesterday' },
    { label: 'Available Listings', value: stats.availableListings, icon: Building2, delta: deltas.availableListings, unit: 'Listings', fallback: 'Currently available' },
  ]

  return (
    <div className="space-y-8 animate-in fade-in duration-700">
      {/* The brief carries the page heading — its greeting replaces the old
          static "Dashboard Overview" title and welcome subtitle. */}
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

      <DashboardWidgets />
    </div>
  )
}
