'use client'

/**
 * Run history for one flow.
 *
 * Ported from wacrm's `src/app/(dashboard)/flows/[id]/runs/page.tsx`.
 *
 * Each row is one run; expanding it reveals the append-only
 * `flow_run_events` timeline — which node was entered, what was sent,
 * what the customer replied, and why the run ended. That timeline is
 * the only place a failed run explains itself, so it is fetched
 * eagerly with `?expand=events` rather than lazily per row.
 *
 * There is also a "Run for a contact" action here: it is how a
 * `manual`-trigger flow is executed, and the quickest way to test a
 * flow you just authored.
 */

import { LoadingRows } from '@/components/dashboard-skeleton'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { DashboardLink } from '@/components/dashboard-navigation-progress'
import { useParams } from 'next/navigation'
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Loader2,
  Play,
  RefreshCw,
} from 'lucide-react'
import { format } from 'date-fns'

import { addToast } from '@/lib/toast-store'
import { useModuleAccess } from '@/hooks/use-business-access'
import { createClient } from '@/lib/supabase/client'
import { RUN_STATUS_META } from '@/lib/flows/node-meta'
import type { FlowRunEventRow, FlowRunRow } from '@/lib/flows/types'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

interface RunRow extends FlowRunRow {
  contacts?: { id: string; name: string | null; phone_number: string } | null
  events?: FlowRunEventRow[]
}

interface ContactOption {
  id: string
  name: string | null
  phone_number: string
}

const EVENT_LABEL: Record<string, string> = {
  started: 'Run started',
  node_entered: 'Entered step',
  message_sent: 'Message sent',
  reply_received: 'Customer replied',
  waiting: 'Waiting',
  fallback_fired: 'Fallback',
  handoff: 'Handed to an agent',
  timeout: 'Timed out',
  error: 'Error',
  completed: 'Completed',
}

export default function FlowRunsPage() {
  const { canEdit } = useModuleAccess('flows')
  const params = useParams<{ id: string }>()
  const flowId = params.id

  const [flowName, setFlowName] = useState('')
  const [runs, setRuns] = useState<RunRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [runDialogOpen, setRunDialogOpen] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(
        `/api/flows/${flowId}/runs?page=${page}&status=${status}&expand=events`,
        { cache: 'no-store' }
      )
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Could not load run history')
      setFlowName(json.flow?.name || '')
      setRuns(json.runs || [])
      setTotal(json.total || 0)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load run history')
    } finally {
      setLoading(false)
    }
  }, [flowId, page, status])

  useEffect(() => {
    void load()
  }, [load])

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const totalPages = Math.max(1, Math.ceil(total / 25))

  return (
    <div className="animate-in space-y-5 pb-20 duration-500 fade-in">
      <div className="space-y-3">
        <DashboardLink
          href={`/admin/flows/${flowId}`}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back to the flow
        </DashboardLink>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold">Run history</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {flowName ? `${flowName} · ` : ''}
              {total} {total === 1 ? 'run' : 'runs'}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" onClick={() => load()} className="btn-secondary h-9 px-3 text-xs">
              <RefreshCw className={cn('mr-1.5 h-3.5 w-3.5', loading && 'animate-spin')} />
              Refresh
            </button>
            {canEdit ? <>
              <button
                type="button"
                onClick={() => setRunDialogOpen(true)}
                className="btn-primary h-9 px-3 text-xs"
              >
                <Play className="mr-1.5 h-3.5 w-3.5" /> Run for a contact
              </button>
            </> : null}
          </div>
        </div>
      </div>

      {/*
        'timed_out' is legacy — it was only ever written by the
        cron-driven idle-run sweep, which has been removed. The filter
        stays so historical runs remain findable; on a fresh database it
        simply matches nothing.
      */}
      <div className="inline-flex flex-wrap rounded-lg border p-0.5">
        {['all', 'active', 'completed', 'handed_off', 'timed_out', 'failed'].map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => {
              setStatus(s)
              setPage(1)
            }}
            className={cn(
              'rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
              status === s ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {s === 'all' ? 'All' : RUN_STATUS_META[s]?.label ?? s}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingRows label="Loading flow runs…" className="rounded-lg border" />
      ) : error ? (
        <div className="rounded-xl border border-dashed p-12 text-center">
          <AlertCircle className="mx-auto mb-3 h-8 w-8 text-muted-foreground/50" />
          <p className="text-sm font-medium">{error}</p>
        </div>
      ) : runs.length === 0 ? (
        <div className="rounded-xl border border-dashed p-12 text-center">
          <p className="text-sm font-medium">No runs yet</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Runs appear here as soon as the flow&rsquo;s trigger fires.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {runs.map((run) => {
            const meta = RUN_STATUS_META[run.status] ?? {
              label: run.status,
              pillClass: 'border-border bg-muted text-muted-foreground',
            }
            const isOpen = expanded.has(run.id)
            const contact = run.contacts
            return (
              <div key={run.id} className="card-surface overflow-hidden">
                <button
                  type="button"
                  onClick={() => toggle(run.id)}
                  className="flex w-full items-center gap-3 p-4 text-left"
                >
                  {isOpen ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium">
                        {contact?.name || contact?.phone_number || 'Deleted contact'}
                      </span>
                      <span className={cn('badge', meta.pillClass)}>{meta.label}</span>
                      {run.trigger_event && (
                        <span className="badge border-border bg-muted text-muted-foreground">
                          {run.trigger_event.replace(/_/g, ' ')}
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      Started {format(new Date(run.started_at), 'd MMM yyyy, HH:mm')}
                      {run.current_node_key && run.status === 'active' && ` · at "${run.current_node_key}"`}
                      {run.end_reason && ` · ${run.end_reason.replace(/_/g, ' ')}`}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {run.events?.length ?? 0} events
                  </span>
                </button>

                {isOpen && (
                  <div className="border-t bg-muted/20 p-4">
                    {!run.events?.length ? (
                      <p className="text-xs text-muted-foreground">No events recorded.</p>
                    ) : (
                      <ol className="space-y-2">
                        {run.events.map((ev) => (
                          <li key={ev.id} className="flex gap-3 text-xs">
                            <span className="w-28 shrink-0 tabular-nums text-muted-foreground">
                              {format(new Date(ev.created_at), 'HH:mm:ss')}
                            </span>
                            <span
                              className={cn(
                                'w-40 shrink-0 font-medium',
                                ev.event_type === 'error' && 'text-destructive',
                                ev.event_type === 'completed' && 'text-emerald-600',
                                ev.event_type === 'handoff' && 'text-amber-600'
                              )}
                            >
                              {EVENT_LABEL[ev.event_type] ?? ev.event_type}
                            </span>
                            <span className="min-w-0 flex-1 text-muted-foreground">
                              {ev.node_key && <code className="mr-2">{ev.node_key}</code>}
                              {describePayload(ev)}
                            </span>
                          </li>
                        ))}
                      </ol>
                    )}

                    {Object.keys(run.vars ?? {}).filter((k) => !k.startsWith('_')).length > 0 && (
                      <div className="mt-4 border-t pt-3">
                        <p className="mb-1.5 text-xs font-semibold">Collected answers</p>
                        <dl className="grid gap-1 sm:grid-cols-2">
                          {Object.entries(run.vars)
                            .filter(([k]) => !k.startsWith('_'))
                            .map(([k, v]) => (
                              <div key={k} className="flex gap-2 text-xs">
                                <dt className="font-mono text-muted-foreground">{k}</dt>
                                <dd className="min-w-0 flex-1 truncate">
                                  {typeof v === 'string' ? v : JSON.stringify(v)}
                                </dd>
                              </div>
                            ))}
                        </dl>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1}
            className="btn-secondary h-9 px-3 text-xs"
          >
            Previous
          </button>
          <span className="text-xs text-muted-foreground">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page >= totalPages}
            className="btn-secondary h-9 px-3 text-xs"
          >
            Next
          </button>
        </div>
      )}

      {canEdit && runDialogOpen && (
        <RunForContactDialog
          flowId={flowId}
          onClose={() => setRunDialogOpen(false)}
          onStarted={() => {
            setRunDialogOpen(false)
            void load()
          }}
        />
      )}
    </div>
  )
}

/** Render the useful part of an event payload as one readable line. */
function describePayload(ev: FlowRunEventRow): string {
  const p = ev.payload ?? {}
  const bits: string[] = []

  if (p.node_type) bits.push(String(p.node_type).replace(/_/g, ' '))
  if (p.reason) bits.push(String(p.reason).replace(/_/g, ' '))
  if (p.detail) bits.push(String(p.detail))
  if (p.condition_result) bits.push(`→ ${p.condition_result}`)
  if (p.advancing_to) bits.push(`to "${p.advancing_to}"`)
  if (p.captured_key) bits.push(`saved ${p.captured_key} (${p.captured_length} chars)`)
  if (p.reply_id) bits.push(`tapped "${p.reply_id}"`)
  else if (p.reply_kind === 'text') bits.push(`typed ${p.text_length ?? 0} chars`)
  if (p.action) bits.push(`action: ${p.action}`)
  if (p.resume_at) bits.push(`resumes ${format(new Date(String(p.resume_at)), 'd MMM HH:mm')}`)
  if (p.idle_hours) bits.push(`idle ${p.idle_hours}h`)
  if (p.note) bits.push(String(p.note))
  if (p.ticket) bits.push('ticket created')
  if (p.webhook) bits.push('webhook ok')

  return bits.join(' · ')
}

function RunForContactDialog({
  flowId,
  onClose,
  onStarted,
}: {
  flowId: string
  onClose: () => void
  onStarted: () => void
}) {
  const [contacts, setContacts] = useState<ContactOption[]>([])
  const [selected, setSelected] = useState('')
  const [starting, setStarting] = useState(false)
  const [search, setSearch] = useState('')

  useEffect(() => {
    const supabase = createClient()
    if (!supabase) return
    void supabase
      .from('contacts')
      .select('id, name, phone_number')
      .order('last_message_at', { ascending: false, nullsFirst: false })
      .limit(200)
      .then((res: { data: unknown }) => setContacts((res.data as ContactOption[]) || []))
  }, [])

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return contacts.slice(0, 50)
    return contacts
      .filter(
        (c) => (c.name ?? '').toLowerCase().includes(q) || (c.phone_number ?? '').includes(q)
      )
      .slice(0, 50)
  }, [contacts, search])

  const start = async () => {
    if (!selected) return
    setStarting(true)
    try {
      const res = await fetch(`/api/flows/${flowId}/run`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ contact_id: selected }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Could not start the flow')
      addToast({ title: 'Flow started', type: 'success', variant: 'compact' })
      onStarted()
    } catch (err) {
      addToast({
        title: err instanceof Error ? err.message : 'Could not start the flow',
        type: 'error',
        variant: 'compact',
      })
      setStarting(false)
    }
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="flex max-h-[80vh] flex-col sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Run this flow now</DialogTitle>
          <DialogDescription>
            Pick a contact. They&rsquo;ll receive the flow&rsquo;s first message immediately.
          </DialogDescription>
        </DialogHeader>

        <Input
          placeholder="Search contacts…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
          {visible.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No contacts found.</p>
          ) : (
            visible.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelected(c.id)}
                className={cn(
                  'w-full rounded-md px-3 py-2 text-left text-sm transition-colors',
                  selected === c.id ? 'bg-primary/10 text-primary' : 'hover:bg-muted'
                )}
              >
                <span className="block font-medium">{c.name || c.phone_number}</span>
                {c.name && (
                  <span className="block text-xs text-muted-foreground">{c.phone_number}</span>
                )}
              </button>
            ))
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={start} disabled={!selected || starting} className="gap-1.5">
            {starting ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Play className="size-4" />
            )}
            Start run
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
