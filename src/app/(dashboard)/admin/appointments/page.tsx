'use client'

import { useState, useEffect, useCallback, useMemo, useRef, Suspense } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import {
  Plus,
  Loader2,
  Clock,
  CheckCircle2,
  XCircle,
  ArrowRight,
  Trash2,
  Tag,
} from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import { usePendingActions } from '@/hooks/use-pending-actions'
import { createClient } from '@/lib/supabase/client'
import { format } from 'date-fns'
import { AppointmentDialog } from '../calendar/appointment-dialog'
import { saveViewing } from '@/lib/crm/booking/client'
import { statusCommand } from '@/lib/crm/booking/contract'
import { LIVE_VIEWING_STATUSES, viewingRange } from '@/lib/dashboard/widgets'
import { readFilteredRows } from '@/lib/dashboard/read-filtered-rows'
import { getAccessibleBusiness } from '@/lib/business/access'
import { useModuleAccess } from '@/hooks/use-business-access'
import { OperationalAssignmentSelect } from '@/components/operational-assignment-select'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { DataTable, type BulkAction } from '@/components/ui/data-table'
import { useConfirm } from '@/components/ui/confirm-dialog'
import { createColumns, APPOINTMENT_STATUSES, type Appointment } from './columns'

interface RescheduleRequest {
  id: string
  appointment_id: string
  business_id: string
  client_email: string
  client_name: string | null
  new_scheduled_at: string
  status: string
  appointment_version?: number | null
  created_at: string
}

const STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  ...APPOINTMENT_STATUSES.map((status) => ({
    value: status,
    label: status === 'no_show' ? 'No-show' : status.charAt(0).toUpperCase() + status.slice(1),
  })),
]

export default function AppointmentsPage() {
  return <Suspense fallback={null}><Appointments /></Suspense>
}

function Appointments() {
  const searchParams = useSearchParams()
  const linkedId = searchParams.get('id')
  const range = viewingRange(searchParams)
  const from = range?.from
  const to = range?.to
  const changesOnly = Boolean(range && searchParams.get('changes') === '1')
  const pathname = usePathname()
  const router = useRouter()
  const [linkedResult, setLinkedResult] = useState<{ id: string; appointment?: Appointment; error?: string } | null>(null)
  const [dialogAppointment, setDialogAppointment] = useState<Appointment | null>(null)
  const { businessId } = useModuleAccess('viewings')
  const requestKeys = useRef(new Map<string, string>())
  useEffect(() => {
    const id = linkedId
    if (!id) return
    const controller = new AbortController()
    async function loadViewing(id: string) {
      try {
        const response = await fetch('/api/crm/appointments/' + encodeURIComponent(id), { signal: controller.signal })
        const body = await response.json()
        if (!response.ok) throw new Error(body.error)
        setLinkedResult({ id, appointment: body.appointment })
      } catch (error) {
        if (!controller.signal.aborted) setLinkedResult({ id, error: error instanceof Error ? error.message : 'Viewing unavailable.' })
      }
    }
    void loadViewing(id)
    return () => controller.abort()
  }, [linkedId])
  const linked = linkedResult?.id === linkedId ? linkedResult : null
  function dismissLinkedViewing() {
    if (!linkedId) return
    const params = new URLSearchParams(searchParams)
    params.delete('id')
    const query = params.toString()
    router.replace(query ? pathname + '?' + query : pathname, { scroll: false })
  }

  const confirm = useConfirm()
  const { canEdit } = useModuleAccess('viewings')
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [rescheduleRequests, setRescheduleRequests] = useState<RescheduleRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [linkedLoadFailed, setLinkedLoadFailed] = useState(false)
  const [filter, setFilter] = useState('all')
  const [dialogOpen, setDialogOpen] = useState(false)
  const { actions: rescheduling, run } = usePendingActions()
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const fetchData = useCallback(async (signal?: AbortSignal) => {
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return false

      const business = await getAccessibleBusiness(supabase, user, 'id')

      if (!business) {
        return false
      }

      const buildAppointments = () => {
        let query = supabase.from('appointments').select('*').eq('business_id', business.id)
        if (from && to) {
          query = query.gte('scheduled_at', from).lt('scheduled_at', to).in('status', [...LIVE_VIEWING_STATUSES])
          if (!business.isOwner) query = query.eq('assigned_to', user.id)
        }
        if (filter !== 'all') query = query.eq('status', filter)
        return signal ? query.abortSignal(signal) : query
      }

      if (from && to) {
        const [viewings, requests] = await Promise.all([
          readFilteredRows<Appointment>((after, limit) => {
            const query = buildAppointments().order('id').limit(limit)
            return after ? query.gt('id', after) : query
          }),
          readFilteredRows<RescheduleRequest>((after, limit) => {
            let query = supabase.from('reschedule_requests')
              .select('*, viewing:appointments!appointment_id!inner(id)')
              .eq('business_id', business.id).eq('status', 'pending')
              .eq('viewing.business_id', business.id)
              .in('viewing.status', [...LIVE_VIEWING_STATUSES])
              .gte('viewing.scheduled_at', from).lt('viewing.scheduled_at', to)
              .order('id').limit(limit)
            if (!business.isOwner) query = query.eq('viewing.assigned_to', user.id)
            if (filter !== 'all') query = query.eq('viewing.status', filter)
            if (after) query = query.gt('id', after)
            return signal ? query.abortSignal(signal) : query
          }),
        ])
        if (signal?.aborted) return false
        viewings.sort((a, b) => Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at))
        const byId = new Map(viewings.map((row, index) => [row.id, index]))
        const matching = requests.filter((request) => byId.has(request.appointment_id))
          .sort((a, b) => (byId.get(a.appointment_id) ?? 0) - (byId.get(b.appointment_id) ?? 0))
        setAppointments(viewings)
        setRescheduleRequests(matching)
      } else {
        const { data, error } = await buildAppointments().order('scheduled_at', { ascending: false })
        if (error || signal?.aborted) return false
        setAppointments(data ?? [])

        const requestsQuery = supabase.from('reschedule_requests').select('*')
          .eq('business_id', business.id).eq('status', 'pending')
          .order('created_at', { ascending: false })
        const { data: requests, error: requestsError } = await (signal ? requestsQuery.abortSignal(signal) : requestsQuery)
        if (requestsError || signal?.aborted) return false
        setRescheduleRequests((requests ?? []) as RescheduleRequest[])
      }
      return true
    } catch {
      return false
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [filter, from, to])

  useEffect(() => {
    const controller = new AbortController()
    void fetchData(controller.signal).then((loaded) => {
      if (!controller.signal.aborted) setLinkedLoadFailed(Boolean(from && to) && !loaded)
    })
    return () => controller.abort()
  }, [fetchData, from, to])

  useEffect(() => {
    if (!loading && changesOnly && window.location.hash === '#pending-reschedules') {
      document.getElementById('pending-reschedules')?.scrollIntoView({ block: 'start' })
    }
  }, [loading, changesOnly])

  const matchingViewings = useMemo(() => {
    if (linkedLoadFailed) return []
    if (!changesOnly) return appointments
    const changed = new Set(rescheduleRequests.map((request) => request.appointment_id))
    return appointments.filter((appointment) => changed.has(appointment.id))
  }, [appointments, changesOnly, linkedLoadFailed, rescheduleRequests])

  function clearDashboardRange() {
    const params = new URLSearchParams(searchParams)
    for (const key of ['from', 'to', 'changes']) params.delete(key)
    router.replace(params.size ? pathname + '?' + params : pathname, { scroll: false })
  }

  const saveStatus = useCallback(async (appointment: Appointment, status: string) => {
    const command = statusCommand(appointment.status, status)
    if (!command || command === 'edit') throw new Error('This viewing cannot move to that status.')
    const saved = await saveViewing<Appointment>(requestKeys.current, {
      command, origin: 'viewings', id: appointment.id, version: appointment.booking_version,
    })
    setAppointments((current) => current.map((item) => item.id === saved.id ? saved : item))
  }, [])

  const updateStatus = useCallback(async (appointment: Appointment, status: string) => {
    if (!canEdit) return
    try {
      await saveStatus(appointment, status)
      addToast({ title: 'Viewing status updated', type: 'success', variant: 'compact' })
    } catch (error) {
      addToast({ title: error instanceof Error ? error.message : 'Could not update the viewing.', type: 'error', variant: 'compact' })
    }
  }, [canEdit, saveStatus])

  const cancelAppointment = useCallback(async (appointment: Appointment) => {
    if (!canEdit || !await confirm({
      title: `Cancel the viewing with ${appointment.lead_name}?`,
      description: 'This releases the reserved time and keeps the viewing history.',
      confirmLabel: 'Cancel viewing',
      destructive: true,
    })) return
    await updateStatus(appointment, 'cancelled')
  }, [canEdit, confirm, updateStatus])

  const bulkUpdateStatus = useCallback(async (rows: Appointment[], status: string) => {
    if (!canEdit || !rows.length) return
    const results = await Promise.allSettled(rows.map((row) => saveStatus(row, status)))
    const saved = results.filter((result) => result.status === 'fulfilled').length
    addToast({
      title: saved === rows.length ? `${saved} viewings updated` : `${saved} of ${rows.length} viewings updated. Review the remaining statuses.`,
      type: saved === rows.length ? 'success' : 'info', variant: 'compact',
    })
  }, [canEdit, saveStatus])

  const bulkCancel = useCallback(async (rows: Appointment[]) => {
    if (!canEdit || !rows.length || !await confirm({
      title: 'Cancel selected viewings?',
      description: 'This releases their reserved times and keeps the viewing history.',
      confirmLabel: 'Cancel viewings',
      destructive: true,
    })) return
    await bulkUpdateStatus(rows, 'cancelled')
  }, [bulkUpdateStatus, canEdit, confirm])

  const bulkActions = useMemo<BulkAction<Appointment>[]>(() => {
    if (!canEdit) return []
    return [
      {
        id: 'status',
        label: 'Change status',
        icon: Tag,
        submenu: APPOINTMENT_STATUSES.filter((status) => status !== 'pending').map((status) => ({
          id: status,
          label: status === 'no_show' ? 'No-show' : status.charAt(0).toUpperCase() + status.slice(1),
          onSelect: (rows: Appointment[]) => bulkUpdateStatus(rows, status),
        })),
      },
      {
        id: 'delete',
        label: 'Cancel selected',
        icon: Trash2,
        destructive: true,
        onSelect: bulkCancel,
      },
    ]
  }, [canEdit, bulkUpdateStatus, bulkCancel])

  const toggleExpand = useCallback((appointment: Appointment) => {
    setExpandedId((current) => (current === appointment.id ? null : appointment.id))
  }, [])

  const columns = useMemo(
    () =>
      createColumns({
        canEdit,
        onStatusChange: updateStatus,
        onDelete: cancelAppointment,
        onViewDetails: toggleExpand,
      }),
    [canEdit, updateStatus, cancelAppointment, toggleExpand]
  )

  const renderSubRow = useCallback(
    (appointment: Appointment) => (
      <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-2">
        <div className="space-y-2">
          <Button variant="outline" size="sm" onClick={() => { setDialogAppointment(appointment); setDialogOpen(true) }}>Open viewing</Button>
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
            onAssigned={() => void fetchData()}
          />
        </div>
      </div>
    ),
    [fetchData]
  )

  const handleReschedule = async (request: RescheduleRequest, approve: boolean) => {
    if (!canEdit) return
    await run(request.id, approve ? 'approve' : 'deny', async () => {
      try {
        let version = appointments.find((row) => row.id === request.appointment_id)?.booking_version
        if (!version) {
          const response = await fetch('/api/crm/appointments/' + request.appointment_id)
          const body = await response.json()
          if (!response.ok) throw new Error(body.error)
          version = body.appointment.booking_version
        }
        await saveViewing<Appointment>(requestKeys.current, {
          origin: 'viewings', id: request.appointment_id, version, rescheduleId: request.id,
          command: approve ? 'approve_reschedule' : 'deny_reschedule',
        })
        await fetchData()
        addToast({ title: approve ? 'Reschedule approved' : 'Reschedule denied', type: 'success', variant: 'compact' })
      } catch (error) {
        addToast({ title: error instanceof Error ? error.message : 'Could not resolve the reschedule request.', type: 'error', variant: 'compact' })
      }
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
              setDialogAppointment(null)
              setDialogOpen(true)
            }}
            className="gap-2"
          >
            <Plus className="size-4" />
            New Appointment
          </Button>
        ) : null}
      </div>

      {range && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-muted px-3 py-1 text-sm">{changesOnly ? 'Upcoming viewings with change requests' : 'Remaining viewings'}</span>
          <span className="text-sm text-muted-foreground">
            {format(new Date(range.from), 'MMM d, h:mm a')} to {format(new Date(range.to), 'MMM d, h:mm a')}
          </span>
          <Button variant="ghost" size="sm" onClick={clearDashboardRange}>Clear time filter</Button>
        </div>
      )}
      {range && linkedLoadFailed && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          Couldn’t load filtered viewings.
          <Button size="sm" variant="outline" onClick={() => void fetchData().then((loaded) => setLinkedLoadFailed(!loaded))}>Retry</Button>
        </div>
      )}
      {!linkedLoadFailed && (rescheduleRequests.length > 0 || (changesOnly && !loading)) && (
        <Card id="pending-reschedules" className="scroll-mt-24">
          <CardHeader className="py-4">
            <CardTitle className="flex items-center gap-2 text-base">
              <Clock className="size-4 text-muted-foreground" />
              Pending reschedule requests
              <Badge variant="secondary">{rescheduleRequests.length}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 pb-4">
            {rescheduleRequests.length === 0 && <p className="text-sm text-muted-foreground">No pending changes for these viewings.</p>}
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
                      disabled={!canEdit || rescheduling.has(request.id)}
                      aria-busy={rescheduling.get(request.id) === 'approve'}
                      onClick={() => handleReschedule(request, true)}
                      className="gap-1.5"
                    >
                      {rescheduling.get(request.id) === 'approve'
                        ? <Loader2 className="size-3.5 motion-safe:animate-spin" />
                        : <CheckCircle2 className="size-3.5" />} Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!canEdit || rescheduling.has(request.id)}
                      aria-busy={rescheduling.get(request.id) === 'deny'}
                      onClick={() => handleReschedule(request, false)}
                      className="gap-1.5"
                    >
                      {rescheduling.get(request.id) === 'deny'
                        ? <Loader2 className="size-3.5 motion-safe:animate-spin" />
                        : <XCircle className="size-3.5" />} Deny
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
        data={matchingViewings}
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

      {linked?.error && <p role="alert" className="text-sm text-destructive">{linked.error}</p>}
      {businessId && (dialogOpen || linked?.appointment) && (
        <AppointmentDialog
          key={dialogOpen ? dialogAppointment?.id ?? 'new-viewing' : linked?.id}
          businessId={businessId}
          defaultDate={dialogOpen && dialogAppointment
            ? new Date(dialogAppointment.scheduled_at)
            : linked?.appointment && !dialogOpen ? new Date(linked.appointment.scheduled_at)
            : undefined}
          origin="viewings"
          appointment={dialogOpen ? dialogAppointment ?? undefined : linked?.appointment}
          canEdit={canEdit}
          onClose={() => {
            if (dialogOpen) setDialogOpen(false)
            else dismissLinkedViewing()
          }}
          onSaved={() => {
            setDialogOpen(false)
            dismissLinkedViewing()
            void fetchData()
          }}
        />
      )}
    </div>
  )
}
