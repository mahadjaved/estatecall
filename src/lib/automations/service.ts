/**
 * Shared server helpers for the automations API routes.
 */

import { createServiceClient } from '@/lib/whatsapp/supabase'
import { loadStepsTree } from './steps-tree'
import type { Automation, AutomationWithSteps } from './types'

export async function listAutomations(businessId: string): Promise<Automation[]> {
  const supabase = createServiceClient()
  if (!supabase) return []
  const { data } = await supabase
    .from('automations')
    .select('*')
    .eq('business_id', businessId)
    .order('created_at', { ascending: false })
  return (data || []) as Automation[]
}

export async function getAutomation(
  businessId: string,
  id: string
): Promise<AutomationWithSteps | null> {
  const supabase = createServiceClient()
  if (!supabase) return null

  const { data } = await supabase
    .from('automations')
    .select('*')
    .eq('id', id)
    .eq('business_id', businessId)
    .maybeSingle()

  if (!data) return null
  const automation = data as Automation
  const steps = await loadStepsTree(automation.id)
  return { ...automation, steps }
}

/** Recent run counts per automation, for the list view's health column. */
export async function loadRunStats(
  businessId: string
): Promise<Record<string, { failed: number; lastStatus: string | null }>> {
  const supabase = createServiceClient()
  if (!supabase) return {}

  const since = new Date(Date.now() - 7 * 86_400_000).toISOString()
  const { data } = await supabase
    .from('automation_logs')
    .select('automation_id, status, created_at')
    .eq('business_id', businessId)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(500)

  const stats: Record<string, { failed: number; lastStatus: string | null }> = {}
  for (const row of (data || []) as Array<{ automation_id: string; status: string }>) {
    const entry = (stats[row.automation_id] ??= { failed: 0, lastStatus: null })
    if (entry.lastStatus === null) entry.lastStatus = row.status
    if (row.status === 'failed') entry.failed += 1
  }
  return stats
}
