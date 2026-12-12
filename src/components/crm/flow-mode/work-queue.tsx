'use client'

import { useEffect, useState } from 'react'
import { Pin, PinOff } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DashboardLink } from '@/components/dashboard-navigation-progress'
import { getWork, selectStyle } from '@/components/crm/work-form'
import { localDay, queueFilters, workHref, type FlowSession, type QueueFilter, type WorkItem } from '@/lib/crm/flow-mode/queue'

export const filters: Record<QueueFilter, string> = {
  all: 'All work', task: 'Follow-ups and reviews', conversation: 'WhatsApp', viewing: 'Viewings', inquiry: 'New inquiries',
}

export function WorkItemCard({ item, link, onPin, pinning }: {
  item: WorkItem; link?: string | null; onPin?: () => void; pinning?: boolean
}) {
  return <article className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
    <div className="min-w-0 space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="break-words font-medium">{item.title}</h3>
        {item.pinned && <Badge variant="secondary">Pinned</Badge>}
        {item.priority===1 && <Badge variant="outline">Needs attention</Badge>}
      </div>
      <p className="text-sm text-muted-foreground">{[item.context,item.reason].filter(Boolean).join(' · ')}</p>
      <time className="block text-xs text-muted-foreground" dateTime={item.work_at}>
        {new Date(item.work_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
      </time>
    </div>
    <div className="flex items-center gap-2">
      {link && <Button variant="outline" asChild size="sm"><DashboardLink href={link}>Open record</DashboardLink></Button>}
      {onPin && <Button variant="ghost" size="icon" disabled={pinning} onClick={onPin}
        aria-label={(item.pinned ? 'Unpin ' : 'Pin ') + item.title} title={item.pinned ? 'Unpin' : 'Pin'}>
        {item.pinned ? <PinOff /> : <Pin />}
      </Button>}
    </div>
  </article>
}

export function WorkQueue({ onStart, showResume = true }: {
  onStart?: (item: WorkItem | null, filter: QueueFilter) => void
  showResume?: boolean
}) {
  const [filter, setFilter] = useState<QueueFilter>('all')
  const [offset, setOffset] = useState(0)
  const [revision, setRevision] = useState(0)
  const [payload, setPayload] = useState<{ items: WorkItem[]; next: number | null } | null>(null)
  const [currentSession, setCurrentSession] = useState<FlowSession | null>(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [pinError, setPinError] = useState('')
  const [pinning, setPinning] = useState(false)
  const [preferencesLoaded, setPreferencesLoaded] = useState(!showResume)

  useEffect(() => {
    if (!showResume) return
    const saved = sessionStorage.getItem('crm-today-filter') as QueueFilter
    if (queueFilters.includes(saved)) setFilter(saved)
    setPreferencesLoaded(true)
  }, [showResume])

  useEffect(() => {
    if (!preferencesLoaded) return
    const controller = new AbortController()
    setBusy(true)
    setError('')
    const query = new URLSearchParams({ ...localDay(), filter, offset: String(offset) })
    void getWork<{ items: WorkItem[]; next: number | null }>('/api/crm/work-queue?' + query, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setPayload(data) })
      .catch((reason) => { if (!controller.signal.aborted) setError(reason.message) })
      .finally(() => { if (!controller.signal.aborted) setBusy(false) })
    return () => controller.abort()
  }, [filter, offset, preferencesLoaded, revision])

  useEffect(() => {
    if (!showResume) return
    const controller = new AbortController()
    void getWork<{ session: FlowSession | null }>('/api/crm/flow-sessions', controller.signal)
      .then((result) => { if (!controller.signal.aborted) setCurrentSession(result.session) })
      .catch(() => {})
    return () => controller.abort()
  }, [showResume, revision])

  useEffect(() => {
    if (showResume && window.location.hash === '#today-work') document.getElementById('today-work')?.focus()
  }, [showResume])

  const togglePin = async (item: WorkItem) => {
    setPinning(true)
    setPinError('')
    try {
      const response = await fetch('/api/crm/work-queue', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...localDay(), key: item.item_key, pinned: !item.pinned }),
      })
      if (!response.ok) {
        const body = await response.json()
        throw new Error(body.error)
      }
      setOffset(0)
      setRevision((value) => value + 1)
    } catch (reason) {
      setPinError(reason instanceof Error ? reason.message : 'Could not save the pin.')
    } finally { setPinning(false) }
  }

  const activeHref = currentSession ? '/admin/flow-mode?session=' + currentSession.id : '/admin/flow-mode?start=1&filter=' + filter
  return <section id="today-work" tabIndex={-1} className="scroll-mt-24 space-y-3">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div><h2 className="text-lg font-semibold">Today’s work</h2>
        <p className="text-sm text-muted-foreground">Follow-ups, inquiries, conversations, and viewings in priority order.</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm"><span className="sr-only">Filter work</span>
          <select className={selectStyle} value={filter} onChange={(event) => {
            const selected = event.target.value as QueueFilter
            setOffset(0)
            setFilter(selected)
            if (showResume) sessionStorage.setItem('crm-today-filter', selected)
          }}>
            {Object.entries(filters).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select>
        </label>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => { setOffset(0); setRevision((n) => n+1) }}>Refresh</Button>
        {onStart ? <Button size="sm" disabled={busy || !payload?.items.length || Boolean(error)} onClick={() => onStart(null, filter)}>Start Flow Mode</Button>
          : currentSession || (!busy && !error && payload?.items.length) ? <Button asChild size="sm"><DashboardLink href={activeHref}>
            {currentSession ? 'Resume Flow Mode' : 'Start Flow Mode'}
          </DashboardLink></Button> : null}
      </div>
    </header>
    {pinError && <p className="text-sm text-destructive" role="alert">{pinError}</p>}
    {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
    {busy && <p className="text-sm text-muted-foreground" role="status">Loading work…</p>}
    {!busy && !error && !payload?.items.length && <p className="rounded-xl border p-4 text-sm text-muted-foreground">No matching work for today.</p>}
    {!busy && !error && payload?.items.map((item) => <div key={item.item_key} className="space-y-1">
      <WorkItemCard item={item} link={workHref(item)} pinning={pinning} onPin={() => void togglePin(item)} />
      {onStart && <Button variant="ghost" size="sm" onClick={() => onStart(item, filter)}>Start here</Button>}
    </div>)}
    {!busy && !error && (offset > 0 || payload?.next != null) && <nav aria-label="Queue pages" className="flex gap-2">
      {offset > 0 && <Button variant="outline" size="sm" onClick={() => setOffset(Math.max(0,offset-20))}>Previous page</Button>}
      {payload?.next != null && <Button variant="outline" size="sm" onClick={() => setOffset(payload.next ?? offset)}>Next page</Button>}
    </nav>}
  </section>
}
