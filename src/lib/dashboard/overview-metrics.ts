import type { SupabaseClient } from '@supabase/supabase-js'
import { addDays, startOfDay } from 'date-fns'

export interface OverviewMetrics {
  stats: {
    totalAgents: number
    upcomingAppointments: number
    newLeadsToday: number
    availableListings: number
  }
  deltas: {
    agents: number | null
    appointments: number | null
    newLeads: number | null
    availableListings: number | null
  }
}

export interface LeadSource {
  name: string
  count: number
  percentage: number
}

export async function loadOverviewMetrics(
  supabase: SupabaseClient, businessId: string, now: Date, signal: AbortSignal
): Promise<OverviewMetrics | null> {
  const today = startOfDay(now)
  const asOf = now.toISOString()
  const recentStart = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString()
  const priorStart = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000).toISOString()
  const todayStart = today.toISOString()
  const tomorrowStart = addDays(today, 1).toISOString()
  const yesterdayStart = addDays(today, -1).toISOString()
  const { data, error } = await supabase.rpc('dashboard_overview_metrics', {
    workspace_id: businessId,
    as_of: asOf,
    recent_start: recentStart,
    prior_start: priorStart,
    today_start: todayStart,
    tomorrow_start: tomorrowStart,
    yesterday_start: yesterdayStart,
  }).abortSignal(signal)

  if (signal.aborted) return null
  if (!error && data) return data as OverviewMetrics

  // Deployments that have not applied the overview migration still use the existing counts.
  const count = (table: string) => supabase.from(table)
    .select('id', { count: 'exact', head: true }).eq('business_id', businessId)
  const countBetween = (table: string, from: string, to: string) => count(table)
    .gte('created_at', from).lt('created_at', to).abortSignal(signal)

  const [agents, upcoming, leads, available, agentsRecent, agentsPrior, apptRecent, apptPrior, yesterday] = await Promise.all([
    count('agents').abortSignal(signal),
    count('appointments').gte('scheduled_at', asOf).abortSignal(signal),
    countBetween('leads', todayStart, tomorrowStart),
    count('listings').eq('status', 'available').abortSignal(signal),
    countBetween('agents', recentStart, asOf),
    countBetween('agents', priorStart, recentStart),
    countBetween('appointments', recentStart, asOf),
    countBetween('appointments', priorStart, recentStart),
    countBetween('leads', yesterdayStart, todayStart),
  ])
  return {
    stats: {
      totalAgents: agents.count ?? 0,
      upcomingAppointments: upcoming.count ?? 0,
      newLeadsToday: leads.count ?? 0,
      availableListings: available.count ?? 0,
    },
    deltas: {
      agents: (agentsRecent.count ?? 0) - (agentsPrior.count ?? 0),
      appointments: (apptRecent.count ?? 0) - (apptPrior.count ?? 0),
      newLeads: (leads.count ?? 0) - (yesterday.count ?? 0),
      availableListings: null,
    },
  }
}

export async function loadLeadSources(
  supabase: SupabaseClient, businessId: string, signal: AbortSignal
): Promise<LeadSource[]> {
  const result = await supabase.rpc('dashboard_lead_sources', { workspace_id: businessId }).abortSignal(signal)
  if (signal.aborted) return []
  if (!result.error && result.data) return result.data as LeadSource[]

  const { data } = await supabase.from('leads').select('source')
    .eq('business_id', businessId).abortSignal(signal)
  const counts = new Map<string, number>()
  for (const lead of data ?? []) {
    const source = lead.source || 'Unknown'
    counts.set(source, (counts.get(source) ?? 0) + 1)
  }
  const total = data?.length ?? 0
  return Array.from(counts, ([name, count]) => ({
    name, count, percentage: total ? Math.round((count / total) * 100) : 0,
  })).sort((a, b) => b.count - a.count).slice(0, 6)
}
