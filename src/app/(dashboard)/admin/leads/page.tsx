'use client'

import { LoadingRows } from '@/components/dashboard-skeleton'
import { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Plus, Loader2, Calendar, MessageCircle, Trash2, Tag, SlidersHorizontal, Bot, User } from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import { createClient } from '@/lib/supabase/client'
import { format } from 'date-fns'
import { cn } from '@/lib/utils'
import { requireWrittenRow } from '@/lib/crm/write-result'
import { getAccessibleBusiness } from '@/lib/business/access'
import { useModuleAccess } from '@/hooks/use-business-access'
import { OperationalAssignmentSelect } from '@/components/operational-assignment-select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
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

/**
 * These two mirror the real table columns.
 *
 * They previously described fields that do not exist — `date`/`time` on
 * appointments (the column is a single `scheduled_at` timestamptz) and
 * `transcript`/`message_count` on chat logs (the column is a `messages`
 * JSONB array). Both compiled fine and both silently rendered blank: the
 * viewing rows showed only a status, and "View transcript" opened an empty
 * dialog.
 */
interface Appointment {
  id: string
  lead_name: string
  lead_email: string | null
  scheduled_at: string
  status: string
  notes: string | null
}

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

/** Chat logs store a JSONB array; guard against a malformed row. */
function messageCount(log: ChatLog) {
  return Array.isArray(log.messages) ? log.messages.length : 0
}

const STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  ...LEAD_STATUSES.map((status) => ({
    value: status,
    label: status.charAt(0).toUpperCase() + status.slice(1),
  })),
]

export default function LeadsPage() {
  const confirm = useConfirm()
  const { canEdit } = useModuleAccess('clients')
  const [leads, setLeads] = useState<Lead[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('all')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const submitPending = useRef(false)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const expandedRequests = useRef(new Set<string>())
  const [loadingDetails, setLoadingDetails] = useState<string[]>([])
  const [appointments, setAppointments] = useState<Record<string, Appointment[]>>({})
  const [chatLogs, setChatLogs] = useState<Record<string, ChatLog[]>>({})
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

  const fetchLeads = useCallback(async () => {
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return false

      const business = await getAccessibleBusiness(supabase, user, 'id')

      if (!business) {
        return false
      }

      let query = supabase
        .from('leads')
        .select('*')
        .eq('business_id', business.id)
        .order('created_at', { ascending: false })

      if (filter !== 'all') {
        query = query.eq('status', filter)
      }

      const { data, error } = await query
      if (error) return false
      setLeads(data ?? [])
      return true
    } catch {
      return false
    } finally {
      setLoading(false)
    }
  }, [filter])

  useEffect(() => {
    fetchLeads()
  }, [fetchLeads])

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

  const fetchExpandedData = useCallback(async (lead: Lead) => {
    if (expandedRequests.current.has(lead.id)) return
    expandedRequests.current.add(lead.id)
    setLoadingDetails((ids) => [...ids, lead.id])
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      const business = await getAccessibleBusiness(supabase, user, 'id')

      if (!business) return

      const apptFilters: string[] = []
      if (lead.name) apptFilters.push(`lead_name.ilike.%${lead.name}%`)
      if (lead.email) apptFilters.push(`lead_email.ilike.%${lead.email}%`)

      if (apptFilters.length > 0) {
        const { data: apptData } = await supabase
          .from('appointments')
          .select('*')
          .eq('business_id', business.id)
          .or(apptFilters.join(','))
          .order('scheduled_at', { ascending: false })
        setAppointments(prev => ({ ...prev, [lead.id]: apptData ?? [] }))
      }

      const chatFilters: string[] = []
      if (lead.name) chatFilters.push(`visitor_name.ilike.%${lead.name}%`)
      if (lead.email) chatFilters.push(`visitor_email.ilike.%${lead.email}%`)
      if (lead.phone) chatFilters.push(`visitor_phone.ilike.%${lead.phone}%`)

      if (chatFilters.length > 0) {
        const { data: chatData } = await supabase
          .from('chat_logs')
          .select('*')
          .eq('business_id', business.id)
          .or(chatFilters.join(','))
        setChatLogs(prev => ({ ...prev, [lead.id]: chatData ?? [] }))
      }
    } catch {
      addToast({ title: 'Could not load client activity', type: 'error', variant: 'compact' })
    } finally {
      expandedRequests.current.delete(lead.id)
      setLoadingDetails((ids) => ids.filter((id) => id !== lead.id))
    }
  }, [])

  const toggleExpand = useCallback((lead: Lead) => {
    if (expandedId === lead.id) {
      setExpandedId(null)
      return
    }
    setExpandedId(lead.id)
    void fetchExpandedData(lead)
  }, [expandedId, fetchExpandedData])

  const onSubmit = async (data: LeadForm) => {
    if (!canEdit || submitPending.current) return
    submitPending.current = true
    setSubmitting(true)

    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('Sign in again to continue.')

      const business = await getAccessibleBusiness(supabase, user, 'id')
      if (!business) throw new Error('No accessible agency was found.')

      const name = data.name.trim()
      if (!name) throw new Error('Enter a client name.')

      requireWrittenRow(await supabase.from('leads').insert({
        business_id: business.id,
        name,
        email: data.email?.trim() || null,
        phone: data.phone?.trim() || null,
        source: data.source?.trim() || null,
        notes: data.notes?.trim() || null,
      }).select('id').maybeSingle(), 'Could not confirm the save. Check the list before retrying.')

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

  const openTranscript = (log: ChatLog) => {
    setTranscriptLog(log)
  }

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

  /**
   * Inline edit of a built-in column (name / email / phone).
   *
   * Optimistic: the row updates immediately and rolls back if the write fails,
   * so the cell never sits waiting on the network.
   */
  const saveField = useCallback(
    async (lead: Lead, field: 'name' | 'email' | 'phone', value: string | null) => {
      if (!canEdit) return false
      const previous = lead[field] ?? null
      if (previous === value) return true

      setLeads((current) =>
        current.map((item) => (item.id === lead.id ? { ...item, [field]: value } : item))
      )

      const supabase = createClient()
      const { error } = await supabase.from('leads').update({ [field]: value }).eq('id', lead.id)
      if (error) {
        setLeads((current) =>
          current.map((item) => (item.id === lead.id ? { ...item, [field]: previous } : item))
        )
        addToast({ title: error.message, type: 'error', variant: 'compact' })
        return false
      }
      return true
    },
    [canEdit]
  )

  /** Persist the internal note. No-ops when nothing actually changed. */
  const saveNotes = useCallback(
    async (lead: Lead, raw: string) => {
      if (!canEdit) return
      const next = raw.trim() === '' ? null : raw
      if ((lead.notes ?? null) === next) return

      const supabase = createClient()
      const { error } = await supabase.from('leads').update({ notes: next }).eq('id', lead.id)
      if (error) {
        addToast({ title: error.message, type: 'error', variant: 'compact' })
        return
      }
      setLeads((current) =>
        current.map((item) => (item.id === lead.id ? { ...item, notes: next } : item))
      )
      addToast({ title: 'Notes saved', type: 'success', variant: 'compact' })
    },
    [canEdit]
  )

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

  /**
   * Expanded row.
   *
   * Rebuilt on shadcn Tabs so the three concerns (details, activity, chat) each
   * get room instead of being crammed into one two-column slab. Notes were
   * captured by the Add Client form but never displayed anywhere — they are
   * now the first thing in Details, and editable in place.
   */
  const renderSubRow = useCallback(
    (lead: Lead) => (
      <Tabs defaultValue="details" className="p-6">
        {/* Counts inline rather than in badges: a pill around a single digit
            drew more attention than the number deserved. */}
        <TabsList>
          <TabsTrigger value="details">Details</TabsTrigger>
          <TabsTrigger value="activity">
            Viewings
            {appointments[lead.id]?.length ? (
              <span className="ml-1.5 text-muted-foreground">
                {appointments[lead.id].length}
              </span>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="chats">
            Chats
            {chatLogs[lead.id]?.length ? (
              <span className="ml-1.5 text-muted-foreground">{chatLogs[lead.id].length}</span>
            ) : null}
          </TabsTrigger>
        </TabsList>

        {/* Details deliberately does NOT repeat email / phone / source / added
            / custom fields — every one of those is already a column on the row
            the user just expanded, and duplicating them was the bulk of the
            noise here. This tab carries only what the row cannot show: the
            free-text note, and who owns the client. */}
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
            </div>
          </div>
        </TabsContent>

        <TabsContent value="activity" className="mt-4 space-y-2">
          {loadingDetails.includes(lead.id) ? (
            <LoadingRows label="Loading viewings…" count={3} />
          ) : appointments[lead.id]?.length ? (
            appointments[lead.id].map((appointment) => (
              <div
                key={appointment.id}
                className="flex items-center justify-between rounded-md border bg-background p-3"
              >
                <div className="min-w-0 text-sm">
                  <p className="font-medium">
                    {format(new Date(appointment.scheduled_at), 'EEEE, MMM d, yyyy')}
                  </p>
                  <p className="text-muted-foreground">
                    {format(new Date(appointment.scheduled_at), 'h:mm a')}
                  </p>
                  {appointment.notes && (
                    <p className="mt-1 truncate text-muted-foreground">{appointment.notes}</p>
                  )}
                </div>
                <Badge variant="outline" className="shrink-0 capitalize">
                  {appointment.status}
                </Badge>
              </div>
            ))
          ) : (
            <p className="text-sm text-muted-foreground">No upcoming viewings.</p>
          )}
        </TabsContent>

        <TabsContent value="chats" className="mt-4 space-y-2">
          {loadingDetails.includes(lead.id) ? (
            <LoadingRows label="Loading chats…" count={3} />
          ) : chatLogs[lead.id]?.length ? (
            chatLogs[lead.id].map((log) => (
              <div
                key={log.id}
                className="flex items-center justify-between rounded-md border bg-background p-3"
              >
                <div className="text-sm">
                  <p className="font-medium">
                    {messageCount(log)} {messageCount(log) === 1 ? 'message' : 'messages'}
                  </p>
                  <p className="text-muted-foreground">
                    {format(new Date(log.created_at), 'MMM d, yyyy')}
                  </p>
                </div>
                <Button
                  variant="link"
                  size="sm"
                  onClick={() => openTranscript(log)}
                  className="h-auto p-0"
                >
                  View transcript
                </Button>
              </div>
            ))
          ) : (
            <p className="text-sm text-muted-foreground">No recorded chat sessions.</p>
          )}
        </TabsContent>
      </Tabs>
    ),
    [appointments, loadingDetails, chatLogs, canEdit, saveNotes]
  )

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
          <Button variant="outline" onClick={() => setCustomFieldsOpen(true)} className="gap-2">
            <SlidersHorizontal className="size-4" />
            Custom fields
          </Button>
          {canEdit ? (
            <Button onClick={() => { reset(); setDialogOpen(true) }} className="gap-2">
              <Plus className="size-4" />
              Add Client
            </Button>
          ) : null}
        </div>
      </div>

      <DataTable
        columns={columns}
        data={leads}
        loading={loading}
        searchKeys={['name', 'email', 'phone']}
        searchPlaceholder="Search name, email, or phone…"
        filterOptions={STATUS_OPTIONS}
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
