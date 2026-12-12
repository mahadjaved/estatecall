'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { DashboardLink } from '@/components/dashboard-navigation-progress'
import { Textarea } from '@/components/ui/textarea'
import { DueFields, NextActionEditor, WorkSelect, fieldStyle, formText, getWork, readDue, readTask } from '@/components/crm/work-form'
import { localDay, queueFilters, workHref, type FlowSession, type QueueFilter, type WorkItem } from '@/lib/crm/flow-mode/queue'
import { WorkItemCard, WorkQueue } from './work-queue'

type Snapshot = { session: FlowSession | null; items: WorkItem[]; partial: boolean }
type Mode = 'complete' | 'defer' | null

export function FlowWorkspace() {
  const params = useSearchParams()
  const urlSession = params.get('session')
  const autoStart = params.get('start') === '1'
  const urlFilter = params.get('filter') as QueueFilter
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [mode, setMode] = useState<Mode>(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const attempt = useRef<{ fingerprint: string; id: string } | null>(null)
  const pending = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const session = snapshot?.session
  const item = snapshot?.items.find((row) => row.item_key === session?.current_key)
  const currentId = session?.id
  const enabled = Boolean(session?.state === 'active' && !busy && !snapshot?.partial)

  const start = useCallback(async (item: WorkItem | null, filter: QueueFilter, signal?: AbortSignal) => {
    const response = await fetch('/api/crm/flow-sessions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
      body: JSON.stringify({ ...localDay(), filter, first: item?.item_key }),
    })
    const body = await response.json()
    if (!response.ok) throw new Error(body.error || 'Could not start Flow Mode.')
    return body as Snapshot
  }, [])

  const syncUrl = (id?: string) => {
    if (id) window.history.replaceState(null, '', '/admin/flow-mode?session=' + id)
    else window.history.replaceState(null, '', '/admin/flow-mode')
  }

  useEffect(() => {
    if (urlSession && urlSession===currentId) return
    const controller = new AbortController()
    setBusy(true)
    setError('')
    const path = '/api/crm/flow-sessions' + (urlSession ? '/' + encodeURIComponent(urlSession) : '')
    void getWork<Snapshot>(path, controller.signal)
      .then((result) => !result.session && autoStart
        ? start(null, queueFilters.includes(urlFilter) ? urlFilter : 'all', controller.signal)
        : result)
      .then((result) => {
        if (controller.signal.aborted) return
        setSnapshot(result)
        if (result.session && !urlSession) syncUrl(result.session.id)
      })
      .catch((reason) => { if (!controller.signal.aborted) setError(reason.message) })
      .finally(() => { if (!controller.signal.aborted) setBusy(false) })
    return () => controller.abort()
  }, [urlSession, autoStart, urlFilter, start, currentId])

  const load = useCallback(async () => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const id = currentId || urlSession
      setSnapshot(await getWork<Snapshot>('/api/crm/flow-sessions' + (id ? '/' + encodeURIComponent(id) : '')))
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load Flow Mode.') }
    finally { pending.current = false; setBusy(false) }
  }, [currentId, urlSession])

  const change = useCallback(async (action: string, values?: Record<string, unknown>) => {
    if (!session || pending.current) return
    const sent = { action, values, sessionVersion: session.version }
    const fingerprint = JSON.stringify(sent)
    if (attempt.current?.fingerprint !== fingerprint) attempt.current = { fingerprint, id: crypto.randomUUID() }
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/crm/flow-sessions/' + session.id, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...sent, requestId: attempt.current.id }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Could not confirm the session update.')
      setSnapshot(body)
      setMode(null)
      attempt.current = null
      window.requestAnimationFrame(() => heading.current?.focus())
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not confirm the session update. Retry with the same details.') }
    finally { pending.current = false; setBusy(false) }
  }, [session])

  useEffect(() => {
    if (!enabled || mode) return
    const keydown = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey ||
        target?.closest('input, textarea, select, button, a, [contenteditable], [role="dialog"]')) return
      if (event.key==='ArrowLeft' || event.key==='ArrowRight') {
        event.preventDefault()
        void change(event.key==='ArrowLeft'?'previous':'next')
      }
    }
    window.addEventListener('keydown',keydown)
    return () => window.removeEventListener('keydown',keydown)
  }, [change, enabled, mode])

  const begin = async (item: WorkItem | null, filter: QueueFilter) => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const result = await start(item, filter)
      setSnapshot(result)
      setMode(null)
      syncUrl(result.session?.id)
      window.requestAnimationFrame(() => heading.current?.focus())
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not start Flow Mode.') }
    finally { pending.current = false; setBusy(false) }
  }
  const submitAction = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!item || !mode) return
    const form = new FormData(event.currentTarget)
    try {
      if (mode==='defer') void change('defer', { version:item.task_version, ...readDue(form,'defer') })
      else void change('complete', { version:item.task_version, outcome:formText(form,'outcome')||'done',
        notes:formText(form,'notes')||undefined, ...(item.is_primary ? { nextAction:readTask(form) } : {}) })
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Check the action details.') }
  }

  const closed = session?.state==='ended' || session?.state==='completed'
  const remove = new Set([...(session?.completed_keys??[]),...(session?.skipped_keys??[]),...(session?.deferred_keys??[])])
  const position = session?.current_key ? session.queue_keys.indexOf(session.current_key) : -1
  const hasPrevious = position>0 && session?.queue_keys.slice(0,position).some((key)=>!remove.has(key))
  const hasNext = position>=0 && session?.queue_keys.slice(position+1).some((key)=>!remove.has(key))

  return <div className="space-y-5 pb-12">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-semibold tracking-tight">Flow Mode</h1>
        <p className="text-sm text-muted-foreground">Work through today’s priorities and pick up where you left off.</p></div>
      <Button asChild variant="outline" size="sm"><DashboardLink href="/admin#today-work">Back to Today</DashboardLink></Button>
    </header>
    {error && <div className="flex flex-wrap gap-3 rounded-md border p-3 text-sm" role="alert">
      <span>{error}</span><Button variant="outline" size="sm" onClick={() => void load()} disabled={busy}>Reload</Button>
      {!session && urlSession && <Button variant="ghost" size="sm" onClick={()=>{syncUrl();setError('')}}>Open current session</Button>}
    </div>}
    {snapshot?.partial && <div className="rounded-md border p-3 text-sm" role="alert">
      Live work could not be checked. Your session position is saved. <Button variant="outline" size="sm" onClick={()=>void load()}>Retry</Button>
    </div>}
    {busy && !snapshot && <p role="status" className="text-sm text-muted-foreground">Loading Flow Mode…</p>}
    {(!session && !busy || closed) && <>
      {closed && <div className="rounded-xl border p-4">
        <h2 className="font-medium">{session.state==='completed'?'Session finished':'Session ended'}</h2>
        <p className="text-sm text-muted-foreground">
          {session.completed_keys.length} completed · {session.deferred_keys.length} deferred · {session.skipped_keys.length} skipped
        </p>
      </div>}
      <WorkQueue showResume={false} onStart={(item,filter)=>void begin(item,filter)} />
    </>}
    {session && !closed && <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="space-y-3 rounded-xl border bg-card p-3" aria-label="Session progress">
        <div>
          <h2 className="font-medium">Session progress</h2>
          <p className="text-sm text-muted-foreground">{remove.size} of {session.queue_keys.length} handled · {session.deferred_keys.length} deferred</p>
          <progress value={remove.size} max={session.queue_keys.length} className="w-full accent-primary" aria-label="Items handled" />
        </div>
        <ol className="max-h-60 space-y-1 overflow-y-auto lg:max-h-[55vh]">
          {session.queue_keys.map((key,index) => {
            const row = snapshot?.items.find((work)=>work.item_key===key)
            return <li key={key}>
              <Button variant={session.current_key===key?'secondary':'ghost'} size="sm" className="w-full justify-start truncate"
                aria-current={session.current_key===key?'step':undefined} disabled={!enabled||remove.has(key)}
                onClick={()=>void change('select',{key})}>
                <span className="truncate">{index+1}. {row?.title ?? (remove.has(key)?'Handled item':'Unavailable item')}</span>
              </Button>
            </li>
          })}
        </ol>
      </aside>
      <section className="min-w-0 space-y-3">
        <h2 ref={heading} tabIndex={-1} className="font-semibold outline-none">{session.state==='paused'?'Session paused':'Current work'}</h2>
        {session.state==='paused' && <p className="text-sm text-muted-foreground">Resume to continue with the saved item.</p>}
        {session.state==='active' && item && <WorkItemCard item={item} link={workHref(item,session.id)} />}
        {session.state==='active' && !item && !snapshot?.partial && <p className="rounded-xl border p-4 text-sm text-muted-foreground">
          This item left the queue. It may have been handled, rescheduled, or reassigned. Continue to the next item.
        </p>}
        {enabled && item && !mode && item.kind!=='task' && <p className="text-sm text-muted-foreground">
          Open the record to act, then return here. The queue rechecks the item when you return.
        </p>}
        {session.state==='active' && mode && item && <form key={item.item_key+mode} className="space-y-3 rounded-xl border p-4" onSubmit={submitAction}>
          {mode==='defer' ? <DueFields prefix="defer" title="Return to this action at" /> : <>
            {item.task_kind==='call' && <WorkSelect field="outcome" title="Call outcome" values={['contacted','left_voicemail','no_answer']} />}
            <label className={fieldStyle}>Outcome note <Textarea name="notes" maxLength={2000} /></label>
            {item.is_primary && <NextActionEditor title="Replacement primary action" />}
          </>}
          <div className="flex gap-2">
            <Button type="submit" disabled={!enabled}>{mode==='complete'?'Save and advance':'Defer and advance'}</Button>
            <Button variant="outline" type="button" disabled={busy} onClick={()=>setMode(null)}>Cancel</Button>
          </div>
        </form>}
        {!mode && <div className="flex flex-wrap gap-2">
          {session.state==='active' && <>
            {item?.kind==='task' && item.can_edit && <>
              <Button size="sm" disabled={!enabled} onClick={()=>{setError('');setMode('complete')}}>Complete and next</Button>
              <Button size="sm" variant="outline" disabled={!enabled} onClick={()=>{setError('');setMode('defer')}}>Defer</Button>
            </>}
            {!item ? <Button size="sm" disabled={!enabled} onClick={()=>void change('skip')}>Continue</Button>
              : <Button size="sm" variant="outline" disabled={!enabled} onClick={()=>void change('skip')}>Skip for this session</Button>}
            <Button size="sm" variant="ghost" disabled={!enabled||!hasPrevious} onClick={()=>void change('previous')}>Previous</Button>
            <Button size="sm" variant="ghost" disabled={!enabled||!hasNext} onClick={()=>void change('next')}>Next</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={()=>void change('pause')}>Pause</Button>
          </>}
          {session.state==='paused' && <Button size="sm" disabled={busy} onClick={()=>void change('resume')}>Resume</Button>}
          <Button size="sm" variant="ghost" disabled={busy} onClick={()=>void change('end')}>End session</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={()=>void load()}>Refresh</Button>
        </div>}
      </section>
    </div>}
  </div>
}
