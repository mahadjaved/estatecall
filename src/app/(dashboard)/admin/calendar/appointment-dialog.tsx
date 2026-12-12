'use client'

import { useState, type FormEvent } from 'react'
import { format } from 'date-fns'
import { CalendarDays, Loader2, Pencil } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SelectMenu } from '@/components/ui/select-menu'
import { Textarea } from '@/components/ui/textarea'
import { createClient } from '@/lib/supabase/client'
import { addToast } from '@/lib/toast-store'
import { APPOINTMENT_STATUSES, type Appointment } from '../appointments/columns'
import { StatusBadge } from './calendar-views'

type Props = {
  businessId: string
  defaultDate: Date
  appointment?: Appointment
  canEdit: boolean
  onClose: () => void
  onSaved: (appointment: Appointment) => void
}

export function AppointmentDialog({ businessId, defaultDate, appointment, canEdit, onClose, onSaved }: Props) {
  const initialWhen = format(defaultDate, "yyyy-MM-dd'T'HH:mm")
  const [editing, setEditing] = useState(!appointment)
  const [name, setName] = useState(appointment?.lead_name ?? '')
  const [email, setEmail] = useState(appointment?.lead_email ?? '')
  const [phone, setPhone] = useState(appointment?.lead_phone ?? '')
  const [when, setWhen] = useState(initialWhen)
  const [status, setStatus] = useState(appointment?.status ?? 'scheduled')
  const [notes, setNotes] = useState(appointment?.notes ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const showForm = canEdit && editing
  const statuses = Array.from(new Set<string>([...APPOINTMENT_STATUSES, status]))

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canEdit || saving) return
    setError(null)
    const leadName = name.trim()
    const time = new Date(when)
    if (!leadName) {
      setError('Enter a client name.')
      return
    }
    if (!when || !Number.isFinite(time.getTime()) || format(time, "yyyy-MM-dd'T'HH:mm") !== when) {
      setError('Enter a valid local date and time.')
      return
    }

    setSaving(true)
    const updates = {
      lead_name: leadName,
      lead_email: email.trim() || null,
      lead_phone: phone.trim() || null,
      scheduled_at: appointment && when === initialWhen ? appointment.scheduled_at : time.toISOString(),
      notes: notes.trim() || null,
      status,
    }

    try {
      const supabase = createClient()
      const request = appointment
        ? supabase.from('appointments').update(updates)
          .eq('id', appointment.id)
          .eq('business_id', businessId)
          .eq('scheduled_at', appointment.scheduled_at)
          .eq('status', appointment.status)
        : supabase.from('appointments').insert({ ...updates, business_id: businessId })
      const { data, error: saveError } = await request.select('id').maybeSingle()
      if (saveError) throw saveError
      if (!data) {
        setError('This viewing changed or is no longer accessible. Close this dialog and reopen the viewing.')
        return
      }

      const title = !appointment ? 'Viewing booked'
        : appointment.scheduled_at !== updates.scheduled_at ? 'Viewing rescheduled'
        : appointment.status !== status ? 'Viewing ' + status
        : 'Viewing updated'
      if (!appointment || updates.scheduled_at !== appointment.scheduled_at || status !== appointment.status) {
        void Promise.resolve(supabase.from('notifications').insert({
          business_id: businessId,
          type: 'appointment',
          title,
          description: leadName + ' · ' + format(time, 'PP p'),
        })).catch(() => undefined)
      }

      addToast({ title, type: 'success', variant: 'compact' })
      onSaved({ ...updates, id: data.id })
    } catch {
      setError(appointment ? 'Could not save this viewing. Try again.' : 'Could not book this viewing. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose() }}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarDays className="size-5 text-primary" />
            {appointment ? showForm ? 'Edit viewing' : appointment.lead_name : 'Book a viewing'}
          </DialogTitle>
          <DialogDescription>
            {appointment && !showForm
              ? format(new Date(appointment.scheduled_at), 'PPPP p')
              : 'Times are shown in your device’s time zone.'}
          </DialogDescription>
        </DialogHeader>

        {showForm ? (
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="calendar-client-name">Client name</Label>
              <Input id="calendar-client-name" value={name} onChange={(event) => setName(event.target.value)} required />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="calendar-client-email">Email</Label>
                <Input id="calendar-client-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="calendar-client-phone">Phone</Label>
                <Input id="calendar-client-phone" type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="calendar-viewing-time">Date and time</Label>
              <Input id="calendar-viewing-time" type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} required />
            </div>
            {appointment && (
              <div className="space-y-1.5">
                <p className="text-sm font-medium">Status</p>
                <SelectMenu
                  aria-label="Viewing status"
                  value={status}
                  onChange={setStatus}
                  options={statuses.map((value) => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1) }))}
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="calendar-viewing-notes">Notes</Label>
              <Textarea id="calendar-viewing-notes" rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} />
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Close</Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="animate-spin" />}
                {appointment ? 'Save changes' : 'Book viewing'}
              </Button>
            </DialogFooter>
          </form>
        ) : appointment ? (
          <>
            <div className="space-y-4 text-sm">
              <StatusBadge status={appointment.status} />
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
                <dt className="text-muted-foreground">Email</dt>
                <dd className="min-w-0 break-words">
                  {appointment.lead_email
                    ? <a className="text-primary hover:underline" href={'mailto:' + appointment.lead_email}>{appointment.lead_email}</a>
                    : '—'}
                </dd>
                <dt className="text-muted-foreground">Phone</dt>
                <dd className="min-w-0 break-words">
                  {appointment.lead_phone
                    ? <a className="text-primary hover:underline" href={'tel:' + appointment.lead_phone}>{appointment.lead_phone}</a>
                    : '—'}
                </dd>
              </dl>
              {appointment.notes && (
                <div>
                  <p className="font-medium">Notes</p>
                  <p className="mt-1 whitespace-pre-wrap break-words text-muted-foreground">{appointment.notes}</p>
                </div>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={onClose}>Close</Button>
              {canEdit && <Button onClick={() => setEditing(true)}><Pencil /> Edit viewing</Button>}
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
