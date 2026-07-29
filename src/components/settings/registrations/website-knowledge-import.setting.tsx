'use client'

/**
 * Settings → Website Knowledge Import.
 *
 * Allows the user to enter their website URL and trigger an automated
 * crawl/import pipeline that populates the AI Knowledge Base.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { Globe, Loader2, RefreshCw, Trash2, CheckCircle2, XCircle, AlertCircle, ExternalLink } from 'lucide-react'

import { addToast } from '@/lib/toast-store'
import { useModuleAccess } from '@/hooks/use-business-access'
import type { SettingCategory, SettingRegistration } from '@/lib/settings-registry'

const WEBSITE_IMPORT_CATEGORY: SettingCategory = {
  id: 'website-knowledge',
  label: 'Website Knowledge',
  icon: Globe,
  group: 'workspace',
  order: 7,
}

export const setting: SettingRegistration = {
  category: WEBSITE_IMPORT_CATEGORY,
  key: 'website-knowledge-import',
  order: 1,
}

interface ImportJob {
  id: string
  website_url: string
  status: string
  pages_discovered: number
  pages_processed: number
  pages_imported: number
  pages_failed: number
  pages_skipped: number
  error_message: string | null
  started_at: string | null
  completed_at: string | null
  created_at: string
}

interface ImportConfig {
  website_url: string | null
  auto_refresh: string
  last_crawl_at: string | null
  total_pages_imported: number
}

interface PageStats {
  total: number
  imported: number
  failed: number
  skipped: number
  pending: number
}

interface RecentPage {
  url: string
  title: string | null
  page_type: string | null
  status: string
  error_message: string | null
}

export default function WebsiteKnowledgeImportSetting() {
  const { canEdit } = useModuleAccess('ai_agent')
  const [websiteUrl, setWebsiteUrl] = useState('')
  const [config, setConfig] = useState<ImportConfig | null>(null)
  const [job, setJob] = useState<ImportJob | null>(null)
  const [pages, setPages] = useState<PageStats | null>(null)
  const [recentPages, setRecentPages] = useState<RecentPage[]>([])
  const [loading, setLoading] = useState(true)
  const [starting, setStarting] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current)
      pollRef.current = null
    }
  }, [])

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/ai/website-import', { cache: 'no-store' })
      if (!res.ok) return
      const data = await res.json()

      if (data.config) setConfig(data.config)
      if (data.job) setJob(data.job)
      if (data.pages) setPages(data.pages)
      if (data.recentPages) setRecentPages(data.recentPages)

      // Pre-fill the URL field from config.
      if (data.config?.website_url && !websiteUrl) {
        setWebsiteUrl(data.config.website_url)
      }
    } catch {
      // Network error, will retry on next poll.
    }
  }, [websiteUrl])

  const startPolling = useCallback(() => {
    stopPolling()
    pollRef.current = setInterval(fetchStatus, 2000)
  }, [fetchStatus, stopPolling])

  // Initial load.
  useEffect(() => {
    setLoading(true)
    fetchStatus().finally(() => setLoading(false))
    return () => stopPolling()
  }, [fetchStatus, stopPolling])

  // Start polling if there's an active job.
  useEffect(() => {
    if (job && ['queued', 'crawling', 'processing', 'importing'].includes(job.status)) {
      startPolling()
    } else {
      stopPolling()
    }
  }, [job?.status, startPolling, stopPolling])

  const startImport = async () => {
    if (!websiteUrl.trim()) {
      addToast({ title: 'Please enter a website URL', type: 'warning', variant: 'compact' })
      return
    }

    setStarting(true)
    try {
      const res = await fetch('/api/ai/website-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ website_url: websiteUrl.trim() }),
      })
      const data = await res.json()

      if (!res.ok) {
        addToast({ title: data.error || 'Failed to start import', type: 'error', variant: 'compact' })
        return
      }

      setJob(data.job)
      startPolling()
      addToast({ title: 'Website import started', description: 'Your website is being analyzed...', type: 'success', variant: 'compact' })
    } catch {
      addToast({ title: 'Failed to start import', type: 'error', variant: 'compact' })
    } finally {
      setStarting(false)
    }
  }

  const deleteAll = async () => {
    if (!confirm('This will remove all imported website knowledge from the AI Knowledge Base. Continue?')) return

    setDeleting(true)
    try {
      const res = await fetch('/api/ai/website-import', { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        addToast({ title: data.error || 'Failed to delete', type: 'error', variant: 'compact' })
        return
      }
      setJob(null)
      setPages(null)
      setRecentPages([])
      addToast({ title: 'All imported website knowledge has been removed', type: 'success', variant: 'compact' })
    } catch {
      addToast({ title: 'Failed to delete imported knowledge', type: 'error', variant: 'compact' })
    } finally {
      setDeleting(false)
    }
  }

  const isActive = job && ['queued', 'crawling', 'processing', 'importing'].includes(job.status)
  const isCompleted = job?.status === 'completed'
  const isFailed = job?.status === 'failed'
  const progress = pages ? Math.round(((pages.imported + pages.failed + pages.skipped) / Math.max(pages.total, 1)) * 100) : 0

  if (loading) {
    return (
      <div className="rounded-xl border bg-card p-5">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          <span className="text-sm">Loading...</span>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-xl border bg-card p-5">
      {/* Header */}
      <div className="mb-4 flex items-center gap-2">
        <Globe className="size-4 text-primary" />
        <h3 className="text-base font-semibold text-foreground">Website Knowledge Import</h3>
      </div>
      <p className="mb-5 text-sm text-muted-foreground">
        Automatically discover and import content from your website into the AI Knowledge Base.
        Your AI agents will instantly be able to answer questions based on your website content.
      </p>

      {/* URL Input */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label className="mb-1.5 block text-sm font-medium text-foreground">Website URL</label>
          <input
            className="input-field w-full"
            placeholder="https://your-realty-website.com"
            value={websiteUrl}
            onChange={(e) => setWebsiteUrl(e.target.value)}
            disabled={!canEdit || !!isActive}
          />
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            className="btn-primary inline-flex items-center gap-2"
            onClick={startImport}
            disabled={!canEdit || starting || !!isActive}
          >
            {starting || isActive ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Globe className="size-4" />
            )}
            {isActive ? 'Importing...' : config?.last_crawl_at ? 'Re-import' : 'Import Website'}
          </button>
          {(isCompleted || isFailed) && (
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-lg border bg-card px-3 py-2 text-sm font-medium text-foreground shadow-sm transition-colors hover:bg-muted/60 disabled:opacity-50"
              onClick={startImport}
              disabled={!canEdit || starting || !!isActive}
            >
              <RefreshCw className="size-3.5" />
              Refresh
            </button>
          )}
        </div>
      </div>

      {!canEdit && (
        <p className="mb-4 text-xs text-muted-foreground">Only owners and admins can manage website imports.</p>
      )}

      {/* Status Display */}
      {job && (
        <div className="mb-5 space-y-4">
          {/* Job Status */}
          <div className="flex items-center gap-3 rounded-lg border bg-muted/30 p-3">
            <StatusIcon status={job.status} />
            <div className="flex-1">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-foreground">
                  {statusLabel(job.status)}
                </span>
                {isActive && (
                  <span className="text-xs text-muted-foreground">
                    {job.pages_discovered} pages discovered
                  </span>
                )}
              </div>
              {job.error_message && (
                <p className="mt-0.5 text-xs text-destructive">{job.error_message}</p>
              )}
              {job.completed_at && (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Completed {new Date(job.completed_at).toLocaleString()}
                </p>
              )}
            </div>
            {job.website_url && (
              <a
                href={job.website_url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-primary hover:underline"
              >
                <ExternalLink className="mr-1 inline size-3" />
                View site
              </a>
            )}
          </div>

          {/* Progress Bar */}
          {isActive && pages && pages.total > 0 && (
            <div>
              <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
                <span>Progress</span>
                <span>{progress}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-all duration-500"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          {/* Stats Grid */}
          {pages && pages.total > 0 && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <StatCard label="Discovered" value={pages.total} />
              <StatCard label="Imported" value={pages.imported} tone="success" />
              <StatCard label="Skipped" value={pages.skipped} tone="muted" />
              <StatCard label="Failed" value={pages.failed} tone="error" />
              <StatCard label="Pending" value={pages.pending} tone="muted" />
            </div>
          )}

          {/* Config Summary */}
          {config && (
            <div className="flex items-center gap-4 text-xs text-muted-foreground">
              {config.last_crawl_at && (
                <span>Last crawl: {new Date(config.last_crawl_at).toLocaleDateString()}</span>
              )}
              {config.total_pages_imported > 0 && (
                <span>{config.total_pages_imported} pages in knowledge base</span>
              )}
            </div>
          )}

          {/* Recent Pages */}
          {recentPages.length > 0 && (
            <div>
              <h4 className="mb-2 text-sm font-medium text-foreground">Recent Pages</h4>
              <div className="max-h-60 space-y-1 overflow-y-auto rounded-lg border bg-muted/20 p-2">
                {recentPages.slice(0, 15).map((page, i) => (
                  <div key={i} className="space-y-1">
                    <div className="flex items-center gap-2 rounded px-2 py-1.5 text-xs">
                      <PageStatusIcon status={page.status} />
                      <span className="min-w-0 flex-1 truncate text-foreground" title={page.url}>
                        {page.title || page.url}
                      </span>
                      {page.page_type && (
                        <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                          {page.page_type}
                        </span>
                      )}
                    </div>
                    {page.status === 'failed' && page.error_message && (
                      <div className="ml-5 rounded bg-destructive/10 px-2 py-1 text-[10px] text-destructive">
                        {page.error_message}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Empty State */}
      {!job && (
        <div className="rounded-lg border border-dashed bg-muted/10 p-6 text-center">
          <Globe className="mx-auto mb-2 size-8 text-muted-foreground/50" />
          <p className="text-sm text-muted-foreground">
            Enter your website URL above and click Import to automatically populate your AI Knowledge Base.
          </p>
        </div>
      )}

      {/* Delete Button */}
      {config && canEdit && (
        <div className="mt-5 border-t pt-4">
          <button
            type="button"
            className="inline-flex items-center gap-1.5 text-sm text-destructive hover:text-destructive/80 disabled:opacity-50"
            onClick={deleteAll}
            disabled={deleting || !!isActive}
          >
            {deleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
            Remove all imported website knowledge
          </button>
        </div>
      )}
    </div>
  )
}

function StatusIcon({ status }: { status: string }) {
  switch (status) {
    case 'completed':
      return <CheckCircle2 className="size-5 text-green-500" />
    case 'failed':
      return <XCircle className="size-5 text-destructive" />
    case 'queued':
    case 'crawling':
    case 'processing':
    case 'importing':
      return <Loader2 className="size-5 animate-spin text-primary" />
    default:
      return <AlertCircle className="size-5 text-muted-foreground" />
  }
}

function PageStatusIcon({ status }: { status: string }) {
  switch (status) {
    case 'imported':
      return <CheckCircle2 className="size-3 text-green-500" />
    case 'failed':
      return <XCircle className="size-3 text-destructive" />
    case 'skipped':
      return <AlertCircle className="size-3 text-muted-foreground" />
    default:
      return <Loader2 className="size-3 animate-spin text-primary" />
  }
}

function statusLabel(status: string): string {
  switch (status) {
    case 'queued': return 'Queued'
    case 'crawling': return 'Crawling website...'
    case 'processing': return 'Processing pages...'
    case 'importing': return 'Importing to knowledge base...'
    case 'completed': return 'Import completed'
    case 'failed': return 'Import failed'
    default: return status
  }
}

function StatCard({ label, value, tone = 'default' }: { label: string; value: number; tone?: 'default' | 'success' | 'error' | 'muted' }) {
  const colorClass = {
    default: 'text-foreground',
    success: 'text-green-600 dark:text-green-400',
    error: 'text-destructive',
    muted: 'text-muted-foreground',
  }[tone]

  return (
    <div className="rounded-lg border bg-muted/20 p-2.5 text-center">
      <div className={`text-lg font-semibold ${colorClass}`}>{value}</div>
      <div className="text-[10px] text-muted-foreground">{label}</div>
    </div>
  )
}
