'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Plus, Loader2, Calendar, MessageCircle, Trash2, Tag, SlidersHorizontal } from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import { createClient } from '@/lib/supabase/client'
import { format } from 'date-fns'
import { getAccessibleBusiness } from '@/lib/business/access'
import { useModuleAccess } from '@/hooks/use-business-access'
import { OperationalAssignmentSelect } from '@/components/operational-assignment-select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { DataTable, type BulkAction } from '@/components/ui/data-table'
import { CustomFieldsDialog } from './custom-fields-dialog'
import { createColumns, LEAD_STATUSES, type Lead } from './columns'

const leadSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  email: z.string().email('Invalid email').optional().or(z.literal('')),
  phone: z.string().optional(),
  source: z.string().optional(),
  notes: z.string().optional(),
})

type LeadForm = z.infer<typeof leadSchema>

interface Appointment {
  id: string
  lead_name: string
  lead_email: string | null
  date: string
  time: string
  status: string
}

interface ChatLog {
  id: string
  visitor_name: string
  visitor_email: string | null
  visitor_phone: string | null
  created_at: string
  message_count: number
  transcript: string | null
}

const STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  ...LEAD_STATUSES.map((status) => ({
    value: status,
    label: status.charAt(0).toUpperCase() + status.slice(1),
  })),
]

export default function LeadsPage() {
  const { canEdit } = useModuleAccess('clients')
  const [leads, setLeads] = useState<Lead[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('all')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [appointments, setAppointments] = useState<Record<string, Appointment[]>>({})
  const [chatLogs, setChatLogs] = useState<Record<string, ChatLog[]>>({})
  const [customFieldsOpen, setCustomFieldsOpen] = useState(false)
  const [transcriptOpen, setTranscriptOpen] = useState(false)
  const [transcriptContent, setTranscriptContent] = useState<string>('')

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
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    const business = await getAccessibleBusiness(supabase, user, 'id')

    if (!business) {
      setLoading(false)
      return
    }

    let query = supabase
      .from('leads')
      .select('*')
      .eq('business_id', business.id)
      .order('created_at', { ascending: false })

    if (filter !== 'all') {
      query = query.eq('status', filter)
    }

    const { data } = await query
    setLeads(data ?? [])
    setLoading(false)
  }, [filter])

  useEffect(() => {
    fetchLeads()
  }, [fetchLeads])

  const fetchExpandedData = useCallback(async (lead: Lead) => {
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
  }, [])

  const toggleExpand = useCallback((lead: Lead) => {
    setExpandedId((current) => {
      if (current === lead.id) return null
      void fetchExpandedData(lead)
      return lead.id
    })
  }, [fetchExpandedData])

  const onSubmit = async (data: LeadForm) => {
    if (!canEdit) return
    setSubmitting(true)
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    const business = await getAccessibleBusiness(supabase, user, 'id')

    if (!business) return

    await supabase.from('leads').insert({
      business_id: business.id,
      name: data.name,
      email: data.email || null,
      phone: data.phone || null,
      source: data.source || null,
      notes: data.notes || null,
    })

    setDialogOpen(false)
    reset()
    fetchLeads()
    addToast({ title: 'Lead added', type: 'success', variant: 'compact' })
    setSubmitting(false)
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
    if (!canEdit || !window.confirm(`Delete ${lead.name}?`)) return
    const supabase = createClient()
    const { error } = await supabase.from('leads').delete().eq('id', lead.id)
    if (error) {
      addToast({ title: error.message, type: 'error', variant: 'compact' })
      return
    }
    setLeads((current) => current.filter((item) => item.id !== lead.id))
    setExpandedId(null)
    addToast({ title: 'Client deleted', type: 'success', variant: 'compact' })
  }, [canEdit])

  const openTranscript = (transcript: string) => {
    setTranscriptContent(transcript || 'No transcript available')
    setTranscriptOpen(true)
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
    if (!window.confirm(`Delete ${label}? This cannot be undone.`)) return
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
  }, [canEdit])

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

  const columns = useMemo(
    () =>
      createColumns({
        canEdit,
        onStatusChange: updateStatus,
        onDelete: deleteClient,
        onViewDetails: toggleExpand,
      }),
    [canEdit, updateStatus, deleteClient, toggleExpand]
  )

  const renderSubRow = useCallback(
    (lead: Lead) => (
      <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-2">
        <div className="space-y-3">
          <h4 className="flex items-center gap-2 text-sm font-medium">
            <Calendar className="size-4 text-muted-foreground" /> Scheduled activity
          </h4>
          <div className="space-y-2">
            {appointments[lead.id]?.length ? (
              appointments[lead.id].map((appointment) => (
                <div
                  key={appointment.id}
                  className="flex items-center justify-between rounded-md border bg-background p-3"
                >
                  <div className="text-sm">
                    <p className="font-medium">{appointment.date}</p>
                    <p className="text-muted-foreground">{appointment.time}</p>
                  </div>
                  <Badge variant="outline">{appointment.status}</Badge>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">No upcoming viewings.</p>
            )}
          </div>
        </div>

        <div className="space-y-3">
          <h4 className="flex items-center gap-2 text-sm font-medium">
            <MessageCircle className="size-4 text-muted-foreground" /> Interaction history
          </h4>
          <div className="space-y-2">
            {chatLogs[lead.id]?.length ? (
              chatLogs[lead.id].map((log) => (
                <div
                  key={log.id}
                  className="flex items-center justify-between rounded-md border bg-background p-3"
                >
                  <div className="text-sm">
                    <p className="font-medium">{log.message_count} messages</p>
                    <p className="text-muted-foreground">
                      {format(new Date(log.created_at), 'MMM d, yyyy')}
                    </p>
                  </div>
                  <Button
                    variant="link"
                    size="sm"
                    onClick={() => openTranscript(log.transcript || '')}
                    className="h-auto p-0"
                  >
                    View transcript
                  </Button>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">No recorded chat sessions.</p>
            )}
          </div>

          <div className="space-y-2 border-t pt-4">
            <Label>Assignment</Label>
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
      </div>
    ),
    [appointments, chatLogs]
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
        onOpenChange={setCustomFieldsOpen}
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

      <Dialog open={transcriptOpen} onOpenChange={setTranscriptOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[80vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>Interaction Transcript</DialogTitle>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto rounded-md bg-muted/30 p-3 text-sm leading-relaxed whitespace-pre-wrap">
            {transcriptContent}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
