'use client'

/**
 * Flow run history.
 *
 * Each row is one customer's journey through the flow; expanding it shows the
 * full event timeline (nodes entered, messages sent, replies, fallbacks), which
 * is how you debug a flow that isn't behaving.
 */

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import {
  ArrowLeft,
  ChevronDown,
  CircleDot,
  Loader2,
  PlayCircle,
  RefreshCw,
} from 'lucide-react'
import { cn } from '@/lib/utils'

interface RunEvent {
  id: string
  event_type: string
  node_key: string | null
  payload: Record<string, unknown>
  created_at: string
}

interface Run {
  id: string
  status: string
  current_node_key: string | null
  vars: Record<string, unknown>
  reprompt_count: number
  started_at: string
  last_advanced_at: string
  ended_at: string | null
  end_reason: string | null
  contact_name: string | null
  contact_phone: string | null
  events: RunEvent[]
}

const STATUS_TONE: Record<string, string> = {
  active: 'bg-blue-500/10 text-blue-600 border-blue-500/30',
  completed: 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30',
  handed_off: 'bg-amber-500/10 text-amber-600 border-amber-500/30',
  timed_out: 'bg-muted text-muted-foreground border-border',
  paused_by_agent: 'bg-muted text-muted-foreground border-border',
  failed: 'bg-destructive/10 text-destructive border-destructive/30',
}

const EVENT_TONE: Record<string, string> = {
  started: 'text-emerald-600',
  node_entered: 'text-muted-foreground',
  message_sent: 'text-blue-600',
  reply_received: 'text-primary',
  fallback_fired: 'text-amber-600',
  handoff: 'text-amber-600',
  timeout: 'text-muted-foreground',
  error: 'text-destructive',
  completed: 'text-emerald-600',
}

export default function FlowRunsPage() {
  const params = useParams<{ id: string }>()
  const [runs, setRuns] = useState<Run[]>([])
  const [loading, setLoading] = useState(true)
  const [expanded, setExpanded] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/flows/${params.id}/runs`, { cache: 'no-store' })
      if (res.ok) setRuns((await res.json()).runs || [])
    } catch {
      /* transient — the refresh button is right there */
    }
    setLoading(false)
  }, [params.id])

  useEffect(() => {
    load()
  }, [load])

  const counts = runs.reduce<Record<string, number>>((acc, run) => {
    acc[run.status] = (acc[run.status] || 0) + 1
    return acc
  }, {})

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href={`/admin/flows/${params.id}`} className="p-2 rounded-md hover:bg-muted transition-colors">
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <h1 className="text-xl font-bold tracking-tight">Flow runs</h1>
            <p className="text-sm text-muted-foreground">Every customer journey through this flow.</p>
          </div>
        </div>
        <button onClick={load} className="btn-secondary h-9 px-3 text-xs">
          <RefreshCw className={cn('w-3.5 h-3.5 mr-1.5', loading && 'animate-spin')} /> Refresh
        </button>
      </div>

      {runs.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {Object.entries(counts).map(([status, count]) => (
            <span
              key={status}
              className={cn('rounded-full border px-2.5 py-1 text-[11px] font-medium capitalize', STATUS_TONE[status] || STATUS_TONE.timed_out)}
            >
              {status.replace(/_/g, ' ')}: {count}
            </span>
          ))}
        </div>
      )}

      <div className="bg-card border rounded-xl shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-12 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        ) : runs.length === 0 ? (
          <div className="p-12 text-center">
            <PlayCircle className="w-10 h-10 mx-auto text-muted-foreground/40" />
            <p className="text-sm font-medium mt-3">No runs yet</p>
            <p className="text-xs text-muted-foreground mt-1">
              Activate the flow and send a matching WhatsApp message to see runs appear here.
            </p>
          </div>
        ) : (
          <div className="divide-y">
            {runs.map((run) => {
              const open = expanded === run.id
              return (
                <div key={run.id}>
                  <button
                    onClick={() => setExpanded(open ? null : run.id)}
                    className="w-full p-4 flex items-center justify-between gap-4 text-left hover:bg-muted/30 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={cn(
                          'shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider capitalize',
                          STATUS_TONE[run.status] || STATUS_TONE.timed_out
                        )}
                      >
                        {run.status.replace(/_/g, ' ')}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">
                          {run.contact_name || run.contact_phone || 'Unknown contact'}
                        </p>
                        <p className="text-xs text-muted-foreground truncate">
                          {run.current_node_key ? `At: ${run.current_node_key} · ` : ''}
                          Started {new Date(run.started_at).toLocaleString()}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-[11px] text-muted-foreground hidden sm:block">
                        {run.events.length} event{run.events.length === 1 ? '' : 's'}
                      </span>
                      <ChevronDown className={cn('w-4 h-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
                    </div>
                  </button>

                  {open && (
                    <div className="px-4 pb-4 space-y-4 bg-muted/20">
                      {Object.keys(run.vars || {}).length > 0 && (
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
                            Collected data
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {Object.entries(run.vars).map(([key, value]) => (
                              <span key={key} className="rounded-md border bg-card px-2 py-1 text-[11px]">
                                <span className="text-muted-foreground">{key}:</span>{' '}
                                <span className="font-medium">{String(value)}</span>
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-2">Timeline</p>
                        <div className="space-y-1.5 border-l-2 border-border pl-4 ml-1">
                          {run.events.map((event) => (
                            <div key={event.id} className="relative">
                              <CircleDot
                                className={cn(
                                  'absolute -left-[21px] top-0.5 w-3 h-3 bg-background rounded-full',
                                  EVENT_TONE[event.event_type] || 'text-muted-foreground'
                                )}
                              />
                              <p className="text-[11.5px]">
                                <span className={cn('font-medium', EVENT_TONE[event.event_type])}>
                                  {event.event_type.replace(/_/g, ' ')}
                                </span>
                                {event.node_key && <span className="text-muted-foreground"> · {event.node_key}</span>}
                                <span className="text-muted-foreground/70">
                                  {' '}
                                  · {new Date(event.created_at).toLocaleTimeString()}
                                </span>
                              </p>
                              {renderPayload(event.payload)}
                            </div>
                          ))}
                        </div>
                      </div>

                      {run.end_reason && (
                        <p className="text-[11px] text-muted-foreground">
                          Ended: <span className="font-medium">{run.end_reason}</span>
                          {run.ended_at && ` at ${new Date(run.ended_at).toLocaleString()}`}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

/** Show only the payload fields that help a human debug the run. */
function renderPayload(payload: Record<string, unknown>) {
  if (!payload) return null
  const interesting = ['text', 'reply_id', 'message', 'decision', 'condition_result', 'note', 'reason', 'resume_at']
  const entries = interesting
    .filter((key) => payload[key] !== undefined && payload[key] !== null && payload[key] !== '')
    .map((key) => `${key}: ${String(payload[key])}`)

  if (entries.length === 0) return null
  return <p className="text-[11px] text-muted-foreground truncate">{entries.join(' · ')}</p>
}
