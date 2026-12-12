'use client'

import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { dueInstant, quickDueDate } from '@/lib/crm/work-dates'
import { taskKinds } from '@/lib/crm/work-contract'

export const names: Record<string, string> = {
  arrange_viewing: 'Arrange viewing', under_contract: 'Under contract', in_progress: 'In progress',
  preapproval: 'Preapproval', opted_in: 'Opted in', opted_out: 'Opted out', whatsapp: 'WhatsApp',
  completed: 'Completed', contacted: 'Reached client', left_voicemail: 'Left voicemail', no_answer: 'No answer',
}
export const label = (value: string) => names[value] || value.replaceAll('_', ' ').replace(/^./, (letter) => letter.toUpperCase())
export const fieldStyle = 'flex flex-col gap-1.5 text-sm font-medium'
export const selectStyle = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-2'

export function formText(form: FormData, field: string) {
  return String(form.get(field) ?? '').trim()
}

export function WorkSelect({ field, title, values, initial, required = true }: {
  field: string; title: string; values: readonly string[]; initial?: string; required?: boolean
}) {
  return <label className={fieldStyle}>{title}
    <select className={selectStyle} name={field} defaultValue={initial} required={required}>
      {!required && <option value="">Unspecified</option>}
      {values.map((value) => <option key={value} value={value}>{label(value)}</option>)}
    </select>
  </label>
}

export function DueFields({ prefix, optional = false, title = 'Due date and time' }: {
  prefix: string; optional?: boolean; title?: string
}) {
  const [timezone, setTimezone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')
  const [wallTime, setWallTime] = useState('')
  const [hint, setHint] = useState('')
  const choose = (days: 0 | 1 | 3) => {
    try { setWallTime(quickDueDate(timezone, days)); setHint('') }
    catch { setHint('Enter a valid timezone, such as Asia/Karachi.') }
  }
  return <div className="space-y-2">
    <div className="grid gap-2 sm:grid-cols-2">
      <label className={fieldStyle}>{title}
        <Input type="datetime-local" name={prefix + 'Time'} required={!optional} value={wallTime}
          onChange={(event) => setWallTime(event.target.value)} />
      </label>
      <label className={fieldStyle}>Timezone
        <Input name={prefix + 'Zone'} required={!optional || Boolean(wallTime)} value={timezone}
          maxLength={120} onChange={(event) => setTimezone(event.target.value)} />
      </label>
    </div>
    <div className="flex flex-wrap gap-1">
      {([[0, 'In an hour'], [1, 'Tomorrow at 9'], [3, 'In three days']] as const).map(([days, text]) =>
        <Button variant="outline" type="button" size="sm" key={days} onClick={() => choose(days)}>{text}</Button>)}
    </div>
    {hint && <p role="alert" className="text-xs text-destructive">{hint}</p>}
  </div>
}

export function readDue(form: FormData, prefix: string) {
  const timezone = formText(form, prefix + 'Zone')
  return { dueAt: dueInstant(formText(form, prefix + 'Time'), timezone), timezone }
}

export function NextActionEditor({ title = 'Next action', prefix = 'next' }: { title?: string; prefix?: string }) {
  return <fieldset className="space-y-3 rounded-md border p-3">
    <legend className="px-1 text-sm font-medium">{title}</legend>
    <div className="grid gap-2 sm:grid-cols-[2fr_1fr]">
      <label className={fieldStyle}>Action title
        <Input name={prefix + 'Title'} placeholder="Confirm preferred viewing times" maxLength={160} required />
      </label>
      <WorkSelect field={prefix + 'Kind'} title="Action type" values={taskKinds} initial="call" />
    </div>
    <DueFields prefix={prefix} />
  </fieldset>
}

export function readTask(form: FormData, prefix = 'next') {
  return { title: formText(form, prefix + 'Title'), kind: formText(form, prefix + 'Kind'), ...readDue(form, prefix) }
}

export async function getWork<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, { cache: 'no-store', signal })
  const body = await response.json().catch(() => null)
  if (!response.ok) throw new Error(body?.error || 'Could not load client work.')
  return body as T
}

export function useWorkSave(clientId: string) {
  const request = useRef<{ fingerprint: string; id: string } | null>(null)
  const pending = useRef(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)

  async function submit(path: string, method: 'POST' | 'PATCH', fields: () => Record<string, unknown>) {
    if (pending.current) return false
    pending.current = true
    setSaving(true)
    setError('')
    setStale(false)
    try {
      const payload = fields()
      const fingerprint = JSON.stringify([clientId, path, method, payload])
      if (request.current?.fingerprint !== fingerprint) request.current = { fingerprint, id: crypto.randomUUID() }
      const response = await fetch(path, {
        method, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, clientId, requestId: request.current.id }),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok || !body) {
        setStale(response.status === 409)
        throw new Error(body?.error || 'Could not confirm the save. Retry with the same details.')
      }
      request.current = null
      return true
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not confirm the save.')
      return false
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  function clearFeedback() {
    setError('')
    setStale(false)
  }

  return { saving, error, stale, submit, clearFeedback }
}
