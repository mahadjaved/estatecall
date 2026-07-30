'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { format } from 'date-fns'
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Clock3,
  ExternalLink,
  FileSearch,
  Globe2,
  Loader2,
  RefreshCw,
} from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import { cn } from '@/lib/utils'

type ImportStatus = 'idle' | 'queued' | 'crawling' | 'processing' | 'importing' | 'completed' | 'failed'
type ImportSchedule = 'manual' | 'daily' | 'weekly' | 'monthly'

interface RecentPage {
  url: string
  status: string
  page_title: string | null
  skipped_reason: string | null
  error_message: string | null
  imported_at: string | null
}

interface WebsiteImportState {
  id: string
  source_url: string
  normalized_url: string
  root_hostname: string
  sitemap_url: string | null
  status: ImportStatus
  schedule: ImportSchedule
  crawl_version: number
  pages_discovered: number
  pages_imported: number
  pages_failed: number
  pages_skipped: number
  progress_current: number
  progress_total: number
  last_error: string | null
  last_crawl_at: string | null
  next_crawl_at: string | null
  started_at: string | null
  completed_at: string | null
  updated_at: string
  is_stale?: boolean
  recent_pages?: RecentPage[]
}

const STATUS_META: Record<ImportStatus, { label: string; tone: string; icon: typeof Clock3 }> = {
  idle: { label: 'Idle', tone: 'bg-muted text-muted-foreground border-border', icon: Clock3 },
  queued: { label: 'Queued', tone: 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/20', icon: Clock3 },
  crawling: { label: 'Crawling', tone: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20', icon: Loader2 },
  processing: { label: 'Processing', tone: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20', icon: Loader2 },
  importing: { label: 'Importing', tone: 'bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20', icon: Loader2 },
  completed: { label: 'Completed', tone: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20', icon: CheckCircle2 },
  failed: { label: 'Failed', tone: 'bg-destructive/10 text-destructive border-destructive/20', icon: AlertCircle },
}

const SCHEDULE_OPTIONS: Array<{ value: ImportSchedule; label: string; description: string }> = [
  { value: 'manual', label: 'Manual', description: 'Only import when you click Re-import.' },
  { value: 'daily', label: 'Daily', description: 'Refresh changed pages once per day.' },
  { value: 'weekly', label: 'Weekly', description: 'Refresh changed pages once per week.' },
  { value: 'monthly', label: 'Monthly', description: 'Refresh changed pages once per month.' },
]

function isRunning(status: ImportStatus) {
  return ['queued', 'crawling', 'processing', 'importing'].includes(status)
}

export default function WebsiteKnowledgeImport() {
  const [importState, setImportState] = useState<WebsiteImportState | null>(null)
  const [url, setUrl] = useState('')
  const [schedule, setSchedule] = useState<ImportSchedule>('manual')
  const [loading, setLoading] = useState(true)
  const [starting, setStarting] = useState(false)
  const [savingSchedule, setSavingSchedule] = useState(false)

  const running = importState ? isRunning(importState.status) : false
  const progress = useMemo(() => {
    if (!importState) return 0
    if (importState.progress_total > 0) return Math.min(100, Math.round((importState.progress_current / importState.progress_total) * 100))
    if (importState.status === 'queued') return 5
    if (importState.status === 'crawling') return 15
    if (importState.status === 'completed') return 100
    return 0
  }, [importState])

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    try {
      const res = await fetch('/api/ai/website-import')
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (!quiet) addToast({ title: data.error || 'Could not load website import status', type: 'error', variant: 'compact' })
        return
      }
      const nextImport = (data.import || null) as WebsiteImportState | null
      setImportState(nextImport)
      if (nextImport) {
        setUrl(nextImport.source_url)
        setSchedule(nextImport.schedule)
      }
    } catch {
      if (!quiet) addToast({ title: 'Could not reach the server', type: 'error', variant: 'compact' })
    } finally {
      if (!quiet) setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => load(true), 3000)
    return () => window.clearInterval(timer)
  }, [load, running])

  const startImport = async () => {
    if (!url.trim()) {
      addToast({ title: 'Enter a website URL', type: 'error', variant: 'compact' })
      return
    }
    setStarting(true)
    try {
      const res = await fetch('/api/ai/website-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, schedule }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        addToast({ title: data.error || 'Website import could not start', type: 'error', variant: 'compact' })
      } else {
        setImportState(data.import)
        addToast({ title: 'Website import started', description: 'You can leave this page while it runs.', type: 'success', variant: 'compact' })
      }
    } catch {
      addToast({ title: 'Network error', type: 'error', variant: 'compact' })
    }
    setStarting(false)
  }

  const saveSchedule = async (nextSchedule: ImportSchedule) => {
    setSchedule(nextSchedule)
    if (!importState) return
    setSavingSchedule(true)
    try {
      const res = await fetch('/api/ai/website-import', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ schedule: nextSchedule }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        setImportState(data.import)
        addToast({ title: 'Refresh schedule updated', type: 'success', variant: 'compact' })
      } else {
        addToast({ title: data.error || 'Could not update schedule', type: 'error', variant: 'compact' })
      }
    } catch {
      addToast({ title: 'Could not update schedule', type: 'error', variant: 'compact' })
    }
    setSavingSchedule(false)
  }

  const meta = STATUS_META[importState?.status || 'idle']
  const StatusIcon = meta.icon

  return (
    <div className="max-w-4xl space-y-8 pb-20">
      <section className="bg-card border rounded-xl overflow-hidden shadow-sm">
        <div className="p-6 border-b bg-muted/20 flex items-start justify-between gap-4">
          <div>
            <h2 className="font-semibold flex items-center gap-2">
              <Globe2 className="w-4 h-4 text-primary" /> Website Knowledge Import
            </h2>
            <p className="text-xs text-muted-foreground mt-1 max-w-2xl">
              Enter your public website once. EstateCall discovers useful pages, extracts clean business information, and imports it into the existing AI Knowledge Base.
            </p>
          </div>
          <span className={cn('inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border', meta.tone)}>
            <StatusIcon className={cn('w-3.5 h-3.5', running && 'animate-spin')} />
            {meta.label}
          </span>
        </div>

        <div className="p-6 space-y-6">
          {loading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-[1fr_auto]">
                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Website URL</label>
                  <input
                    className="input-field"
                    placeholder="https://www.yourrealty.com"
                    value={url}
                    onChange={(event) => setUrl(event.target.value)}
                    disabled={running}
                  />
                </div>
                <div className="flex items-end gap-2">
                  <button onClick={startImport} disabled={starting || running || !url.trim()} className="btn-primary h-11 min-w-[150px]">
                    {starting || running ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : importState ? <RefreshCw className="w-4 h-4 mr-2" /> : <FileSearch className="w-4 h-4 mr-2" />}
                    {importState ? 'Re-import' : 'Import Website'}
                  </button>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-4">
                <Metric label="Last crawl" value={formatDate(importState?.last_crawl_at)} />
                <Metric label="Pages discovered" value={String(importState?.pages_discovered ?? 0)} />
                <Metric label="Pages imported" value={String(importState?.pages_imported ?? 0)} />
                <Metric label="Crawl version" value={importState ? `v${importState.crawl_version}` : '—'} />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>
                    {running
                      ? `${importState?.progress_current ?? 0} of ${importState?.progress_total ?? 0} pages processed`
                      : importState?.status === 'completed'
                        ? 'Latest import completed'
                        : 'Progress'}
                  </span>
                  <span>{progress}%</span>
                </div>
                <div className="h-2 rounded-full bg-muted overflow-hidden">
                  <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${progress}%` }} />
                </div>
              </div>

              {importState?.last_error && (
                <div className="p-4 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-sm flex gap-3">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <p>{importState.last_error}</p>
                </div>
              )}

              {importState?.is_stale && (
                <div className="p-4 rounded-lg bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-900/30 text-amber-800 dark:text-amber-300 text-sm flex gap-3">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <p>The previous run was interrupted. Click Re-import to recover; unchanged pages will be skipped automatically.</p>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      <section className="bg-card border rounded-xl overflow-hidden shadow-sm">
        <div className="p-6 border-b bg-muted/20 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-primary" /> Automatic Refresh
            </h2>
            <p className="text-xs text-muted-foreground mt-1">Refreshes only changed pages and keeps imported knowledge synced.</p>
          </div>
          {savingSchedule && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
        </div>
        <div className="p-6 space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            {SCHEDULE_OPTIONS.map((option) => {
              const active = schedule === option.value
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => (importState ? saveSchedule(option.value) : setSchedule(option.value))}
                  disabled={savingSchedule}
                  className={cn(
                    'text-left rounded-xl border p-4 transition-colors disabled:opacity-60',
                    active ? 'border-primary bg-primary/5' : 'hover:border-primary/50 bg-card'
                  )}
                >
                  <p className="text-sm font-semibold">{option.label}</p>
                  <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">{option.description}</p>
                </button>
              )
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            Next scheduled refresh: <span className="font-medium text-foreground">{formatDate(importState?.next_crawl_at)}</span>
          </p>
        </div>
      </section>

      {importState && (importState.recent_pages?.length || 0) > 0 && (
        <section className="bg-card border rounded-xl overflow-hidden shadow-sm">
          <div className="p-6 border-b bg-muted/20">
            <h2 className="font-semibold flex items-center gap-2"><FileSearch className="w-4 h-4 text-primary" /> Recent Pages</h2>
            <p className="text-xs text-muted-foreground mt-1">A quick view of pages from the latest crawl.</p>
          </div>
          <div className="divide-y">
            {importState.recent_pages!.map((page) => (
              <div key={page.url} className="p-4 flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center shrink-0">
                  <FileSearch className="w-4 h-4 text-muted-foreground" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold truncate max-w-full">{page.page_title || page.url}</p>
                    <span className="text-[10px] uppercase tracking-wider font-bold px-2 py-0.5 rounded bg-muted text-muted-foreground">{page.status}</span>
                  </div>
                  <a href={page.url} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline flex items-center gap-1 truncate mt-1">
                    {page.url} <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                  {(page.error_message || page.skipped_reason) && (
                    <p className="text-xs text-muted-foreground mt-1">{page.error_message || page.skipped_reason}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border bg-muted/20 p-4">
      <p className="text-[11px] uppercase tracking-wider font-bold text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold mt-1">{value}</p>
    </div>
  )
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  try {
    return format(new Date(value), 'MMM d, yyyy h:mm a')
  } catch {
    return '—'
  }
}
