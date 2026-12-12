'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { bookingRequestId } from '@/lib/crm/booking/client'

type Viewing = { id: string; status: string; scheduled_at: string; booking_version: number; timezone: string | null }

export default function CustomerPortal() {
  const [viewing, setViewing] = useState<Viewing | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [newTime, setNewTime] = useState('')
  const [loading, setLoading] = useState(true)
  const pending = useRef(false)
  const [saving, setSaving] = useState(false)
  const keys = useRef(new Map<string, string>())
  const token = useRef('')

  useEffect(() => {
    const controller = new AbortController()
    token.current = window.location.hash.slice(1)
    async function load() {
      try {
        if (!token.current) return
        const response = await fetch('/api/appointments/manage', {
          headers: { Authorization: 'Bearer ' + token.current },
          signal: controller.signal,
        })
        const body = await response.json()
        if (!response.ok) throw new Error(body.error)
        setViewing(body.appointment)
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not open the viewing.')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void load()
    return () => controller.abort()
  }, [])

  async function change(command: 'cancel' | 'request_reschedule' | 'confirm', event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault()
    if (!viewing || pending.current) return
    if (command === 'cancel' && !window.confirm('Cancel this viewing?')) return
    const when = command === 'request_reschedule' && newTime ? new Date(newTime) : null
    if (command === 'request_reschedule' && (!when || !Number.isFinite(when.getTime()))) {
      setError('Enter a valid date and time.')
      return
    }
    const values = {
      command, version: viewing.booking_version, scheduledAt: when?.toISOString(),
      timezone: when ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined,
    }
    pending.current = true
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const response = await fetch('/api/appointments/manage', {
        method: command === 'cancel' ? 'DELETE' : 'PATCH',
        headers: { Authorization: 'Bearer ' + token.current, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...values, requestId: bookingRequestId(keys.current, values) }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error)
      setViewing(body.appointment)
      setMessage(command === 'request_reschedule'
        ? 'Reschedule requested. Your original time is reserved until the team approves the change.'
        : command === 'confirm' ? 'Your attendance is confirmed.' : 'Your viewing was cancelled.')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not update the viewing.')
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  const active = viewing && ['scheduled', 'confirmed'].includes(viewing.status)
  return (
    <main className="mx-auto max-w-xl space-y-4 px-6 py-16">
      <h1 className="text-2xl font-semibold">Manage your viewing</h1>
      {loading && <p role="status">Loading your viewing…</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {!loading && !viewing && <p className="text-muted-foreground">
        Contact your agent or reply in the conversation you used to book. They can help you change or cancel your viewing.
      </p>}
      {viewing && (
        <>
          <p>{new Date(viewing.scheduled_at).toLocaleString(undefined, {
            timeZone: viewing.timezone || 'UTC', dateStyle: 'full', timeStyle: 'short',
          })} ({viewing.timezone || 'UTC'})</p>
          <p className="capitalize">{viewing.status.replace('_', ' ')}</p>
          {active && (
            <form className="space-y-3" onSubmit={(event) => void change('request_reschedule', event)}>
              <Label htmlFor="requested-time">Proposed time in your device’s time zone</Label>
              <Input id="requested-time" value={newTime} onChange={(event) => setNewTime(event.target.value)}
                type="datetime-local" step={900} required />
              <Button type="submit" disabled={saving}>Request reschedule</Button>
            </form>
          )}
          <div className="flex flex-wrap gap-2">
            {viewing.status === 'scheduled' && <Button variant="outline" disabled={saving} onClick={() => void change('confirm')}>Confirm attendance</Button>}
            {(active || viewing.status === 'pending') && <Button variant="outline" disabled={saving} onClick={() => void change('cancel')}>Cancel viewing</Button>}
          </div>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </main>
  )
}
