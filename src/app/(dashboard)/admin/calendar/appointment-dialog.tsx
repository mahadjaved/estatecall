'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { format } from 'date-fns'
import { CalendarDays, Loader2, Pencil } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SelectMenu } from '@/components/ui/select-menu'
import { Textarea } from '@/components/ui/textarea'
import { createClient } from '@/lib/supabase/client'
import { bookingFeedback, saveViewing } from '@/lib/crm/booking/client'
import { statusCommand, type BookingCommand } from '@/lib/crm/booking/contract'
import { addToast } from '@/lib/toast-store'
import { APPOINTMENT_STATUSES, type Appointment } from '../appointments/columns'
import { StatusBadge } from './calendar-views'

type Props = {
  businessId: string
  defaultDate?: Date
  origin?: 'schedule' | 'viewings' | 'whatsapp'
  contact?: { id: string; clientId?: string | null; name: string; email?: string | null; phone?: string | null }
  restoreFocus?: () => void
  appointment?: Appointment
  canEdit: boolean
  onClose: () => void
  onSaved: (appointment: Appointment) => void
}

export function AppointmentDialog({ businessId, defaultDate, appointment, canEdit, onClose, onSaved, origin = 'schedule', contact, restoreFocus }: Props) {
  const [initialWhen] = useState(() => format(defaultDate ?? new Date(Math.ceil((Date.now()+60_000)/900_000)*900_000), "yyyy-MM-dd'T'HH:mm"))
  const requestKeys = useRef(new Map<string, string>())
  const inFlight = useRef(false)
  const [clientId, setClientId] = useState('')
  const [opportunityId, setOpportunityId] = useState('')
  const [opportunityOptions, setOpportunityOptions] = useState<{
    clientId: string
    records: { id: string; title: string; intent: 'buyer' | 'seller' }[]
  } | null>(null)
  const [listingId, setListingId] = useState('')
  const [kind, setKind] = useState<NonNullable<BookingCommand['kind']>>('showing')
  const [duration, setDuration] = useState<NonNullable<BookingCommand['durationMinutes']>>(45)
  const [clients, setClients] = useState<{ id: string; name: string; email: string | null; phone: string | null }[]>([])
  const [listings, setListings] = useState<{ id: string; title: string }[]>([])
  const [outcome, setOutcome] = useState('')
  const [editing, setEditing] = useState(!appointment)
  const [name, setName] = useState(appointment?.lead_name ?? contact?.name ?? '')
  const [email, setEmail] = useState(appointment?.lead_email ?? contact?.email ?? '')
  const [phone, setPhone] = useState(appointment?.lead_phone ?? contact?.phone ?? '')
  const [when, setWhen] = useState(initialWhen)
  const [status, setStatus] = useState(appointment?.status ?? 'scheduled')
  const [notes, setNotes] = useState(appointment?.notes ?? '')
  const [saving, setSaving] = useState(false)
  const [customerLink, setCustomerLink] = useState('')
  const [error, setError] = useState<string | null>(null)
  const showForm = canEdit && editing
  const statuses = appointment ? APPOINTMENT_STATUSES.filter((value) => statusCommand(appointment.status, value)) : []
  const hasContact = Boolean(contact)
  useEffect(() => {
    if (appointment || !canEdit) return
    const controller = new AbortController()
    const db = createClient()
    if (!hasContact) {
      void db.from('leads').select('id, name, email, phone').eq('business_id', businessId)
        .order('name').limit(100).abortSignal(controller.signal).then(({ data }: { data: typeof clients | null }) => { if (data) setClients(data) })
    }
    void db.from('listings').select('id, title').eq('business_id', businessId).eq('is_active', true)
      .order('title').limit(100).abortSignal(controller.signal).then(({ data }: { data: typeof listings | null }) => { if (data) setListings(data) })
    return () => controller.abort()
  }, [appointment, businessId, canEdit, hasContact])


  const selectedClientId = contact?.clientId || clientId
  const availableOpportunities = opportunityOptions?.clientId === selectedClientId ? opportunityOptions.records : []
  const matchingOpportunities = availableOpportunities.filter((option) => kind === 'showing' || kind.startsWith(option.intent))

  useEffect(() => {
    if (!selectedClientId || appointment || !canEdit) return
    const controller = new AbortController()
    const client = selectedClientId
    async function loadOpportunities() {
      const records: NonNullable<typeof opportunityOptions>['records'] = []
      let offset: number | null = 0
      try {
        while (offset !== null) {
          const query = new URLSearchParams({ clientId: client, forBooking: '1', offset: String(offset) })
          const response = await fetch('/api/crm/opportunities?' + query, { signal: controller.signal })
          if (!response.ok) return
          const page: { opportunities: typeof records; next: number | null } = await response.json()
          records.push(...page.opportunities)
          offset = page.next
        }
        if (!controller.signal.aborted) setOpportunityOptions({ clientId: client, records })
      } catch {
        // Booking can still proceed when opportunity access is unavailable.
      }
    }
    void loadOpportunities()
    return () => controller.abort()
  }, [appointment, canEdit, selectedClientId])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canEdit || inFlight.current) return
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

    const moved = appointment && when !== initialWhen
    const command = appointment
      ? moved && status === appointment.status ? 'reschedule' : statusCommand(appointment.status, status)
      : 'create'
    if (!command || (moved && !['reschedule', 'approve'].includes(command))) {
      setError('Save the new time before changing the viewing status.')
      return
    }
    inFlight.current = true
    setSaving(true)
    try {
      let confirmation = ''
      const saved = await saveViewing<Appointment>(requestKeys.current, {
        command, origin, id: appointment?.id, version: appointment?.booking_version,
        name: leadName, email: email.trim() || null, phone: phone.trim() || null,
        scheduledAt: !appointment || moved ? time.toISOString() : undefined,
        timezone: !appointment || moved ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined,
        notes: notes.trim() || null, clientId: clientId || undefined, contactId: contact?.id,
        listingId: listingId || undefined, opportunityId: opportunityId || undefined, outcome: outcome.trim() || undefined,
        kind: appointment ? undefined : kind, durationMinutes: appointment ? undefined : duration,
      }, (state) => {
        if (!appointment || ['reschedule', 'approve'].includes(command)) {
          confirmation = bookingFeedback(state, origin === 'whatsapp' ? 'WhatsApp' : 'Customer')
        }
      })
      addToast({ title: !appointment ? 'Viewing booked' : moved ? 'Viewing rescheduled' : 'Viewing updated', type: 'success', variant: 'compact' })
      if (confirmation) addToast({ title: confirmation, type: 'info', variant: 'compact' })
      onSaved(saved)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save the viewing. Try again.')
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  async function changeCustomerAccess(revoke: boolean) {
    if (!appointment) return
    setError(null)
    try {
      const response = await fetch('/api/crm/appointments/' + appointment.id + '/access', { method: revoke ? 'DELETE' : 'POST' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error)
      if (!revoke) {
        const link = new URL(body.path, window.location.origin).href
        setCustomerLink(link)
      } else setCustomerLink('')
      addToast({ title: revoke ? 'Customer links revoked' : 'Customer link created', type: 'success', variant: 'compact' })
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not change customer access.')
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose() }}>
      <DialogContent onCloseAutoFocus={restoreFocus ? (event) => {
        event.preventDefault()
        restoreFocus()
      } : undefined} className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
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
            {!appointment && !contact && clients.length > 0 && (
              <div className="space-y-1.5">
                <Label htmlFor="calendar-client-id">Existing client</Label>
                <select id="calendar-client-id" className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                  value={clientId} onChange={(event) => {
                    const client = clients.find((item) => item.id === event.target.value)
                    setClientId(event.target.value)
                    setOpportunityId('')
                    setName(client?.name ?? '')
                    setEmail(client?.email ?? '')
                    setPhone(client?.phone ?? '')
                  }}>
                  <option value="">New client</option>
                  {clients.map((client) => <option key={client.id} value={client.id}>{client.name}{client.email || client.phone ? ' · ' + (client.email || client.phone) : ''}</option>)}
                </select>
              </div>
            )}
            {!appointment && listings.length > 0 && (
              <div className="space-y-1.5">
                <Label htmlFor="calendar-listing-id">Listing</Label>
                <select id="calendar-listing-id" className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                  value={listingId} onChange={(event) => setListingId(event.target.value)}>
                  <option value="">Choose if applicable</option>
                  {listings.map((listing) => <option key={listing.id} value={listing.id}>{listing.title}</option>)}
                </select>
              </div>
            )}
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
              <Input id="calendar-viewing-time" type="datetime-local" step={900} value={when} onChange={(event) => setWhen(event.target.value)} required />
            </div>
            {!appointment && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="calendar-viewing-kind">Appointment type</Label>
                  <select id="calendar-viewing-kind" className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                    value={kind} onChange={(event) => {
                      setKind(event.target.value as typeof kind)
                      setOpportunityId('')
                    }}>
                    <option value="showing">Viewing</option>
                    <option value="buyer_consultation">Buyer consultation</option>
                    <option value="seller_consultation">Seller consultation</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="calendar-viewing-duration">Duration</Label>
                  <select id="calendar-viewing-duration" className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                    value={duration} onChange={(event) => setDuration(Number(event.target.value) as typeof duration)}>
                    {[15, 30, 45, 60, 90, 120].map((minutes) => <option key={minutes} value={minutes}>{minutes} minutes</option>)}
                  </select>
                </div>
              </div>
            )}
            {!appointment && matchingOpportunities.length > 0 && (
              <div className="space-y-1.5">
                <Label htmlFor="calendar-opportunity-id">Opportunity</Label>
                <select id="calendar-opportunity-id" className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                  value={opportunityId} onChange={(event) => setOpportunityId(event.target.value)}>
                  <option value="">{kind === 'showing' ? 'Match a single arrange-viewing action when available' : 'No opportunity selected'}</option>
                  {matchingOpportunities.map((option) => <option key={option.id} value={option.id}>{option.title}</option>)}
                </select>
              </div>
            )}
            {appointment && (
              <div className="space-y-1.5">
                <p className="text-sm font-medium">Status</p>
                <SelectMenu
                  aria-label="Viewing status"
                  value={status}
                  onChange={setStatus}
                  options={statuses.map((value) => ({ value, label: value === 'no_show' ? 'No-show' : value.charAt(0).toUpperCase() + value.slice(1) }))}
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="calendar-viewing-notes">Notes</Label>
              <Textarea id="calendar-viewing-notes" rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} />
            </div>
            {['completed', 'no_show'].includes(status) && appointment?.status !== status && (
              <div className="space-y-1.5">
                <Label htmlFor="calendar-viewing-outcome">Outcome</Label>
                <Textarea id="calendar-viewing-outcome" rows={2} value={outcome} onChange={(event) => setOutcome(event.target.value)} />
              </div>
            )}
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
            {canEdit && (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => void changeCustomerAccess(false)}>Create customer link</Button>
                <Button variant="outline" size="sm" onClick={() => void changeCustomerAccess(true)}>Revoke customer links</Button>
                {customerLink && <Input aria-label="Customer viewing link" readOnly value={customerLink} onFocus={(event) => event.target.select()} />}
              </div>
            )}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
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
