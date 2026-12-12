'use client'

import { LoadingRows } from '@/components/dashboard-skeleton'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Bot,
  ChevronDown,
  Clock3,
  Loader2,
  MessageCircleReply,
  Plus,
  RefreshCw,
  RotateCw,
  Save,
  Target,
  Trash2,
  UserCheck,
  UsersRound,
} from 'lucide-react'
import TeamMembersSection from '@/components/settings/team-members'
import { useDeepLinkAction } from '@/hooks/use-deep-link-action'
import { addToast } from '@/lib/toast-store'
import { cn } from '@/lib/utils'
import type { PermissionSet } from '@/lib/permissions'

interface AgentMetrics {
  assigned_total: number
  assigned_by_ai: number
  assigned_manually: number
  responded: number
  left: number
  closed: number
  performance: number
}
interface SalesAgent {
  user_id: string
  full_name: string
  email: string | null
  avatar_url: string | null
  is_active: boolean
  permissions: PermissionSet
  metrics: AgentMetrics
}
interface ListingOption { id: string; title: string; city: string | null; street_address: string | null }
interface RoutingRule {
  id: string
  listing_id: string
  sales_agent_id: string
  sales_agent_name: string
  listing: ListingOption | null
}

export default function SalesAgentsPage() {
  const [agents, setAgents] = useState<SalesAgent[]>([])
  const [rules, setRules] = useState<RoutingRule[]>([])
  const [listings, setListings] = useState<ListingOption[]>([])
  const [canManage, setCanManage] = useState(false)
  const [mode, setMode] = useState<'round_robin' | 'fixed'>('round_robin')
  const [fixedAgentId, setFixedAgentId] = useState('')
  const [inactivityMinutes, setInactivityMinutes] = useState(1440)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [newRuleListing, setNewRuleListing] = useState('')
  const [newRuleAgent, setNewRuleAgent] = useState('')
  const [inviteRequested, setInviteRequested] = useState(0)

  useDeepLinkAction({ invite: () => setInviteRequested((count) => count + 1) })

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const response = await fetch('/api/sales-agents', { cache: 'no-store' })
      const json = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(json.error || 'Could not load Sales Agents')
      setAgents(json.agents || [])
      setRules(json.rules || [])
      setListings(json.listings || [])
      setCanManage(json.can_manage === true)
      setMode(json.settings?.mode === 'fixed' ? 'fixed' : 'round_robin')
      setFixedAgentId(json.settings?.fixed_agent_id || '')
      setInactivityMinutes(Number(json.settings?.inactivity_minutes) || 1440)
    } catch (error) {
      addToast({ title: error instanceof Error ? error.message : 'Could not load Sales Agents', type: 'error', variant: 'compact' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const eligibleAgents = useMemo(
    () => agents.filter((agent) => agent.is_active && agent.permissions.whatsapp === 'full'),
    [agents]
  )

  async function saveSettings() {
    setSaving(true)
    try {
      const response = await fetch('/api/sales-agents', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, fixed_agent_id: fixedAgentId || null, inactivity_minutes: inactivityMinutes }),
      })
      const json = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(json.error || 'Could not save routing settings')
      addToast({ title: 'Transfer routing updated', type: 'success', variant: 'compact' })
    } catch (error) {
      addToast({ title: error instanceof Error ? error.message : 'Could not save routing settings', type: 'error', variant: 'compact' })
    } finally {
      setSaving(false)
    }
  }

  async function addRule() {
    if (!newRuleListing || !newRuleAgent) return
    const response = await fetch('/api/sales-agents/rules', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ listing_id: newRuleListing, sales_agent_id: newRuleAgent }),
    })
    const json = await response.json().catch(() => ({}))
    if (!response.ok) {
      addToast({ title: json.error || 'Could not save listing rule', type: 'error', variant: 'compact' })
      return
    }
    setNewRuleListing('')
    setNewRuleAgent('')
    await load()
    addToast({ title: 'Listing routing rule saved', type: 'success', variant: 'compact' })
  }

  async function deleteRule(id: string) {
    const response = await fetch(`/api/sales-agents/rules?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
    if (response.ok) setRules((current) => current.filter((rule) => rule.id !== id))
  }

  return (
    <div className="animate-in space-y-8 pb-20 duration-500 fade-in">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl border bg-muted/40"><UsersRound className="h-5 w-5 text-primary" /></span>
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Sales Agents</h1>
            <p className="mt-1 text-sm text-muted-foreground">Manage agent access, automatic chat transfers, and first-response performance.</p>
          </div>
        </div>
        <button onClick={() => void load()} className="btn-secondary"><RefreshCw className="mr-2 h-4 w-4" /> Refresh</button>
      </div>

      {loading ? (
        <LoadingRows label="Loading sales agents…" avatars className="rounded-lg border" />
      ) : (
        <>
          <section className="space-y-4">
            <div>
              <h2 className="text-lg font-semibold">Performance</h2>
              <p className="text-xs text-muted-foreground">A transfer counts as responded when its assigned agent sends the first human reply.</p>
            </div>
            {agents.length === 0 ? (
              <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">No Sales Agents have joined yet.</div>
            ) : (
              <div className="grid gap-4 lg:grid-cols-2">
                {agents.map((agent) => {
                  const open = expanded === agent.user_id
                  const score = performanceTone(agent.metrics.performance, agent.metrics.assigned_total)
                  return (
                    <article key={agent.user_id} className="overflow-hidden rounded-xl border bg-card shadow-sm">
                      <button onClick={() => setExpanded(open ? null : agent.user_id)} className="flex w-full items-center gap-4 p-5 text-left">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 font-bold text-primary">
                          {agent.full_name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{agent.full_name}</span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">{agent.metrics.responded} responded · {agent.metrics.left} left</span>
                        </span>
                        <span className={cn('rounded-full px-2.5 py-1 text-xs font-bold', score.className)}>{agent.metrics.performance}% · {score.label}</span>
                        <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
                      </button>
                      {open ? (
                        <div className="grid grid-cols-2 gap-px border-t bg-border sm:grid-cols-3">
                          <Metric icon={Bot} label="Assigned by AI" value={agent.metrics.assigned_by_ai} />
                          <Metric icon={UserCheck} label="Assigned manually" value={agent.metrics.assigned_manually} />
                          <Metric icon={MessageCircleReply} label="Responded" value={agent.metrics.responded} />
                          <Metric icon={Clock3} label="Left" value={agent.metrics.left} />
                          <Metric icon={Target} label="Total assigned" value={agent.metrics.assigned_total} />
                          <Metric icon={Save} label="Closed" value={agent.metrics.closed} />
                        </div>
                      ) : null}
                    </article>
                  )
                })}
              </div>
            )}
          </section>

          {canManage ? (
            <>
              <section className="rounded-xl border bg-card p-6 shadow-sm">
                <div className="mb-5">
                  <h2 className="text-lg font-semibold">Automatic chat transfer</h2>
                  <p className="mt-1 text-xs text-muted-foreground">Listing rules are checked first. Every other AI handoff uses the selected global mode.</p>
                </div>
                <div className="grid gap-5 lg:grid-cols-2">
                  <div className="space-y-3">
                    <label className="text-sm font-medium">Global routing mode</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button onClick={() => setMode('round_robin')} className={cn('rounded-lg border p-4 text-left', mode === 'round_robin' && 'border-primary bg-primary/10')}>
                        <span className="flex items-center gap-2 text-sm font-semibold"><RotateCw className="h-4 w-4" /> Round robin</span>
                        <span className="mt-1 block text-xs text-muted-foreground">Cycle through active agents with WhatsApp Full Access.</span>
                      </button>
                      <button onClick={() => setMode('fixed')} className={cn('rounded-lg border p-4 text-left', mode === 'fixed' && 'border-primary bg-primary/10')}>
                        <span className="flex items-center gap-2 text-sm font-semibold"><Target className="h-4 w-4" /> Fixed agent</span>
                        <span className="mt-1 block text-xs text-muted-foreground">Send every non-listing transfer to one agent.</span>
                      </button>
                    </div>
                    {mode === 'fixed' ? (
                      <select className="input-field" value={fixedAgentId} onChange={(event) => setFixedAgentId(event.target.value)}>
                        <option value="">Choose the fixed Sales Agent</option>
                        {eligibleAgents.map((agent) => <option key={agent.user_id} value={agent.user_id}>{agent.full_name}</option>)}
                      </select>
                    ) : null}
                  </div>
                  <div className="space-y-3">
                    <label className="text-sm font-medium">Close inactive queries after</label>
                    <div className="flex items-center gap-2">
                      <input type="number" min={5} max={10080} className="input-field" value={inactivityMinutes} onChange={(event) => setInactivityMinutes(Number(event.target.value))} />
                      <span className="text-sm text-muted-foreground">minutes</span>
                    </div>
                    <p className="text-xs text-muted-foreground">The next inbox sync closes chats whose last message is older than this. A new customer message starts a fresh Open query.</p>
                    <button onClick={() => void saveSettings()} disabled={saving || (mode === 'fixed' && !fixedAgentId)} className="btn-primary">
                      {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />} Save routing
                    </button>
                  </div>
                </div>
              </section>

              <section className="rounded-xl border bg-card p-6 shadow-sm">
                <h2 className="text-lg font-semibold">Listing-specific routing rules</h2>
                <p className="mt-1 text-xs text-muted-foreground">When AI detects a listed property, its designated rule overrides the global mode.</p>
                <div className="mt-5 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                  <select className="input-field" value={newRuleListing} onChange={(event) => setNewRuleListing(event.target.value)}>
                    <option value="">Choose a listing</option>
                    {listings.map((listing) => <option key={listing.id} value={listing.id}>{listing.title}{listing.city ? ` · ${listing.city}` : ''}</option>)}
                  </select>
                  <select className="input-field" value={newRuleAgent} onChange={(event) => setNewRuleAgent(event.target.value)}>
                    <option value="">Choose a Sales Agent</option>
                    {eligibleAgents.map((agent) => <option key={agent.user_id} value={agent.user_id}>{agent.full_name}</option>)}
                  </select>
                  <button onClick={() => void addRule()} disabled={!newRuleListing || !newRuleAgent} className="btn-primary"><Plus className="mr-2 h-4 w-4" /> Add rule</button>
                </div>
                <div className="mt-4 space-y-2">
                  {rules.length === 0 ? <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">No listing-specific rules yet.</p> : rules.map((rule) => (
                    <div key={rule.id} className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
                      <span className="min-w-0 truncate"><strong>{rule.listing?.title || 'Listing'}</strong> <span className="text-muted-foreground">→</span> {rule.sales_agent_name}</span>
                      <button onClick={() => void deleteRule(rule.id)} className="rounded-md p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  ))}
                </div>
              </section>

              <TeamMembersSection openInvite={inviteRequested > 0} key={`agents-${inviteRequested}`} />
            </>
          ) : null}
        </>
      )}
    </div>
  )
}

function Metric({ icon: Icon, label, value }: { icon: typeof Bot; label: string; value: number }) {
  return <div className="bg-card p-4"><span className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><Icon className="h-3.5 w-3.5" /> {label}</span><strong className="mt-1 block text-xl">{value}</strong></div>
}

function performanceTone(performance: number, total: number) {
  if (total === 0) return { label: 'No data', className: 'bg-muted text-muted-foreground' }
  if (performance >= 70) return { label: 'Decent', className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' }
  if (performance >= 50) return { label: 'Needs attention', className: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' }
  return { label: 'Bad', className: 'bg-red-500/15 text-red-700 dark:text-red-300' }
}
