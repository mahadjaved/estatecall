'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import {
  Plus,
  Loader2,
  Clock,
  CheckCircle2,
  XCircle,
  ArrowRight,
  Trash2,
  Tag,
  CalendarClock,
} from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import { createClient } from '@/lib/supabase/client'
import { format } from 'date-fns'
import { getAccessibleBusiness } from '@/lib/business/access'
import { useModuleAccess } from '@/hooks/use-business-access'
import { OperationalAssignmentSelect } from '@/components/operational-assignment-select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { DataTable, type BulkAction } from '@/components/ui/data-table'
import { useConfirm } from '@/components/ui/confirm-dialog'
import { createColumns, APPOINTMENT_STATUSES, type Appointment } from './columns'

const appointmentSchema = z.object({
  lead_name: z.string().min(1, 'Lead name is required'),
  lead_email: z.string().email('Invalid email').optional().or(z.literal('')),
  lead_phone: z.string().optional(),
  scheduled_at: z.string().min(1, 'Date and time is required'),
  notes: z.string().optional(),
})

type AppointmentForm = z.infer<typeof appointmentSchema>

interface RescheduleRequest {
  id: string
  appointment_id: string
  business_id: string
  client_email: string
  client_name: string | null
  new_scheduled_at: string
  status: string
  created_at: string
}

const STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  ...APPOINTMENT_STATUSES.map((status) => ({
    value: status,
    label: status.charAt(0).toUpperCase() + status.slice(1),
  })),
]

/** Format an ISO timestamp as a value for <input type="datetime-local">. */
function toLocalInputValue(iso: string): string {
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export default function AppointmentsPage() {
  const confirm = useConfirm()
  const { canEdit } = useModuleAccess('viewings')
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [rescheduleRequests, setRescheduleRequests] = useState<RescheduleRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('all')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [rescheduleTarget, setRescheduleTarget] = useState<Appointment | null>(null)
  const [rescheduleTime, setRescheduleTime] = useState('')
  const [rescheduleSubmitting, setRescheduleSubmitting] = useState(false)
  const [rescheduleError, setRescheduleError] = useState('')

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<AppointmentForm>({
    resolver: zodResolver(appointmentSchema),
  })

  const fetchData = useCallback(async () => {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    const business = await getAccessibleBusiness(supabase, user, 'id')

    if (!business) {
      setLoading(false)
      return
    }

    let query = supabase
      .from('appointments')
      .select('*')
      .eq('business_id', business.id)
      .order('scheduled_at', { ascending: false })

    if (filter !== 'all') {
      query = query.eq('status', filter)
    }

    const { data } = await query
    setAppointments(data ?? [])

    const { data: requests } = await supabase
      .from('reschedule_requests')
      .select('*')
      .eq('business_id', business.id)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })

    setRescheduleRequests((requests ?? []) as RescheduleRequest[])
    setLoading(false)
  }, [filter])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  const onSubmit = async (data: AppointmentForm) => {
    if (!canEdit) return
    setSubmitting(true)
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    const business = await getAccessibleBusiness(supabase, user, 'id')

    if (!business) return

    await supabase.from('appointments').insert({
      business_id: business.id,
      lead_name: data.lead_name,
      lead_email: data.lead_email || null,
      lead_phone: data.lead_phone || null,
      scheduled_at: new Date(data.scheduled_at).toISOString(),
      notes: data.notes || null,
    })

    await supabase.from('notifications').insert({
      business_id: business.id,
      type: 'appointment',
      title: 'New Appointment',
      description: `Appointment with ${data.lead_name} scheduled`,
    })

    setDialogOpen(false)
    reset()
    fetchData()
    setSubmitting(false)
  }

  const updateStatus = useCallback(async (appointment: Appointment, status: string) => {
    if (!canEdit) return
    const supabase = createClient()
    const { error } = await supabase
      .from('appointments')
      .update({ status })
      .eq('id', appointment.id)
    if (error) {
      addToast({ title: error.message, type: 'error', variant: 'compact' })
      return
    }

    setAppointments((current) =>
      current.map((item) => (item.id === appointment.id ? { ...item, status } : item))
    )

    const { data: { user } } = await supabase.auth.getUser()
    if (user) {
      const business = await getAccessibleBusiness(supabase, user, 'id')
      if (business) {
        await supabase.from('notifications').insert({
          business_id: business.id,
          type: 'appointment',
          title: `Appointment ${status.charAt(0).toUpperCase() + status.slice(1)}`,
          description: `Appointment with ${appointment.lead_name} has been ${status}`,
        })
      }
    }

    addToast({ title: 'Status updated', type: 'success', variant: 'compact' })
  }, [canEdit])

  const deleteAppointment = useCallback(async (appointment: Appointment) => {
    if (!canEdit) return
    const ok = await confirm({
      title: `Delete the appointment with ${appointment.lead_name}?`,
      description: 'This cannot be undone.',
      confirmLabel: 'Delete appointment',
      destructive: true,
    })
    if (!ok) return
    const supabase = createClient()
    const { error } = await supabase.from('appointments').delete().eq('id', appointment.id)
    if (error) {
      addToast({ title: error.message, type: 'error', variant: 'compact' })
      return
    }
    setAppointments((current) => current.filter((item) => item.id !== appointment.id))
    setExpandedId((current) => (current === appointment.id ? null : current))
    addToast({ title: 'Appointment deleted', type: 'success', variant: 'compact' })
  }, [canEdit, confirm])

  const openReschedule = useCallback((appointment: Appointment) => {
    setRescheduleError('')
    setRescheduleTarget(appointment)
    setRescheduleTime(toLocalInputValue(appointment.scheduled_at))
  }, [])

  const submitReschedule = useCallback(async () => {
    if (!canEdit || !rescheduleTarget || !rescheduleTime) return
    const newTime = new Date(rescheduleTime)
    if (isNaN(newTime.getTime())) {
      setRescheduleError('Please choose a valid date and time.')
      return
    }
    setRescheduleSubmitting(true)
    setRescheduleError('')
    try {
      // Reuses the same API the client portal reschedules through: updates
      // scheduled_at, resets status to scheduled, and emails the lead.
      const res = await fetch('/api/appointments/manage', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: rescheduleTarget.id, scheduled_at: newTime.toISOString() }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        setRescheduleError(body.error || 'Reschedule failed. Please try again.')
        return
      }

      const updatedAt = newTime.toISOString()
      setAppointments((current) =>
        current.map((item) =>
          item.id === rescheduleTarget.id ? { ...item, scheduled_at: updatedAt, status: 'scheduled' } : item
        )
      )
      addToast({
        title: `Appointment with ${rescheduleTarget.lead_name} rescheduled`,
        type: 'success',
        variant: 'full',
      })

      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (user) {
        const business = await getAccessibleBusiness(supabase, user, 'id')
        if (business) {
          await supabase.from('notifications').insert({
            business_id: business.id,
            type: 'appointment',
            title: 'Appointment Rescheduled',
            description: `Appointment with ${rescheduleTarget.lead_name} rescheduled to ${format(new Date(updatedAt), 'MMM d, h:mm a')}`,
          })
        }
      }

      setRescheduleTarget(null)
      setRescheduleTime('')
    } catch {
      setRescheduleError('Network error. Please try again.')
    } finally {
      setRescheduleSubmitting(false)
    }
  }, [canEdit, rescheduleTarget, rescheduleTime])

  /** One request for the whole selection rather than a loop. */
  const bulkUpdateStatus = useCallback(async (rows: Appointment[], status: string) => {
    if (!canEdit || rows.length === 0) return
    const ids = rows.map((row) => row.id)
    const supabase = createClient()
    const { error } = await supabase.from('appointments').update({ status }).in('id', ids)
    if (error) {
      addToast({ title: error.message, type: 'error', variant: 'compact' })
      return
    }
    setAppointments((current) =>
      current.map((item) => (ids.includes(item.id) ? { ...item, status } : item))
    )
    addToast({
      title: `${ids.length} ${ids.length === 1 ? 'appointment' : 'appointments'} set to ${status}`,
      type: 'success',
      variant: 'compact',
    })
  }, [canEdit])

  const bulkDelete = useCallback(async (rows: Appointment[]) => {
    if (!canEdit || rows.length === 0) return
    const label =
      rows.length === 1 ? `the appointment with ${rows[0].lead_name}` : `${rows.length} appointments`
    const ok = await confirm({
      title: `Delete ${label}?`,
      description: 'This cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
    })
    if (!ok) return
    const ids = rows.map((row) => row.id)
    const supabase = createClient()
    const { error } = await supabase.from('appointments').delete().in('id', ids)
    if (error) {
      addToast({ title: error.message, type: 'error', variant: 'compact' })
      return
    }
    setAppointments((current) => current.filter((item) => !ids.includes(item.id)))
    setExpandedId((current) => (current && ids.includes(current) ? null : current))
    addToast({ title: `Deleted ${label}`, type: 'success', variant: 'compact' })
  }, [canEdit, confirm])

  const bulkActions = useMemo<BulkAction<Appointment>[]>(() => {
    if (!canEdit) return []
    return [
      {
        id: 'status',
        label: 'Change status',
        icon: Tag,
        submenu: APPOINTMENT_STATUSES.map((status) => ({
          id: status,
          label: status.charAt(0).toUpperCase() + status.slice(1),
          onSelect: (rows: Appointment[]) => bulkUpdateStatus(rows, status),
        })),
      },
      {
        id: 'delete',
        label: 'Delete selected',
        icon: Trash2,
        destructive: true,
        onSelect: bulkDelete,
      },
    ]
  }, [canEdit, bulkUpdateStatus, bulkDelete])

  const toggleExpand = useCallback((appointment: Appointment) => {
    setExpandedId((current) => (current === appointment.id ? null : appointment.id))
  }, [])

  const columns = useMemo(
    () =>
      createColumns({
        canEdit,
        onStatusChange: updateStatus,
        onDelete: deleteAppointment,
        onViewDetails: toggleExpand,
        onReschedule: openReschedule,
      }),
    [canEdit, updateStatus, deleteAppointment, toggleExpand, openReschedule]
  )

  const renderSubRow = useCallback(
    (appointment: Appointment) => (
      <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-2">
        <div className="space-y-2">
          <h4 className="text-sm font-medium">Notes</h4>
          <p className="text-sm text-muted-foreground">
            {appointment.notes || 'No notes for this appointment.'}
          </p>
        </div>
        <div className="space-y-2">
          <Label>Assignment</Label>
          <OperationalAssignmentSelect
            type="viewing"
            permission="viewings"
            alternatePermission="schedule"
            recordId={appointment.id}
            value={appointment.assigned_to}
            onAssigned={(assigned_to) =>
              setAppointments((current) =>
                current.map((item) =>
                  item.id === appointment.id ? { ...item, assigned_to } : item
                )
              )
            }
          />
        </div>
      </div>
    ),
    []
  )

  const handleReschedule = async (request: RescheduleRequest, approve: boolean) => {
    if (!canEdit) return
    const supabase = createClient()
    await supabase
      .from('reschedule_requests')
      .update({ status: approve ? 'approved' : 'denied' })
      .eq('id', request.id)

    if (approve) {
      await supabase
        .from('appointments')
        .update({ scheduled_at: request.new_scheduled_at, status: 'scheduled' })
        .eq('id', request.appointment_id)
    }

    const { data: { user } } = await supabase.auth.getUser()
    if (user) {
      const business = await getAccessibleBusiness(supabase, user, 'id')
      if (business) {
        await supabase.from('notifications').insert({
          business_id: business.id,
          type: 'reschedule',
          title: approve ? 'Reschedule Approved' : 'Reschedule Denied',
          description: `Reschedule request from ${request.client_name || request.client_email} was ${approve ? 'approved' : 'denied'}`,
        })
      }
    }

    fetchData()
    addToast({
      title: approve ? 'Reschedule approved' : 'Reschedule denied',
      type: approve ? 'success' : 'info',
      variant: 'full',
    })
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-500 pb-20">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-bold tracking-tight">Appointments</h1>
          <p className="text-muted-foreground">Manage your scheduled appointments.</p>
        </div>
        {canEdit ? (
          <Button
            onClick={() => {
              reset({ lead_name: '', lead_email: '', lead_phone: '', scheduled_at: '', notes: '' })
              setDialogOpen(true)
            }}
            className="gap-2"
          >
            <Plus className="size-4" />
            New Appointment
          </Button>
        ) : null}
      </div>

      {rescheduleRequests.length > 0 && (
        <Card>
          <CardHeader className="py-4">
            <CardTitle className="flex items-center gap-2 text-base">
              <Clock className="size-4 text-muted-foreground" />
              Pending reschedule requests
              <Badge variant="secondary">{rescheduleRequests.length}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 pb-4">
            {rescheduleRequests.map((request) => {
              const appointment = appointments.find((item) => item.id === request.appointment_id)
              return (
                <div
                  key={request.id}
                  className="flex flex-col justify-between gap-3 rounded-md border p-3 sm:flex-row sm:items-center"
                >
                  <div className="text-sm">
                    <p className="font-medium">{request.client_name || request.client_email}</p>
                    <div className="mt-0.5 flex items-center gap-2 text-muted-foreground">
                      <span>
                        {appointment
                          ? format(new Date(appointment.scheduled_at), 'MMM d, h:mm a')
                          : '—'}
                      </span>
                      <ArrowRight className="size-3" />
                      <span className="font-medium text-foreground">
                        {format(new Date(request.new_scheduled_at), 'MMM d, h:mm a')}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      disabled={!canEdit}
                      onClick={() => handleReschedule(request, true)}
                      className="gap-1.5"
                    >
                      <CheckCircle2 className="size-3.5" /> Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!canEdit}
                      onClick={() => handleReschedule(request, false)}
                      className="gap-1.5"
                    >
                      <XCircle className="size-3.5" /> Deny
                    </Button>
                  </div>
                </div>
              )
            })}
          </CardContent>
        </Card>
      )}

      <DataTable
        columns={columns}
        data={appointments}
        loading={loading}
        searchKeys={['lead_name', 'lead_email', 'lead_phone']}
        searchPlaceholder="Search lead, email, or phone…"
        filterOptions={STATUS_OPTIONS}
        filterValue={filter}
        onFilterChange={setFilter}
        filterLabel="Filter by status"
        columnLabels={{
          lead_name: 'Lead',
          lead_email: 'Email',
          lead_phone: 'Phone',
          scheduled_at: 'Date & time',
          status: 'Status',
        }}
        bulkActions={bulkActions}
        renderSubRow={renderSubRow}
        expandedId={expandedId}
        getRowId={(appointment) => appointment.id}
        emptyMessage="No appointments found."
      />

      <Dialog
        open={Boolean(rescheduleTarget) && canEdit}
        onOpenChange={(open) => !rescheduleSubmitting && !open && setRescheduleTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CalendarClock className="size-4 text-muted-foreground" />
              Reschedule appointment
            </DialogTitle>
          </DialogHeader>
          {rescheduleTarget && (
            <div className="space-y-4">
              <div className="rounded-md border bg-muted/40 p-3 text-sm">
                <p className="font-medium">{rescheduleTarget.lead_name}</p>
                <div className="mt-0.5 flex items-center gap-2 text-muted-foreground">
                  <span>{format(new Date(rescheduleTarget.scheduled_at), 'MMM d, yyyy h:mm a')}</span>
                  <ArrowRight className="size-3" />
                  <span className="font-medium text-foreground">
                    {rescheduleTime
                      ? format(new Date(rescheduleTime), 'MMM d, yyyy h:mm a')
                      : '—'}
                  </span>
                </div>
              </div>
              <div className="space-y-2">
                <Label>New date &amp; time</Label>
                <Input
                  type="datetime-local"
                  step="3600"
                  value={rescheduleTime}
                  onChange={(event) => {
                    setRescheduleTime(event.target.value)
                    setRescheduleError('')
                  }}
                />
                {rescheduleError && (
                  <p className="text-sm text-destructive">{rescheduleError}</p>
                )}
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setRescheduleTarget(null)}
                  disabled={rescheduleSubmitting}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={submitReschedule}
                  disabled={rescheduleSubmitting || !rescheduleTime}
                  className="min-w-[140px] gap-2"
                >
                  {rescheduleSubmitting ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <CalendarClock className="size-4" />
                  )}
                  Reschedule
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={dialogOpen && canEdit}
        onOpenChange={(open) => !submitting && setDialogOpen(open)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New Appointment</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-2">
              <Label>Lead name</Label>
              <Input {...register('lead_name')} placeholder="John Smith" />
              {errors.lead_name && (
                <p className="text-sm text-destructive">{errors.lead_name.message}</p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Email</Label>
                <Input {...register('lead_email')} type="email" placeholder="john@email.com" />
                {errors.lead_email && (
                  <p className="text-sm text-destructive">{errors.lead_email.message}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label>Phone</Label>
                <Input {...register('lead_phone')} placeholder="(555) 123-4567" />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Date &amp; time</Label>
              <Input {...register('scheduled_at')} type="datetime-local" step="3600" />
              {errors.scheduled_at && (
                <p className="text-sm text-destructive">{errors.scheduled_at.message}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label>Notes</Label>
              <Textarea
                {...register('notes')}
                placeholder="Additional notes…"
                className="min-h-[80px]"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting} className="min-w-[120px] gap-2">
                {submitting ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                Create
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
