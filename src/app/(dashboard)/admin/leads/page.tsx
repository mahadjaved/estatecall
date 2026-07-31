'use client'

import { useState, useEffect, useCallback, Fragment } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Plus,
  Users,
  X,
  Loader2,
  Mail,
  Phone,
  ArrowUpDown,
  ChevronRight,
  Search,
  MessageCircle,
  Calendar,
} from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import { createClient } from '@/lib/supabase/client'
import { format } from 'date-fns'
import { cn } from '@/lib/utils'
import { SelectMenu } from '@/components/ui/select-menu'
import { getAccessibleBusiness } from '@/lib/business/access'
import { useModuleAccess } from '@/hooks/use-business-access'
import { OperationalAssignmentSelect } from '@/components/operational-assignment-select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

const leadSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  email: z.string().email('Invalid email').optional().or(z.literal('')),
  phone: z.string().optional(),
  source: z.string().optional(),
  notes: z.string().optional(),
})

type LeadForm = z.infer<typeof leadSchema>

interface Lead {
  id: string
  name: string
  email: string | null
  phone: string | null
  source: string | null
  status: string
  notes: string | null
  assigned_to?: string | null
  created_at: string
}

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

const statusColors: Record<string, string> = {
  active: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400',
  contacted: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
  qualified: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400',
  converted: 'bg-emerald-500 text-white',
  lost: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
  new: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
}

const statuses = ['all', 'new', 'active', 'contacted', 'qualified', 'converted', 'lost']

export default function LeadsPage() {
  const { canEdit } = useModuleAccess('clients')
  const [leads, setLeads] = useState<Lead[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc')
  const [appointments, setAppointments] = useState<Record<string, Appointment[]>>({})
  const [chatLogs, setChatLogs] = useState<Record<string, ChatLog[]>>({})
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
      .order('created_at', { ascending: sortOrder === 'asc' })

    if (filter !== 'all') {
      query = query.eq('status', filter)
    }

    const { data } = await query
    setLeads(data ?? [])
    setLoading(false)
  }, [filter, sortOrder])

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

  const toggleExpand = (id: string, lead: Lead) => {
    if (expandedId === id) {
      setExpandedId(null)
    } else {
      setExpandedId(id)
      fetchExpandedData(lead)
    }
  }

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

  const updateStatus = async (id: string, status: string) => {
    if (!canEdit) return
    const supabase = createClient()
    await supabase.from('leads').update({ status }).eq('id', id)
    fetchLeads()
  }

  const deleteClient = async (lead: Lead) => {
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
  }

  const openTranscript = (transcript: string) => {
    setTranscriptContent(transcript || 'No transcript available')
    setTranscriptOpen(true)
  }

  const filteredLeads = leads.filter(l =>
    l.name.toLowerCase().includes(search.toLowerCase()) ||
    l.email?.toLowerCase().includes(search.toLowerCase()) ||
    l.phone?.includes(search)
  )

  return (
    <div className="space-y-8 animate-in fade-in duration-500 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-bold tracking-tight">Clients</h1>
          <p className="text-muted-foreground">Monitor and organize your database of potential clients.</p>
        </div>
        {canEdit ? (
          <Button onClick={() => { reset(); setDialogOpen(true) }} className="h-11 px-6 shadow-sm gap-2">
            <Plus className="w-5 h-5" />
            Add Client
          </Button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        <div className="lg:col-span-1 space-y-6">
          <Card className="shadow-sm">
            <CardContent className="p-4 space-y-6">
              <div className="space-y-2">
                <Label className="text-[10px] font-bold uppercase tracking-widest">Search</Label>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    className="pl-9 h-9 text-xs"
                    placeholder="Name, email, phone..."
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-[10px] font-bold uppercase tracking-widest">Status Filter</Label>
                <div className="flex flex-col gap-1">
                  {statuses.map(s => (
                    <Button
                      key={s}
                      variant={filter === s ? "default" : "ghost"}
                      size="sm"
                      onClick={() => setFilter(s)}
                      className={cn(
                        "justify-between text-xs font-medium capitalize",
                        filter !== s && "text-muted-foreground"
                      )}
                    >
                      {s}
                      {filter === s && <span>{filteredLeads.length}</span>}
                    </Button>
                  ))}
                </div>
              </div>

              <Separator />
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')}
                className="w-full justify-between text-[10px] font-bold uppercase tracking-widest text-muted-foreground"
              >
                <span>Sort: {sortOrder === 'desc' ? 'Newest' : 'Oldest'}</span>
                <ArrowUpDown className="w-3 h-3" />
              </Button>
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-3 space-y-4">
          {loading ? (
            <div className="space-y-3">
              {[1,2,3,4].map(i => <div key={i} className="h-16 bg-muted animate-pulse rounded-xl" />)}
            </div>
          ) : filteredLeads.length === 0 ? (
            <Card className="border-dashed">
              <CardContent className="py-24 text-center">
                <Users className="w-12 h-12 text-muted/20 mx-auto mb-4" />
                <p className="text-muted-foreground font-medium">No clients found matching your criteria.</p>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {filteredLeads.map((lead) => (
                <Card key={lead.id} className="overflow-hidden shadow-sm hover:shadow-md transition-shadow">
                  <div
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer"
                    onClick={() => toggleExpand(lead.id, lead)}
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center text-muted-foreground font-bold">
                        {lead.name[0]}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold truncate">{lead.name}</h3>
                        <div className="flex items-center gap-3 mt-1">
                          {lead.email && <span className="text-[10px] text-muted-foreground flex items-center gap-1"><Mail className="w-2.5 h-2.5" /> {lead.email}</span>}
                          {lead.phone && <span className="text-[10px] text-muted-foreground flex items-center gap-1"><Phone className="w-2.5 h-2.5" /> {lead.phone}</span>}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-4 shrink-0">
                      <div className="text-right hidden sm:block">
                        <Badge className={cn("text-[10px] uppercase tracking-tighter", statusColors[lead.status])}>
                          {lead.status}
                        </Badge>
                        <p className="text-[9px] text-muted-foreground mt-1 font-mono uppercase">Added {format(new Date(lead.created_at), 'MMM d, yyyy')}</p>
                      </div>
                      <div className={cn("transition-transform duration-200", expandedId === lead.id && "rotate-90")}>
                        <ChevronRight className="w-4 h-4 text-muted-foreground" />
                      </div>
                    </div>
                  </div>

                  <AnimatePresence>
                    {expandedId === lead.id && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className="border-t bg-muted/10 overflow-hidden"
                      >
                        <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-8">
                          <div className="space-y-4">
                            <h4 className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-2">
                              <Calendar className="w-3 h-3" /> Scheduled Activity
                            </h4>
                            <div className="space-y-2">
                              {appointments[lead.id]?.length ? appointments[lead.id].map(a => (
                                <Card key={a.id} className="p-3 text-xs flex justify-between items-center shadow-sm">
                                  <div>
                                    <p className="font-bold">{a.date}</p>
                                    <p className="text-muted-foreground">{a.time}</p>
                                  </div>
                                  <Badge variant="outline" className="text-[9px] uppercase">{a.status}</Badge>
                                </Card>
                              )) : <p className="text-xs text-muted-foreground italic">No upcoming viewings.</p>}
                            </div>
                          </div>

                          <div className="space-y-4">
                            <h4 className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-2">
                              <MessageCircle className="w-3 h-3" /> Interaction History
                            </h4>
                            <div className="space-y-2">
                              {chatLogs[lead.id]?.length ? chatLogs[lead.id].map(log => (
                                <Card key={log.id} className="p-3 text-xs flex justify-between items-center shadow-sm">
                                  <div>
                                    <p className="font-bold">{log.message_count} messages</p>
                                    <p className="text-muted-foreground">{format(new Date(log.created_at), 'MMM d, yyyy')}</p>
                                  </div>
                                  <Button variant="link" size="sm" onClick={() => openTranscript(log.transcript || "")} className="h-auto p-0 text-[10px] uppercase font-bold">
                                    View Transcript
                                  </Button>
                                </Card>
                              )) : <p className="text-xs text-muted-foreground italic">No recorded chat sessions.</p>}
                            </div>

                            <div className="pt-4 border-t space-y-3">
                              <Label className="text-[10px] font-bold uppercase tracking-widest">Administrative Actions</Label>
                              <div className="flex flex-wrap items-center gap-2">
                                <OperationalAssignmentSelect
                                  type="client"
                                  permission="clients"
                                  recordId={lead.id}
                                  value={lead.assigned_to}
                                  onAssigned={(assigned_to) => setLeads((current) => current.map((item) => item.id === lead.id ? { ...item, assigned_to } : item))}
                                />
                                <SelectMenu
                                  size="sm"
                                  disabled={!canEdit}
                                  className="flex-1"
                                  aria-label={`Update status for ${lead.name}`}
                                  value={lead.status}
                                  onChange={(v) => updateStatus(lead.id, v)}
                                  options={statuses
                                    .filter((s) => s !== 'all')
                                    .map((s) => ({ value: s, label: s.charAt(0).toUpperCase() + s.slice(1) }))}
                                />
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button variant="ghost" size="icon" onClick={() => void deleteClient(lead)} disabled={!canEdit} className="text-destructive hover:bg-destructive/10">
                                      <X className="w-4 h-4" />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent>Delete Client</TooltipContent>
                                </Tooltip>
                              </div>
                            </div>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>

      <Dialog open={dialogOpen && canEdit} onOpenChange={(open) => !submitting && setDialogOpen(open)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add New Client</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-1">
              <Label className="text-xs font-bold uppercase">Full Name</Label>
              <Input {...register('name')} placeholder="Jane Doe" />
              {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <Label className="text-xs font-bold uppercase">Email</Label>
                <Input {...register('email')} type="email" placeholder="jane@example.com" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-bold uppercase">Phone</Label>
                <Input {...register('phone')} placeholder="+1234567890" />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-bold uppercase">Lead Source</Label>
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
            <div className="space-y-1">
              <Label className="text-xs font-bold uppercase">Internal Notes</Label>
              <Textarea {...register('notes')} className="min-h-[80px]" placeholder="Brief context about this lead..." />
            </div>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setDialogOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={submitting} className="min-w-[120px] gap-2">
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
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
          <div className="flex-1 overflow-y-auto p-2 text-sm font-mono leading-relaxed bg-muted/20 rounded-md whitespace-pre-wrap">
            {transcriptContent}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
