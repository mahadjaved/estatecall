'use client'

import { LoadingRows } from '@/components/dashboard-skeleton'
import { useState, useRef, useEffect, useCallback, useMemo, Suspense } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { readFilteredRows } from '@/lib/dashboard/read-filtered-rows'
import { OPEN_STAGES } from '@/lib/dashboard/widgets'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Plus, Loader2, Calendar, MessageCircle, Trash2, Tag, SlidersHorizontal, Bot, User } from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import { createClient } from '@/lib/supabase/client'
import { format } from 'date-fns'
import { cn } from '@/lib/utils'
import { getAccessibleBusiness } from '@/lib/business/access'
import { useModuleAccess } from '@/hooks/use-business-access'
import { OperationalAssignmentSelect } from '@/components/operational-assignment-select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DataTable, type BulkAction } from '@/components/ui/data-table'
import { useConfirm } from '@/components/ui/confirm-dialog'
import { ClientWorkDialog } from '@/components/crm/client-work-dialog'
import { ClientTimeline } from './client-timeline'
import { IdentityReviews } from './identity-reviews'
import { CustomFieldsDialog } from './custom-fields-dialog'
import { createColumns, LEAD_STATUSES, type Lead, type CustomField } from './columns'

const leadSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  email: z.string().email('Invalid email').optional().or(z.literal('')),
  phone: z.string().optional(),
  source: z.string().optional(),
  notes: z.string().optional(),
})

type LeadForm = z.infer<typeof leadSchema>

interface ChatMessage {
  role: 'user' | 'model'
  parts: string
}

interface ChatLog {
  id: string
  visitor_name: string | null
  visitor_email: string | null
  visitor_phone: string | null
  created_at: string
  messages: ChatMessage[]
}

const STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  ...LEAD_STATUSES.map((status) => ({
    value: status,
    label: status.charAt(0).toUpperCase() + status.slice(1),
  })),
]

export default function LeadsPage() {
  return <Suspense fallback={null}><Leads /></Suspense>
}

function Leads() {
  const params = useSearchParams()
  const pathname = usePathname()
  const router = useRouter()
  const linkedStatus = STATUS_OPTIONS.some(({ value }) => value === params.get('status')) || params.get('status') === 'open'
    ? params.get('status') : null
  const linkedAssignment = params.get('assignment')
  const unassignedOnly = linkedAssignment === 'unassigned'
  const mineOnly = linkedAssignment === 'mine'
  const dashboardFilter = Boolean(linkedStatus || unassignedOnly || mineOnly)
  const confirm = useConfirm()
  const { canEdit, can, businessId, isOwner, userId } = useModuleAccess('clients')
  const [leads, setLeads] = useState<Lead[]>([])
  const [loading, setLoading] = useState(true)
  const [linkedLoadFailed, setLinkedLoadFailed] = useState(false)
  const [localFilter, setLocalFilter] = useState('all')
  const filter = linkedStatus ?? localFilter

  function setFilter(status: string) {
    if (!dashboardFilter) {
      setLocalFilter(status)
      return
    }
    const next = new URLSearchParams(params)
    next.set('status', status)
    router.replace(pathname + '?' + next, { scroll: false })
  }

  function clearDashboardFilters() {
    setLocalFilter('all')
    const next = new URLSearchParams(params)
    next.delete('status')
    next.delete('assignment')
    router.replace(next.size ? pathname + '?' + next : pathname, { scroll: false })
  }
  const [dialogOpen, setDialogOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const submitPending = useRef(false)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const createAttempt = useRef<{ key: string; payload: string } | null>(null)
  const [reviewsOpen, setReviewsOpen] = useState(false)
  const [activityVersion, setActivityVersion] = useState(0)
  const [customFieldsOpen, setCustomFieldsOpen] = useState(false)
  const [customFields, setCustomFields] = useState<CustomField[]>([])
  // Keyed `${leadId}:${fieldId}` so a lookup is O(1) from a table cell.
  const [customValues, setCustomValues] = useState<Record<string, string | null>>({})
  const [transcriptLog, setTranscriptLog] = useState<ChatLog | null>(null)

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<LeadForm>({
    resolver: zodResolver(leadSchema),
  })

  const sourceValue = watch('source')

  const fetchLeads = useCallback(async (signal?: AbortSignal) => {
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return false

      const business = await getAccessibleBusiness(supabase, user, 'id')

      if (!business) {
        return false
      }

      const buildQuery = () => {
        let query = supabase.from('leads').select('*').eq('business_id', business.id)
        if (filter === 'open') query = query.in('status', [...OPEN_STAGES])
        else if (filter !== 'all') query = query.eq('status', filter)
        if (mineOnly) query = query.eq('assigned_to', user.id)
        if (unassignedOnly) query = query.is('assigned_to', null)
        return signal ? query.abortSignal(signal) : query
      }

      if (dashboardFilter) {
        const rows = await readFilteredRows<Lead>((after, limit) => {
          const query = buildQuery().order('id').limit(limit)
          return after ? query.gt('id', after) : query
        })
        rows.sort((a, b) => (Date.parse(a.created_at) - Date.parse(b.created_at)) * (unassignedOnly ? 1 : -1))
        if (!signal?.aborted) setLeads(rows)
      } else {
        const { data, error } = await buildQuery().order('created_at', { ascending: false })
        if (error) return false
        if (!signal?.aborted) setLeads(data ?? [])
      }
      return true
    } catch {
      return false
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [filter, dashboardFilter, mineOnly, unassignedOnly])

  useEffect(() => {
    const controller = new AbortController()
    void fetchLeads(controller.signal).then((loaded) => {
      if (!controller.signal.aborted) setLinkedLoadFailed(dashboardFilter && !loaded)
    })
    return () => controller.abort()
  }, [dashboardFilter, fetchLeads])

  /** The field catalogue drives one editable table column each. */
  const fetchCustomFields = useCallback(async () => {
    try {
      const response = await fetch('/api/crm/custom-fields', { cache: 'no-store' })
      if (!response.ok) return
      const json = await response.json()
      setCustomFields((json.fields || []) as CustomField[])
    } catch {
      // Non-fatal: the table still renders its built-in columns.
    }
  }, [])

  useEffect(() => {
    void fetchCustomFields()
  }, [fetchCustomFields])

  // Values are fetched for the loaded page of leads in one request rather than
  // per row.
  useEffect(() => {
    if (leads.length === 0 || customFields.length === 0) return
    let active = true
    const ids = leads.map((lead) => lead.id).join(',')
    fetch(`/api/crm/lead-custom-values?lead_ids=${encodeURIComponent(ids)}`, { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((json) => {
        if (!active || !json) return
        const next: Record<string, string | null> = {}
        for (const row of json.values || []) {
          next[`${row.lead_id}:${row.field_id}`] = row.value
        }
        setCustomValues(next)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [leads, customFields.length])

  const saveCustomValue = useCallback(
    async (lead: Lead, field: CustomField, value: string | null) => {
      const key = `${lead.id}:${field.id}`
      const previous = customValues[key] ?? null
      setCustomValues((current) => ({ ...current, [key]: value }))
      try {
        const response = await fetch('/api/crm/lead-custom-values', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lead_id: lead.id, field_id: field.id, value }),
        })
        if (!response.ok) {
          const json = await response.json().catch(() => ({}))
          addToast({
            title: json.error || 'Could not save that value',
            type: 'error',
            variant: 'compact',
          })
          setCustomValues((current) => ({ ...current, [key]: previous }))
          return false
        }
        return true
      } catch {
        setCustomValues((current) => ({ ...current, [key]: previous }))
        return false
      }
    },
    [customValues]
  )

  const toggleExpand = useCallback((lead: Lead) => {
    setExpandedId((current) => current === lead.id ? null : lead.id)
  }, [])

  const onSubmit = async (data: LeadForm) => {
    if (!canEdit || submitPending.current) return
    submitPending.current = true
    setSubmitting(true)

    try {
      const payload = {
        name: data.name.trim(), email: data.email?.trim() || null, phone: data.phone?.trim() || null,
        source: data.source?.trim() || null, notes: data.notes?.trim() || null,
      }
      if (!payload.name) throw new Error('Enter a client name.')
      const fingerprint = JSON.stringify(payload)
      if (createAttempt.current?.payload !== fingerprint) {
        createAttempt.current = { key: crypto.randomUUID(), payload: fingerprint }
      }
      const response = await fetch('/api/crm/clients', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, requestId: createAttempt.current.key }),
      })
      const saved = await response.json()
      if (!response.ok || !saved.id) throw new Error(saved.error || 'Could not confirm the client save.')
      createAttempt.current = null
      if (saved.reviewId) addToast({ title: 'Saved. An identity review is available to the owner.', type: 'info', variant: 'compact' })

      setDialogOpen(false)
      reset()
      addToast({ title: 'Client saved', type: 'success', variant: 'compact' })

      if (!await fetchLeads()) {
        addToast({ title: 'Client saved. Refresh the page to see the latest records.', type: 'info', variant: 'compact' })
      }
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : 'Could not confirm the save. Check the list before retrying.',
        type: 'error',
        variant: 'compact',
      })
    } finally {
      submitPending.current = false
      setSubmitting(false)
    }
  }

  const updateStatus = useCallback(async (lead: Lead, status: string) => {
    if (!canEdit) return
    const supabase = createClient()
    const { error } = await supabase.from('leads').update({ status }).eq('id', lead.id)
    if (error) {
      addToast({ title: error.message, type: 'error', variant: 'compact' })
      return
    }
    setLeads((current) =>
      current.map((item) => (item.id === lead.id ? { ...item, status } : item))
    )
  }, [canEdit])

  const deleteClient = useCallback(async (lead: Lead) => {
    if (!canEdit) return
    const ok = await confirm({
      title: `Delete ${lead.name}?`,
      description: 'This client and their record will be permanently removed.',
      confirmLabel: 'Delete client',
      destructive: true,
    })
    if (!ok) return
    const supabase = createClient()
    const { error } = await supabase.from('leads').delete().eq('id', lead.id)
    if (error) {
      addToast({ title: error.message, type: 'error', variant: 'compact' })
      return
    }
    setLeads((current) => current.filter((item) => item.id !== lead.id))
    setExpandedId(null)
    addToast({ title: 'Client deleted', type: 'success', variant: 'compact' })
  }, [canEdit, confirm])

  const openTranscript = useCallback(async (leadId: string, id: string) => {
    if (!businessId || !can('logs', 'view')) return
    const { data, error } = await createClient().from('chat_logs').select('id, visitor_name, visitor_email, visitor_phone, created_at, messages')
      .eq('business_id', businessId).eq('lead_id', leadId).eq('id', id).maybeSingle()
    if (error || !data) {
      addToast({ title: 'Transcript unavailable', type: 'error', variant: 'compact' })
      return
    }
    setTranscriptLog({ ...data, messages: Array.isArray(data.messages)
      ? data.messages.filter((item: ChatMessage) => item && typeof item.parts === 'string')
      : [] })
  }, [businessId, can])

  /**
   * Bulk status change. One request for the whole selection rather than a
   * loop, so a 30-row change is a single round-trip.
   */
  const bulkUpdateStatus = useCallback(async (rows: Lead[], status: string) => {
    if (!canEdit || rows.length === 0) return
    const ids = rows.map((row) => row.id)
    const supabase = createClient()
    const { error } = await supabase.from('leads').update({ status }).in('id', ids)
    if (error) {
      addToast({ title: error.message, type: 'error', variant: 'compact' })
      return
    }
    setLeads((current) =>
      current.map((item) => (ids.includes(item.id) ? { ...item, status } : item))
    )
    addToast({
      title: `${ids.length} ${ids.length === 1 ? 'client' : 'clients'} set to ${status}`,
      type: 'success',
      variant: 'compact',
    })
  }, [canEdit])

  const bulkDelete = useCallback(async (rows: Lead[]) => {
    if (!canEdit || rows.length === 0) return
    const label = rows.length === 1 ? `${rows[0].name}` : `${rows.length} clients`
    const ok = await confirm({
      title: `Delete ${label}?`,
      description: 'This cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
    })
    if (!ok) return
    const ids = rows.map((row) => row.id)
    const supabase = createClient()
    const { error } = await supabase.from('leads').delete().in('id', ids)
    if (error) {
      addToast({ title: error.message, type: 'error', variant: 'compact' })
      return
    }
    setLeads((current) => current.filter((item) => !ids.includes(item.id)))
    setExpandedId((current) => (current && ids.includes(current) ? null : current))
    addToast({ title: `Deleted ${label}`, type: 'success', variant: 'compact' })
  }, [canEdit, confirm])

  const bulkActions = useMemo<BulkAction<Lead>[]>(() => {
    if (!canEdit) return []
    return [
      {
        id: 'status',
        label: 'Change status',
        icon: Tag,
        submenu: LEAD_STATUSES.map((status) => ({
          id: status,
          label: status.charAt(0).toUpperCase() + status.slice(1),
          onSelect: (rows: Lead[]) => bulkUpdateStatus(rows, status),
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

  const saveProfile = useCallback(async (lead: Lead, fields: Partial<Pick<Lead, 'name' | 'email' | 'phone' | 'notes'>>) => {
    if (!canEdit) return false
    try {
      const response = await fetch('/api/crm/clients/' + lead.id, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...fields, version: lead.version }),
      })
      const payload = await response.json()
      if (!response.ok || !payload.lead) {
        if (response.status === 409 && !payload.reviewId) void fetchLeads()
        throw new Error(payload.error || 'Could not save client details.')
      }
      setLeads((current) => current.map((item) => item.id === lead.id ? { ...item, ...payload.lead } : item))
      setActivityVersion((version) => version + 1)
      return true
    } catch (error) {
      addToast({ title: error instanceof Error ? error.message : 'Could not save client details.', type: 'error', variant: 'compact' })
      return false
    }
  }, [canEdit, fetchLeads])

  const saveField = useCallback((lead: Lead, field: 'name' | 'email' | 'phone', value: string | null) =>
    (lead[field] ?? null) === value ? Promise.resolve(true) : saveProfile(lead, { [field]: value }), [saveProfile])

  const saveNotes = useCallback(async (lead: Lead, raw: string) => {
    const next = raw.trim() || null
    if ((lead.notes ?? null) === next) return
    if (await saveProfile(lead, { notes: next })) {
      addToast({ title: 'Notes saved', type: 'success', variant: 'compact' })
    }
  }, [saveProfile])

  const columns = useMemo(
    () =>
      createColumns({
        canEdit,
        onStatusChange: updateStatus,
        onDelete: deleteClient,
        onViewDetails: toggleExpand,
        onFieldChange: saveField,
        customFields,
        customValues,
        onCustomValueChange: saveCustomValue,
      }),
    [canEdit, updateStatus, deleteClient, toggleExpand, saveField, customFields, customValues, saveCustomValue]
  )

  const renderSubRow = useCallback(
    (lead: Lead) => (
      <Tabs defaultValue="details" className="p-6">
        <TabsList>
          <TabsTrigger value="details">Details</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
        </TabsList>
        <TabsContent value="details" className="mt-4">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_260px]">
            <div className="space-y-1.5">
              <Label htmlFor={`notes-${lead.id}`}>Internal notes</Label>
              <Textarea
                id={`notes-${lead.id}`}
                defaultValue={lead.notes ?? ''}
                disabled={!canEdit}
                placeholder={canEdit ? 'Add context about this client…' : 'No notes yet.'}
                // Tall enough that a typical note is readable without the
                // inner scrollbar the previous 120px box forced.
                className="min-h-[180px] resize-y bg-background leading-relaxed"
                onBlur={(event) => void saveNotes(lead, event.target.value)}
              />
              {canEdit && (
                <p className="text-xs text-muted-foreground">Saved when you click away.</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Assigned to</Label>
              <p className="text-xs text-muted-foreground">This sets the client owner. WhatsApp conversations keep their assignees.</p>
              <OperationalAssignmentSelect
                type="client"
                permission="clients"
                recordId={lead.id}
                value={lead.assigned_to}
                onAssigned={(assigned_to) =>
                  setLeads((current) =>
                    current.map((item) =>
                      item.id === lead.id ? { ...item, assigned_to } : item
                    )
                  )
                }
              />
              <div className="pt-2"><ClientWorkDialog clientId={lead.id} clientName={lead.name} /></div>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="activity" className="mt-4">
          {businessId && <ClientTimeline key={lead.id + ':' + activityVersion} businessId={businessId} leadId={lead.id}
            onTranscript={(id) => void openTranscript(lead.id, id)} />}
        </TabsContent>
      </Tabs>
    ),
    [activityVersion, businessId, canEdit, openTranscript, saveNotes]
  )

  const visibleLeads = useMemo(() => {
    if (!dashboardFilter) return leads
    if (linkedLoadFailed) return []
    return leads.filter((lead) => (
      (!unassignedOnly || !lead.assigned_to) &&
      (!mineOnly || lead.assigned_to === userId) &&
      (filter === 'all' || (filter === 'open' ? OPEN_STAGES.some((stage) => stage === lead.status) : lead.status === filter))
    ))
  }, [dashboardFilter, linkedLoadFailed, leads, unassignedOnly, mineOnly, userId, filter])

  return (
    <div className="space-y-6 animate-in fade-in duration-500 pb-20">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-bold tracking-tight">Clients</h1>
          <p className="text-muted-foreground">
            Monitor and organize your database of potential clients.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isOwner && <Button variant="outline" onClick={() => setReviewsOpen(true)}>Identity reviews</Button>}
          <Button variant="outline" onClick={() => setCustomFieldsOpen(true)} className="gap-2">
            <SlidersHorizontal className="size-4" />
            Custom fields
          </Button>
          {canEdit ? (
            <Button onClick={() => { createAttempt.current = null; reset(); setDialogOpen(true) }} className="gap-2">
              <Plus className="size-4" />
              Add Client
            </Button>
          ) : null}
        </div>
      </div>

      {dashboardFilter && (
        <div className="flex flex-wrap items-center gap-2">
          {linkedStatus && linkedStatus !== 'all' && <span className="rounded-full bg-muted px-3 py-1 text-sm capitalize">{linkedStatus === 'open' ? 'Open leads' : linkedStatus}</span>}
          {(unassignedOnly || mineOnly) && <span className="rounded-full bg-muted px-3 py-1 text-sm">{unassignedOnly ? 'Unassigned' : 'Assigned to me'}</span>}
          <Button variant="ghost" size="sm" onClick={clearDashboardFilters}>Clear dashboard filters</Button>
        </div>
      )}
      {dashboardFilter && linkedLoadFailed && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          Couldn’t load filtered clients.
          <Button size="sm" variant="outline" onClick={() => void fetchLeads().then((loaded) => setLinkedLoadFailed(!loaded))}>Retry</Button>
        </div>
      )}
      <DataTable
        columns={columns}
        data={visibleLeads}
        loading={loading}
        searchKeys={['name', 'email', 'phone']}
        searchPlaceholder="Search name, email, or phone…"
        filterOptions={filter === 'open' ? [...STATUS_OPTIONS, { value: 'open', label: 'Open leads' }] : STATUS_OPTIONS}
        filterValue={filter}
        onFilterChange={setFilter}
        filterLabel="Filter by status"
        columnLabels={{
          name: 'Name',
          email: 'Email',
          phone: 'Phone',
          source: 'Source',
          status: 'Status',
          created_at: 'Added',
        }}
        bulkActions={bulkActions}
        renderSubRow={renderSubRow}
        expandedId={expandedId}
        getRowId={(lead) => lead.id}
        emptyMessage="No clients found."
      />

      <CustomFieldsDialog
        open={customFieldsOpen}
        onOpenChange={(next) => {
          setCustomFieldsOpen(next)
          // Adding or removing a field changes the table's columns.
          if (!next) void fetchCustomFields()
        }}
        canEdit={canEdit}
      />

      <Dialog open={dialogOpen && canEdit} onOpenChange={(open) => !submitting && setDialogOpen(open)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add New Client</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-2">
              <Label>Full name</Label>
              <Input {...register('name')} placeholder="Jane Doe" />
              {errors.name && <p className="text-sm text-destructive">{errors.name.message}</p>}
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Email</Label>
                <Input {...register('email')} type="email" placeholder="jane@example.com" />
              </div>
              <div className="space-y-2">
                <Label>Phone</Label>
                <Input {...register('phone')} placeholder="+1234567890" />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Lead source</Label>
              <Select value={sourceValue || 'direct'} onValueChange={(v) => setValue('source', v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="direct">Direct</SelectItem>
                  <SelectItem value="referral">Referral</SelectItem>
                  <SelectItem value="website">Website</SelectItem>
                  <SelectItem value="social">Social Media</SelectItem>
                  <SelectItem value="ads">Advertisements</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Internal notes</Label>
              <Textarea {...register('notes')} className="min-h-[80px]" placeholder="Brief context about this lead…" />
            </div>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setDialogOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={submitting} className="min-w-[120px] gap-2">
                {submitting ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                Add Client
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {isOwner && <IdentityReviews open={reviewsOpen} onClose={() => setReviewsOpen(false)} clients={leads}
        onResolved={() => { setActivityVersion((value) => value + 1); void fetchLeads() }} />}

      <Dialog open={Boolean(transcriptLog)} onOpenChange={(open) => !open && setTranscriptLog(null)}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>Conversation</DialogTitle>
            {transcriptLog && (
              <DialogDescription>
                {transcriptLog.visitor_name || 'Anonymous visitor'} ·{' '}
                {format(new Date(transcriptLog.created_at), 'MMMM d, yyyy h:mm a')}
              </DialogDescription>
            )}
          </DialogHeader>
          <div className="flex-1 space-y-4 overflow-y-auto rounded-md bg-muted/30 p-4">
            {transcriptLog?.messages?.length ? (
              transcriptLog.messages.map((message, index) => (
                <div
                  key={index}
                  className={cn(
                    'flex items-start gap-3',
                    message.role === 'user' && 'flex-row-reverse'
                  )}
                >
                  <div
                    className={cn(
                      'flex size-8 shrink-0 items-center justify-center rounded-full border',
                      message.role === 'model'
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-background text-muted-foreground'
                    )}
                  >
                    {message.role === 'model' ? <Bot className="size-4" /> : <User className="size-4" />}
                  </div>
                  <div
                    className={cn(
                      'max-w-[80%] rounded-lg border bg-background p-3 text-sm leading-relaxed',
                      message.role === 'user' && 'bg-accent'
                    )}
                  >
                    {message.parts}
                  </div>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">No messages in this conversation.</p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
