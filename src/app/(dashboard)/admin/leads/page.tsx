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
  Filter,
  Mail,
  Phone,
  Globe,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  ExternalLink,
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
    formState: { errors },
  } = useForm<LeadForm>({
    resolver: zodResolver(leadSchema),
  })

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
          <button
            onClick={() => { reset(); setDialogOpen(true) }}
            className="btn-primary h-11 px-6 shadow-sm"
          >
            <Plus className="w-5 h-5 mr-2" />
            Add Client
          </button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
         {/* Sidebar / Filters */}
         <div className="lg:col-span-1 space-y-6">
            <div className="bg-card border rounded-xl p-4 shadow-sm space-y-6">
               <div className="space-y-2">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Search</label>
                  <div className="relative">
                     <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                     <input
                       className="input-field pl-9 h-9 text-xs"
                       placeholder="Name, email, phone..."
                       value={search}
                       onChange={e => setSearch(e.target.value)}
                     />
                  </div>
               </div>

               <div className="space-y-2">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Status Filter</label>
                  <div className="flex flex-col gap-1">
                     {statuses.map(s => (
                       <button
                         key={s}
                         onClick={() => setFilter(s)}
                         className={cn(
                           "text-left px-3 py-2 rounded-lg text-xs font-medium transition-all capitalize",
                           filter === s ? "bg-primary text-primary-foreground shadow-sm" : "hover:bg-muted text-muted-foreground"
                         )}
                       >
                         {s}
                         {filter === s && <span className="float-right">{filteredLeads.length}</span>}
                       </button>
                     ))}
                  </div>
               </div>

               <div className="pt-4 border-t">
                  <button
                     onClick={() => setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')}
                     className="w-full flex items-center justify-between text-[10px] font-bold uppercase tracking-widest text-muted-foreground hover:text-foreground transition-colors"
                  >
                     <span>Sort: {sortOrder === 'desc' ? 'Newest' : 'Oldest'}</span>
                     <ArrowUpDown className="w-3 h-3" />
                  </button>
               </div>
            </div>
         </div>

         {/* Main Content */}
         <div className="lg:col-span-3 space-y-4">
            {loading ? (
              <div className="space-y-3">
                 {[1,2,3,4].map(i => <div key={i} className="h-16 bg-muted animate-pulse rounded-xl" />)}
              </div>
            ) : filteredLeads.length === 0 ? (
              <div className="bg-card border border-dashed rounded-2xl py-24 text-center">
                 <Users className="w-12 h-12 text-muted/20 mx-auto mb-4" />
                 <p className="text-muted-foreground font-medium">No clients found matching your criteria.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredLeads.map((lead) => (
                  <div key={lead.id} className="bg-card border rounded-xl overflow-hidden shadow-sm hover:shadow-md transition-shadow">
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
                             <span className={cn("text-[10px] font-bold px-2 py-0.5 rounded-full border uppercase tracking-tighter", statusColors[lead.status])}>
                                {lead.status}
                             </span>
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
                               {/* Left: Activity */}
                               <div className="space-y-4">
                                  <h4 className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-2">
                                     <Calendar className="w-3 h-3" /> Scheduled Activity
                                  </h4>
                                  <div className="space-y-2">
                                     {appointments[lead.id]?.length ? appointments[lead.id].map(a => (
                                       <div key={a.id} className="bg-card border rounded-lg p-3 text-xs flex justify-between items-center shadow-sm">
                                          <div>
                                             <p className="font-bold">{a.date}</p>
                                             <p className="text-muted-foreground">{a.time}</p>
                                          </div>
                                          <span className="text-[9px] bg-muted px-1.5 py-0.5 rounded font-bold uppercase">{a.status}</span>
                                       </div>
                                     )) : <p className="text-xs text-muted-foreground italic">No upcoming viewings.</p>}
                                  </div>
                               </div>

                               {/* Right: History & Actions */}
                               <div className="space-y-4">
                                  <h4 className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-2">
                                     <MessageCircle className="w-3 h-3" /> Interaction History
                                  </h4>
                                  <div className="space-y-2">
                                     {chatLogs[lead.id]?.length ? chatLogs[lead.id].map(log => (
                                       <div key={log.id} className="bg-card border rounded-lg p-3 text-xs flex justify-between items-center shadow-sm">
                                          <div>
                                             <p className="font-bold">{log.message_count} messages</p>
                                             <p className="text-muted-foreground">{format(new Date(log.created_at), 'MMM d, yyyy')}</p>
                                          </div>
                                          <button
                                            onClick={() => openTranscript(log.transcript || "")}
                                            className="text-primary hover:underline font-bold text-[10px] uppercase"
                                          >
                                            View Transcript
                                          </button>
                                       </div>
                                     )) : <p className="text-xs text-muted-foreground italic">No recorded chat sessions.</p>}
                                  </div>

                                  <div className="pt-4 border-t space-y-3">
                                     <label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Administrative Actions</label>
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
                                        <button onClick={() => void deleteClient(lead)} disabled={!canEdit} className="p-2 text-destructive hover:bg-destructive/10 rounded transition-colors disabled:opacity-40" title="Delete Client">
                                           <X className="w-4 h-4" />
                                        </button>
                                     </div>
                                  </div>
                               </div>
                            </div>
                         </motion.div>
                       )}
                    </AnimatePresence>
                  </div>
                ))}
              </div>
            )}
         </div>
      </div>

      {/* New Client Modal */}
      <AnimatePresence>
        {canEdit && dialogOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={() => !submitting && setDialogOpen(false)}>
             <motion.div
               initial={{ opacity: 0, scale: 0.95 }}
               animate={{ opacity: 1, scale: 1 }}
               exit={{ opacity: 0, scale: 0.95 }}
               className="bg-card border rounded-2xl shadow-2xl w-full max-w-md overflow-hidden"
               onClick={e => e.stopPropagation()}
             >
                <div className="p-6 border-b bg-muted/20 flex items-center justify-between">
                   <h3 className="font-bold">Add New Client</h3>
                   <button onClick={() => setDialogOpen(false)}><X className="w-5 h-5" /></button>
                </div>
                <form onSubmit={handleSubmit(onSubmit)} className="p-6 space-y-4">
                   <div className="space-y-1">
                      <label className="text-xs font-bold text-muted-foreground uppercase">Full Name</label>
                      <input {...register('name')} className="input-field" placeholder="Jane Doe" />
                      {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
                   </div>
                   <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-1">
                         <label className="text-xs font-bold text-muted-foreground uppercase">Email</label>
                         <input {...register('email')} className="input-field" type="email" placeholder="jane@example.com" />
                      </div>
                      <div className="space-y-1">
                         <label className="text-xs font-bold text-muted-foreground uppercase">Phone</label>
                         <input {...register('phone')} className="input-field" placeholder="+1234567890" />
                      </div>
                   </div>
                   <div className="space-y-1">
                      <label className="text-xs font-bold text-muted-foreground uppercase">Lead Source</label>
                      <select {...register('source')} className="input-field">
                         <option value="direct">Direct</option>
                         <option value="referral">Referral</option>
                         <option value="website">Website</option>
                         <option value="social">Social Media</option>
                         <option value="ads">Advertisements</option>
                      </select>
                   </div>
                   <div className="space-y-1">
                      <label className="text-xs font-bold text-muted-foreground uppercase">Internal Notes</label>
                      <textarea {...register('notes')} className="input-field min-h-[80px]" placeholder="Brief context about this lead..." />
                   </div>
                   <div className="pt-4 flex justify-end gap-3">
                      <button type="button" onClick={() => setDialogOpen(false)} className="btn-secondary">Cancel</button>
                      <button type="submit" disabled={submitting} className="btn-primary min-w-[120px]">
                         {submitting ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Plus className="w-4 h-4 mr-2" />}
                         Add Client
                      </button>
                   </div>
                </form>
             </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Transcript Modal */}
      <AnimatePresence>
        {transcriptOpen && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setTranscriptOpen(false)}>
             <motion.div
               initial={{ opacity: 0, y: 20 }}
               animate={{ opacity: 1, y: 0 }}
               className="bg-card border rounded-2xl shadow-2xl w-full max-w-2xl max-h-[80vh] flex flex-col overflow-hidden"
               onClick={e => e.stopPropagation()}
             >
                <div className="p-4 border-b flex items-center justify-between">
                   <h3 className="font-bold">Interaction Transcript</h3>
                   <button onClick={() => setTranscriptOpen(false)}><X className="w-5 h-5" /></button>
                </div>
                <div className="flex-1 overflow-y-auto p-6 text-sm font-mono leading-relaxed bg-muted/20">
                   {transcriptContent}
                </div>
             </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  )
}
