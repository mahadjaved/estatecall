'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { channels, purposes } from '@/lib/crm/work-contract'
import type { ConsentRecord } from '@/lib/crm/consent'
import { fieldStyle, formText, getWork, label, useWorkSave, WorkSelect } from './work-form'

export function ClientConsent({ clientId }: { clientId: string }) {
  const [data, setData] = useState<{ consent: ConsentRecord[]; canEdit: boolean } | null>(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const work = useWorkSave(clientId)
  const path = '/api/crm/clients/' + clientId + '/consent'

  useEffect(() => {
    const controller = new AbortController()
    setError('')
    void getWork<{ consent: ConsentRecord[]; canEdit: boolean }>(path, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setData(data) })
      .catch((reason) => { if (!controller.signal.aborted) setError(reason.message) })
    return () => controller.abort()
  }, [path, revision])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const element = event.currentTarget
    const form = new FormData(element)
    if (await work.submit(path, 'POST', () => ({
      channel: formText(form, 'channel'), purpose: formText(form, 'purpose'), status: formText(form, 'status'),
      evidence: formText(form, 'evidence'),
    }))) {
      element.reset()
      setRevision((value) => value + 1)
    }
  }
  if (error) return <div className="space-y-2"><p role="alert">{error}</p>
    <Button variant="outline" onClick={() => setRevision((value) => value + 1)}>Retry</Button></div>
  if (!data) return <p role="status" className="text-sm text-muted-foreground">Loading communication preferences…</p>
  return <div className="space-y-4">
    <p className="text-sm text-muted-foreground">Record the client’s preference and how it was confirmed. Unrecorded preferences are unknown.</p>
    <div className="space-y-2">
      {channels.map((channel) => <section key={channel} className="rounded-md border p-3 text-sm">
        <p className="font-medium">{label(channel)}</p>
        {purposes.map((purpose) => {
          const record = data.consent.find((item) => item.channel === channel && item.purpose === purpose)
          return <div key={purpose} className="mt-1 text-muted-foreground">
            {label(purpose)} · {record ? label(record.status) : 'Unknown'}
            {record && <p className="break-words">{record.evidence} · {new Date(record.recorded_at).toLocaleString()}</p>}
          </div>
        })}
      </section>)}
    </div>
    {data.canEdit && <form className="space-y-3" onSubmit={(event) => void submit(event)}>
      <h3 className="font-semibold">Record consent</h3>
      <div className="grid gap-2 sm:grid-cols-3">
        <WorkSelect field="channel" title="Channel" values={channels} />
        <WorkSelect field="purpose" title="Purpose" values={purposes} />
        <WorkSelect field="status" title="Decision" values={['opted_out', 'opted_in']} />
      </div>
      <label className={fieldStyle}>Source and evidence
        <Textarea name="evidence" required maxLength={1000} placeholder="Client asked to stop marketing messages during today’s call" />
      </label>
      {work.error && <p role="alert" className="text-sm text-destructive">{work.error}</p>}
      <Button disabled={work.saving} type="submit">{work.saving ? 'Saving…' : 'Record consent'}</Button>
    </form>}
  </div>
}
