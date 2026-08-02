'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { format } from 'date-fns'
import {
  AlertCircle,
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

import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'

type ImportStatus = 'idle' | 'queued' | 'crawling' | 'processing' | 'importing' | 'completed' | 'failed'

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
  crawl_version: number
  pages_discovered: number
  pages_imported: number
  pages_failed: number
  pages_skipped: number
  progress_current: number
  progress_total: number
  last_error: string | null
  last_crawl_at: string | null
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

function isRunning(status: ImportStatus) {
  return ['queued', 'crawling', 'processing', 'importing'].includes(status)
}

export default function WebsiteKnowledgeImport() {
  const [importState, setImportState] = useState<WebsiteImportState | null>(null)
  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(true)
  const [starting, setStarting] = useState(false)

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
      if (nextImport) setUrl(nextImport.source_url)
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
        body: JSON.stringify({ url }),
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

  const meta = STATUS_META[importState?.status || 'idle']
  const StatusIcon = meta.icon

  return (
    <div className="max-w-4xl space-y-8 pb-20">
      <section className="space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight flex items-center gap-2">
              <Globe2 className="w-5 h-5" /> Website Knowledge Import
            </h2>
            <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
              Enter your public website once. EstateCall discovers useful pages, extracts clean business information, and imports it into the existing AI Knowledge Base. Use Re-import whenever your website changes.
            </p>
          </div>
          <span className={cn('inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border', meta.tone)}>
            <StatusIcon className={cn('w-3.5 h-3.5', running && 'animate-spin')} />
            {meta.label}
          </span>
        </div>

        <div className="space-y-6 pt-2">
          {loading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <>
              <div className="flex items-end gap-3 max-w-xl">
                <div className="space-y-3 flex-1">
                  <Label>Website URL</Label>
                  <Input
                    placeholder="https://www.yourrealty.com"
                    value={url}
                    onChange={(event) => setUrl(event.target.value)}
                    disabled={running}
                  />
                </div>
                <Button onClick={startImport} disabled={starting || running || !url.trim()} className="min-w-[120px]">
                  {starting || running ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : importState ? <RefreshCw className="w-4 h-4 mr-2" /> : <FileSearch className="w-4 h-4 mr-2" />}
                  {importState ? 'Re-import' : 'Import'}
                </Button>
              </div>

              {importState && (
                <div className="text-sm text-muted-foreground pt-4">
                  <div className="flex items-center gap-1.5 mb-1">
                     <CheckCircle2 className="w-4 h-4 text-[hsl(var(--success))]" />
                     <span className="font-medium text-foreground">Last imported {formatDate(importState.last_crawl_at)}</span>
                  </div>
                  <p>{importState.pages_imported} {importState.pages_imported === 1 ? 'page' : 'pages'} imported</p>
                  {importState.pages_failed > 0 && (
                    <p className="text-destructive mt-1">
                      {importState.pages_failed === 1 ? '1 page failed to import' : `${importState.pages_failed} pages failed to import`} 
                      {importState.last_error ? ` [ ${importState.last_error} ]` : ''}
                    </p>
                  )}
                </div>
              )}

              {running && (
                <div className="space-y-2 max-w-xl">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>
                      {`${importState?.progress_current ?? 0} of ${importState?.progress_total ?? 0} pages processed`}
                    </span>
                    <span>{progress}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-muted overflow-hidden">
                    <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${progress}%` }} />
                  </div>
                </div>
              )}

              {!running && importState?.last_error && importState.pages_failed === 0 && (
                <div className="p-4 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-sm flex gap-3 max-w-xl">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <p>{importState.last_error}</p>
                </div>
              )}

              {importState?.is_stale && (
                <div className="p-4 rounded-lg bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-900/30 text-amber-800 dark:text-amber-300 text-sm flex gap-3 max-w-xl">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <p>The previous run was interrupted. Click Re-import to recover; unchanged pages will be skipped automatically.</p>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {importState && (importState.recent_pages?.length || 0) > 0 && (
        <section className="space-y-4 pt-6">
          <div>
            <h2 className="text-lg font-semibold tracking-tight flex items-center gap-2">
              <FileSearch className="w-5 h-5" /> Recent Pages
            </h2>
            <p className="text-sm text-muted-foreground mt-1">A quick view of pages from the latest crawl.</p>
          </div>
          <div className="grid gap-4 pt-2">
            {importState.recent_pages!.filter(p => p.status !== 'skipped' && p.status !== 'unchanged').map((page) => (
              <div key={page.url} className="p-4 flex items-start gap-4 rounded-xl border bg-card">
                <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center shrink-0">
                  <FileSearch className="w-5 h-5 text-muted-foreground" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold truncate max-w-full">{page.page_title || page.url}</p>
                    <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-muted text-muted-foreground capitalize">{page.status}</span>
                  </div>
                  <a href={page.url} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline flex items-center gap-1 truncate mt-1">
                    {page.url} <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                  {(page.error_message || page.skipped_reason) && (
                    <p className="text-xs text-destructive mt-1">{page.error_message || page.skipped_reason}</p>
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

function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  try {
    return format(new Date(value), 'MMM d, yyyy • h:mm a')
  } catch {
    return '—'
  }
}
