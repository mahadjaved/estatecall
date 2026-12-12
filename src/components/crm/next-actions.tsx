'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { DashboardLink } from '@/components/dashboard-navigation-progress'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { stages } from '@/lib/crm/work-contract'
import type { Opportunity } from './opportunity-editor'
import { DueFields, NextActionEditor, WorkSelect, fieldStyle, formText, getWork, label, readDue, readTask, useWorkSave } from './work-form'

interface Task {
  id: string
  title: string
  kind: string
  state: string
  due_at: string
  timezone: string
  is_primary: boolean
  version: number
  outcome: string | null
  notes: string | null
  finished_at: string | null
  booking_appointment_id?: string | null
}
type Mode = { action: 'add' } | { action: 'defer' | 'start' | 'complete' | 'cancel'; task: Task }

export function NextActions({ clientId, opportunity, canEdit, now, onChanged }: {
  clientId: string; opportunity: Opportunity; canEdit: boolean; now: number; onChanged: () => void
}) {
  const [tasks, setTasks] = useState<Task[]>([])
  const [history, setHistory] = useState(false)
  const [offset, setOffset] = useState(0)
  const [next, setNext] = useState<number | null>(null)
  const [mode, setMode] = useState<Mode | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [revision, setRevision] = useState(0)
  const work = useWorkSave(clientId)

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({ clientId, opportunityId: opportunity.id, offset: String(offset), history: history ? '1' : '0' })
    setLoading(true)
    setLoadError('')
    void getWork<{ tasks: Task[]; next: number | null }>('/api/crm/tasks?' + params, controller.signal)
      .then((payload) => {
        if (controller.signal.aborted) return
        setTasks(payload.tasks)
        setNext(payload.next)
      })
      .catch((error) => { if (!controller.signal.aborted) setLoadError(error.message) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [clientId, opportunity.id, history, offset, revision])

  const reload = () => {
    work.clearFeedback()
    setMode(null)
    setOffset(0)
    setRevision((value) => value + 1)
  }
  const openMode = (mode: Mode) => {
    work.clearFeedback()
    setMode(mode)
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!mode) return
    const form = new FormData(event.currentTarget)
    const path = mode.action === 'add' ? '/api/crm/tasks' : '/api/crm/tasks/' + mode.task.id
    const ok = await work.submit(mode.action === 'complete' ? path + '/complete' : path,
      mode.action === 'add' || mode.action === 'complete' ? 'POST' : 'PATCH', () => {
        if (mode.action === 'add') return { opportunityId: opportunity.id, version: opportunity.version, task: readTask(form) }
        const version = mode.task.version
        if (mode.action === 'start') return { command: 'task_start', version }
        if (mode.action === 'defer') return { command: 'task_defer', version, ...readDue(form, 'defer') }
        const nextAction = mode.task.is_primary ? readTask(form) : undefined
        const notes = formText(form, 'notes') || undefined
        if (mode.action === 'cancel') return { command: 'task_cancel', version, notes, nextAction }
        const stage = formText(form, 'stage') || undefined
        return { version, nextAction, notes, stage, outcome: formText(form, 'outcome') || 'done' }
      })
    if (ok) { reload(); onChanged() }
  }
  const writable = canEdit && opportunity.state === 'active'
  return <section className="space-y-3 rounded-md border p-3">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">Next actions</h3>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={work.saving}
          onClick={() => { setHistory(!history); setOffset(0); setMode(null) }}>{history ? 'Open actions' : 'History'}</Button>
        {writable && !history && !mode && <Button size="sm" variant="outline" onClick={() => openMode({ action: 'add' })}>Add supporting action</Button>}
      </div>
    </header>
    {loading && <p role="status" className="text-sm text-muted-foreground">Loading actions…</p>}
    {loadError && <div role="alert" className="space-y-2 text-sm">
      <p>{loadError}</p><Button variant="outline" size="sm" onClick={reload}>Retry</Button>
    </div>}
    {!loading && !loadError && tasks.length === 0 && <p className="text-sm text-muted-foreground">{history ? 'No closed actions yet.' : 'No open actions.'}</p>}
    {!loading && !loadError && tasks.map((task) => {
      const pastDue = !history && opportunity.state === 'active' && Date.parse(task.due_at) <= now
      const status = pastDue ? 'Overdue' : label(task.state)
      return <div className="rounded-md border p-3 text-sm" key={task.id}>
        <div className="font-medium">{task.title}{task.is_primary && <span className="ml-2 text-xs text-muted-foreground">Primary</span>}</div>
        <p className="text-muted-foreground">
          {label(task.kind)} · {status} · {new Date(task.finished_at || task.due_at).toLocaleString(undefined, { timeZone: task.timezone, timeZoneName: 'short' })}
        </p>
        {task.outcome && <p>{label(task.outcome)}</p>}
        {task.booking_appointment_id && (
          <DashboardLink className="text-primary hover:underline" href={'/admin/appointments?id=' + encodeURIComponent(task.booking_appointment_id)}>
            Open appointment
          </DashboardLink>
        )}
        {task.notes && <p className="whitespace-pre-wrap break-words">{task.notes}</p>}
        {writable && !history && !mode && <div className="mt-2 flex flex-wrap gap-2">
          {task.state !== 'in_progress' && <Button size="sm" variant="outline" onClick={() => openMode({ action: 'start', task })}>Start</Button>}
          <Button size="sm" variant="outline" onClick={() => openMode({ action: 'complete', task })}>{task.kind === 'call' ? 'Log call' : 'Complete'}</Button>
          <Button size="sm" variant="outline" onClick={() => openMode({ action: 'defer', task })}>Defer</Button>
          <Button size="sm" variant="outline" onClick={() => openMode({ action: 'cancel', task })}>Cancel action</Button>
        </div>}
      </div>
    })}
    {mode && <form className="space-y-3 border-t pt-3" onSubmit={(event) => void submit(event)}>
      <h4 className="font-medium">{mode.action === 'add' ? 'Add supporting action' : label(mode.action) + ' · ' + mode.task.title}</h4>
      {mode.action === 'add' && <NextActionEditor title="Supporting action" />}
      {mode.action === 'defer' && <DueFields prefix="defer" title="Return to this action at" />}
      {(mode.action === 'complete' || mode.action === 'cancel') && <>
        {mode.action === 'complete' && mode.task.kind === 'call' &&
          <WorkSelect field="outcome" title="Call outcome" values={['contacted', 'left_voicemail', 'no_answer']} />}
        {mode.action === 'complete' &&
          <WorkSelect field="stage" title="Move opportunity to stage" values={stages[opportunity.intent]} required={false} />}
        <label className={fieldStyle}>{mode.action === 'cancel' ? 'Cancellation note' : 'Outcome note'}
          <Textarea name="notes" maxLength={mode.action === 'cancel' ? 1000 : 2000} />
        </label>
        {mode.task.is_primary && <NextActionEditor title="Replacement primary action" />}
      </>}
      {work.error && <p role="alert" className="text-sm text-destructive">{work.error}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={work.saving || work.stale}>{work.saving ? 'Saving…' : 'Save action'}</Button>
        <Button type="button" variant="outline" disabled={work.saving} onClick={reload}>{work.stale ? 'Close and reload' : 'Back'}</Button>
      </div>
    </form>}
    {!mode && !loading && (offset > 0 || next !== null) && <div className="flex gap-2">
      {offset > 0 && <Button size="sm" variant="outline" onClick={() => setOffset(Math.max(0, offset - 25))}>Previous</Button>}
      {next !== null && <Button size="sm" variant="outline" onClick={() => setOffset(next)}>Next</Button>}
    </div>}
  </section>
}
