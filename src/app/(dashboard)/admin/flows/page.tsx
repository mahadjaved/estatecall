'use client'

/**
 * Flows index — the list of every automation in the workspace.
 *
 * Ported from wacrm's `src/app/(dashboard)/flows/page.tsx`: the same
 * card list, status filter, template gallery on the empty state, and
 * inline activate/pause toggle.
 */

import { LoadingRows } from '@/components/dashboard-skeleton'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { DashboardLink, useDashboardNavigation } from '@/components/dashboard-navigation-progress'
import {
  History,
  Loader2,
  Pause,
  Play,
  Plus,
  Search,
  Sparkles,
  Workflow,
} from 'lucide-react'

import { addToast } from '@/lib/toast-store'
import { useModuleAccess } from '@/hooks/use-business-access'
import { useDeepLinkAction } from '@/hooks/use-deep-link-action'
import { TRIGGER_META, triggerMeta } from '@/lib/flows/node-meta'
import type { FlowRow } from '@/lib/flows/types'
import { cn } from '@/lib/utils'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

interface FlowListItem extends FlowRow {
  active_runs: number
}

interface TemplateSummary {
  slug: string
  name: string
  description: string
  trigger_type: string
  node_count: number
}

type StatusFilter = 'all' | 'active' | 'draft' | 'archived'

export default function FlowsPage() {
  const { navigate } = useDashboardNavigation()
  const { canEdit } = useModuleAccess('flows')

  const [flows, setFlows] = useState<FlowListItem[]>([])
  const [templates, setTemplates] = useState<TemplateSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [creating, setCreating] = useState<string | null>(null)
  const [togglingId, setTogglingId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [flowsRes, templatesRes] = await Promise.all([
        fetch('/api/flows', { cache: 'no-store' }),
        fetch('/api/flows/templates', { cache: 'no-store' }),
      ])
      if (flowsRes.ok) setFlows((await flowsRes.json()).flows || [])
      if (templatesRes.ok) setTemplates((await templatesRes.json()).templates || [])
    } catch {
      addToast({ title: 'Could not load flows', type: 'error', variant: 'compact' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const create = useCallback(
    async (templateSlug?: string) => {
      setCreating(templateSlug ?? 'blank')
      try {
        const res = await fetch('/api/flows', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(
            templateSlug ? { template_slug: templateSlug } : { name: 'Untitled flow', trigger_type: 'keyword' }
          ),
        })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(json.error || 'Could not create the flow')
        navigate(`/admin/flows/${json.flow.id}`)
      } catch (err) {
        addToast({
          title: err instanceof Error ? err.message : 'Could not create the flow',
          type: 'error',
          variant: 'compact',
        })
        setCreating(null)
      }
    },
    [navigate]
  )

  // Global search's "Create new flow" result lands here with
  // `?action=new` and expects the blank-flow create flow to fire, same
  // pattern as the listings/calendar "new" deep links.
  useDeepLinkAction({ new: () => create() })

  const toggleActive = useCallback(async (flow: FlowListItem) => {
    setTogglingId(flow.id)
    const next = flow.status !== 'active'
    try {
      const res = await fetch(`/api/flows/${flow.id}/activate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ active: next }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Could not change the flow status')
      setFlows((prev) =>
        prev.map((f) => (f.id === flow.id ? { ...f, status: next ? 'active' : 'draft' } : f))
      )
      addToast({
        title: next ? `"${flow.name}" is live` : `"${flow.name}" paused`,
        type: 'success',
        variant: 'compact',
      })
    } catch (err) {
      addToast({
        title: err instanceof Error ? err.message : 'Could not change the flow status',
        description:
          err instanceof Error && err.message.includes('fixed')
            ? 'Open the flow to see what needs fixing.'
            : undefined,
        type: 'error',
        variant: 'compact',
      })
    } finally {
      setTogglingId(null)
    }
  }, [])

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return flows.filter((f) => {
      if (status !== 'all' && f.status !== status) return false
      if (!q) return true
      return (
        f.name.toLowerCase().includes(q) || (f.description ?? '').toLowerCase().includes(q)
      )
    })
  }, [flows, search, status])

  return (
    <div className="animate-in space-y-6 pb-20 duration-500 fade-in">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Flows</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Automate WhatsApp conversations — greet, qualify, tag, and hand off without lifting a
            finger.
          </p>
        </div>
        {canEdit ? <>
          <button
            type="button"
            onClick={() => create()}
            disabled={creating !== null}
            className="btn-primary shrink-0"
          >
            {creating === 'blank' ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Plus className="mr-2 h-4 w-4" />
            )}
            New flow
          </button>
        </> : null}
      </div>

      {/* ---- filters ---- */}
      {flows.length > 0 && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              className="input-field pl-9"
              placeholder="Search flows…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="inline-flex rounded-lg border p-0.5">
            {(['all', 'active', 'draft', 'archived'] as StatusFilter[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatus(s)}
                className={cn(
                  'rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors',
                  status === s
                    ? 'bg-muted text-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <LoadingRows label="Loading flows…" className="rounded-lg border" />
      ) : flows.length === 0 ? (
        <EmptyState templates={templates} onUse={create} creating={creating} canEdit={canEdit} />
      ) : visible.length === 0 ? (
        <div className="rounded-xl border border-dashed p-12 text-center">
          <p className="text-sm font-medium">No flows match your filters</p>
          <p className="mt-1 text-xs text-muted-foreground">Try a different search or status.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {visible.map((flow) => {
            const meta = triggerMeta(flow.trigger_type)
            const Icon = meta.icon
            const isActive = flow.status === 'active'
            return (
              <div key={flow.id} className="card-surface flex items-center gap-3 p-4">
                <DashboardLink href={`/admin/flows/${flow.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-muted/40">
                    <Icon className="h-4 w-4 text-primary" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium">{flow.name}</span>
                      <span className={cn('badge', meta.pillClass)}>{meta.label}</span>
                      <span
                        className={cn(
                          'badge',
                          isActive
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                            : 'border-border bg-muted text-muted-foreground'
                        )}
                      >
                        {isActive ? 'Live' : flow.status === 'archived' ? 'Archived' : 'Draft'}
                      </span>
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                      {flow.description || 'No description'}
                    </span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {flow.execution_count} {flow.execution_count === 1 ? 'run' : 'runs'}
                      {flow.active_runs > 0 && ` · ${flow.active_runs} in progress`}
                      {flow.last_executed_at &&
                        ` · last ${new Date(flow.last_executed_at).toLocaleDateString()}`}
                    </span>
                  </span>
                </DashboardLink>

                <div className="flex shrink-0 items-center gap-1">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <DashboardLink
                        href={`/admin/flows/${flow.id}/runs`}
                        className="rounded p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        <History className="h-4 w-4" />
                      </DashboardLink>
                    </TooltipTrigger>
                    <TooltipContent>Run history</TooltipContent>
                  </Tooltip>
                  {canEdit ? <>
                    <button
                      type="button"
                      onClick={() => toggleActive(flow)}
                      disabled={togglingId === flow.id}
                      className="rounded p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-primary"
                      title={isActive ? 'Pause flow' : 'Set live'}
                    >
                      {togglingId === flow.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : isActive ? (
                        <Pause className="h-4 w-4" />
                      ) : (
                        <Play className="h-4 w-4" />
                      )}
                    </button>
                  </> : null}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function EmptyState({
  templates,
  onUse,
  creating,
  canEdit,
}: {
  templates: TemplateSummary[]
  onUse: (slug?: string) => void
  creating: string | null
  canEdit: boolean
}) {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-dashed p-12 text-center">
        <Workflow className="mx-auto mb-4 h-10 w-10 text-muted-foreground/50" />
        <h2 className="text-lg font-semibold">No flows yet</h2>
        <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
          A flow answers WhatsApp messages for you: ask a question, branch on the reply, tag the
          contact, and hand off to an agent when it matters.
        </p>
        {canEdit && (
          <button
            type="button"
            onClick={() => onUse()}
            disabled={creating !== null}
            className="btn-primary mt-5"
          >
            {creating === 'blank' ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Plus className="mr-2 h-4 w-4" />
            )}
            Start from scratch
          </button>
        )}
      </div>

      {canEdit && templates.length > 0 && (
        <div>
          <div className="mb-3 flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold">Or start from a template</h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {templates.map((t) => {
              const meta = triggerMeta(t.trigger_type)
              return (
                <button
                  key={t.slug}
                  type="button"
                  onClick={() => onUse(t.slug)}
                  disabled={creating !== null}
                  className="card-surface p-4 text-left transition-colors hover:border-primary/50 disabled:opacity-60"
                >
                  <div className="flex items-center justify-between">
                    <span className={cn('badge', meta.pillClass)}>{meta.label}</span>
                    {creating === t.slug && <Loader2 className="h-4 w-4 animate-spin" />}
                  </div>
                  <p className="mt-2 font-medium">{t.name}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{t.description}</p>
                  <p className="mt-2 text-xs text-muted-foreground">{t.node_count} steps</p>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
