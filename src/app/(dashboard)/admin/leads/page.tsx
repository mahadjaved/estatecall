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
} from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import { createClient } from '@/lib/supabase/client'
import { format } from 'date-fns'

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
  active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  contacted: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  qualified: 'bg-violet-50 text-violet-700 border-violet-200',
  converted: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  lost: 'bg-red-50 text-red-600 border-red-200',
  new: 'bg-amber-50 text-amber-700 border-amber-200',
}

const statuses = ['all', 'new', 'active', 'contacted', 'qualified', 'converted', 'lost']

export default function LeadsPage() {
  const [leads, setLeads] = useState<Lead[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('all')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc')
  const [appointments, setAppointments] = useState<Record<string, Appointment[]>>({})
  const [chatLogs, setChatLogs] = useState<Record<string, ChatLog[]>>({})
  const [transcriptOpen, setTranscriptOpen] = useState<string | null>(null)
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

    const { data: business } = await supabase
      .from('businesses')
      .select('id')
      .eq('user_id', user.id)
      .single()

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

    const { data: business } = await supabase
      .from('businesses')
      .select('id')
      .eq('user_id', user.id)
      .single()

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
    } else {
      setAppointments(prev => ({ ...prev, [lead.id]: [] }))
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
    } else {
      setChatLogs(prev => ({ ...prev, [lead.id]: [] }))
    }
  }, [])

  const toggleExpand = useCallback((id: string, lead: Lead) => {
    if (expandedId === id) {
      setExpandedId(null)
    } else {
      setExpandedId(id)
      fetchExpandedData(lead)
    }
  }, [expandedId, fetchExpandedData])

  const onSubmit = async (data: LeadForm) => {
    setSubmitting(true)
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    const { data: business } = await supabase
      .from('businesses')
      .select('id')
      .eq('user_id', user.id)
      .single()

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
    addToast({ title: 'Client added', type: 'success', variant: 'full' })
    setSubmitting(false)
  }

  const updateStatus = async (id: string, status: string) => {
    const supabase = createClient()
    await supabase.from('leads').update({ status }).eq('id', id)
    fetchLeads()
    addToast({ title: 'Status updated', type: 'success', variant: 'compact' })
  }

  const openTranscript = (transcript: string) => {
    setTranscriptContent(transcript || 'No transcript available')
    setTranscriptOpen('view')
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>Clients</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-3)' }}>
            Manage your real estate clients ({leads.length})
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative">
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as 'desc' | 'asc')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium border bg-white cursor-pointer appearance-none pr-8"
              style={{ borderColor: 'var(--border)', color: 'var(--text-2)' }}
            >
              <option value="desc">Newest First</option>
              <option value="asc">Oldest First</option>
            </select>
            <ArrowUpDown className="w-3.5 h-3.5 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--text-3)' }} />
          </div>
          <button onClick={() => { reset({ name: '', email: '', phone: '', source: '', notes: '' }); setDialogOpen(true) }} className="btn-primary">
            <Plus className="w-4 h-4" />
            New Client
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <Filter className="w-4 h-4" style={{ color: 'var(--text-3)' }} />
        {statuses.map((s) => (
          <button
            key={s}
            onClick={() => setFilter(s)}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-medium transition-all ${
              filter === s
                ? 'text-white'
                : 'hover:bg-[var(--bg-raised)]'
            }`}
            style={filter === s ? { background: 'var(--teal-700)' } : { color: 'var(--text-3)' }}
          >
            {s.charAt(0).toUpperCase() + s.slice(1)}
          </button>
        ))}
      </div>

      <div className="card-surface overflow-hidden">
        <table className="w-full">
          <thead>
            <tr className="border-b" style={{ borderColor: 'var(--border)' }}>
              <th className="w-10 px-5 py-3" />
              <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Lead</th>
              <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Contact</th>
              <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Source</th>
              <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Status</th>
              <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Added</th>
              <th className="text-right px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <tr key={i} className="border-b last:border-0" style={{ borderColor: 'var(--border)' }}>
                  <td className="px-5 py-3"><div className="w-4 h-4 rounded shimmer-bg" /></td>
                  <td className="px-5 py-3"><div className="w-28 h-4 rounded shimmer-bg" /></td>
                  <td className="px-5 py-3"><div className="w-36 h-4 rounded shimmer-bg" /></td>
                  <td className="px-5 py-3"><div className="w-16 h-4 rounded shimmer-bg" /></td>
                  <td className="px-5 py-3"><div className="w-16 h-5 rounded shimmer-bg" /></td>
                  <td className="px-5 py-3"><div className="w-20 h-4 rounded shimmer-bg" /></td>
                  <td className="px-5 py-3"><div className="w-8 h-4 rounded shimmer-bg ml-auto" /></td>
                </tr>
              ))
            ) : leads.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-5 py-12 text-center">
                  <Users className="w-10 h-10 mx-auto mb-3" style={{ color: 'var(--text-4)' }} />
                  <p className="text-[13px] font-medium" style={{ color: 'var(--text-3)' }}>No clients found</p>
                  <p className="text-[12px] mt-1" style={{ color: 'var(--text-4)' }}>Add your first client</p>
                </td>
              </tr>
            ) : (
              leads.map((lead) => (
                <Fragment key={lead.id}>
                  <tr
                    className="border-b last:border-0 hover:bg-[var(--bg-raised)] transition-colors cursor-pointer"
                    style={{ borderColor: 'var(--border)' }}
                    onClick={() => toggleExpand(lead.id, lead)}
                  >
                    <td className="px-5 py-3">
                      {expandedId === lead.id ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                    </td>
                    <td className="px-5 py-3">
                      <div className="text-[13px] font-medium" style={{ color: 'var(--text-1)' }}>{lead.name}</div>
                    </td>
                    <td className="px-5 py-3">
                      <div className="space-y-0.5">
                        {lead.email && (
                          <div className="flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--text-3)' }}>
                            <Mail className="w-3 h-3" />
                            {lead.email}
                          </div>
                        )}
                        {lead.phone && (
                          <div className="flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--text-3)' }}>
                            <Phone className="w-3 h-3" />
                            {lead.phone}
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-3">
                      {lead.source ? (
                        <span className="badge bg-gray-50 text-gray-600 border-gray-200">
                          <Globe className="w-3 h-3" />
                          {lead.source}
                        </span>
                      ) : (
                        <span className="text-[12px]" style={{ color: 'var(--text-4)' }}>—</span>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      <span className={`badge ${statusColors[lead.status] || 'bg-gray-50 text-gray-600 border-gray-200'}`}>
                        {lead.status}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-[13px]" style={{ color: 'var(--text-3)' }}>
                      {format(new Date(lead.created_at), 'MMM d')}
                    </td>
                    <td className="px-5 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                      <select
                        value={lead.status}
                        onChange={(e) => updateStatus(lead.id, e.target.value)}
                        className="text-[12px] px-2 py-1 rounded-lg border bg-white cursor-pointer"
                        style={{ borderColor: 'var(--border)', color: 'var(--text-2)' }}
                      >
                        <option value="new">New</option>
                        <option value="active">Active</option>
                        <option value="contacted">Contacted</option>
                        <option value="qualified">Qualified</option>
                        <option value="converted">Converted</option>
                        <option value="lost">Lost</option>
                      </select>
                    </td>
                  </tr>
                  <tr>
                    <td colSpan={7} className="p-0">
                      <AnimatePresence>
                        {expandedId === lead.id && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.2 }}
                          >
                            <div className="px-5 py-4 border-t" style={{ borderColor: 'var(--border)' }}>
                              <div className="flex gap-4">
                                <div className="flex-1">
                                  <h4 className="text-[12px] font-semibold uppercase mb-2" style={{ color: 'var(--text-2)' }}>Appointments</h4>
                                  {(appointments[lead.id] ?? []).length > 0 ? (
                                    <div className="rounded-lg border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
                                      <table className="w-full text-[12px]">
                                        <thead>
                                          <tr className="border-b" style={{ borderColor: 'var(--border)', background: 'var(--bg-raised)' }}>
                                            <th className="text-left px-3 py-2 font-medium" style={{ color: 'var(--text-3)' }}>Date</th>
                                            <th className="text-left px-3 py-2 font-medium" style={{ color: 'var(--text-3)' }}>Time</th>
                                            <th className="text-left px-3 py-2 font-medium" style={{ color: 'var(--text-3)' }}>Status</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {(appointments[lead.id] ?? []).map((appt) => (
                                            <tr key={appt.id} className="border-b last:border-0" style={{ borderColor: 'var(--border)' }}>
                                              <td className="px-3 py-2" style={{ color: 'var(--text-2)' }}>{appt.date}</td>
                                              <td className="px-3 py-2" style={{ color: 'var(--text-2)' }}>{appt.time}</td>
                                              <td className="px-3 py-2">
                                                <span className={`badge ${statusColors[appt.status] || 'bg-gray-50 text-gray-600 border-gray-200'}`}>
                                                  {appt.status}
                                                </span>
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  ) : (
                                    <p className="text-[12px]" style={{ color: 'var(--text-4)' }}>No appointments found</p>
                                  )}
                                </div>
                                <div className="flex-1">
                                  <h4 className="text-[12px] font-semibold uppercase mb-2" style={{ color: 'var(--text-2)' }}>Chat Logs</h4>
                                  {(chatLogs[lead.id] ?? []).length > 0 ? (
                                    <div className="space-y-2">
                                      {(chatLogs[lead.id] ?? []).map((log) => (
                                        <div key={log.id} className="flex items-center justify-between px-3 py-2 rounded-lg border" style={{ borderColor: 'var(--border)' }}>
                                          <div className="space-y-0.5">
                                            <div className="text-[12px] font-medium" style={{ color: 'var(--text-2)' }}>{log.visitor_name}</div>
                                            <div className="text-[11px]" style={{ color: 'var(--text-4)' }}>
                                              {format(new Date(log.created_at), 'MMM d, yyyy')} · {log.message_count} messages
                                            </div>
                                          </div>
                                          <button
                                            onClick={() => log.transcript && openTranscript(log.transcript)}
                                            className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium hover:bg-[var(--bg-raised)]"
                                            style={{ color: 'var(--text-2)' }}
                                          >
                                            <ExternalLink className="w-3 h-3" />
                                            View
                                          </button>
                                        </div>
                                      ))}
                                    </div>
                                  ) : (
                                    <p className="text-[12px]" style={{ color: 'var(--text-4)' }}>No chat logs found</p>
                                  )}
                                </div>
                              </div>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </td>
                  </tr>
                </Fragment>
              ))
            )}
          </tbody>
        </table>
      </div>

      <AnimatePresence>
        {dialogOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/50 z-40"
              onClick={() => setDialogOpen(false)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="fixed inset-0 z-50 flex items-center justify-center p-4"
            >
              <div className="card-raised w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-5">
                  <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-1)' }}>New Client</h2>
                  <button onClick={() => setDialogOpen(false)} className="p-1 rounded-lg hover:bg-[var(--bg-raised)]">
                    <X className="w-4 h-4" style={{ color: 'var(--text-3)' }} />
                  </button>
                </div>
                <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
                  <div>
                    <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>Name</label>
                    <input {...register('name')} placeholder="John Smith" className="input-field" />
                    {errors.name && <p className="text-[12px] text-red-500 mt-1">{errors.name.message}</p>}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>Email</label>
                      <input {...register('email')} type="email" placeholder="john@email.com" className="input-field" />
                      {errors.email && <p className="text-[12px] text-red-500 mt-1">{errors.email.message}</p>}
                    </div>
                    <div>
                      <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>Phone</label>
                      <input {...register('phone')} placeholder="(555) 123-4567" className="input-field" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>Source</label>
                    <select {...register('source')} className="input-field">
                      <option value="">Select source...</option>
                      <option value="website">Website</option>
                      <option value="referral">Referral</option>
                      <option value="zillow">Zillow</option>
                      <option value="realtor">Realtor.com</option>
                      <option value="cold_call">Cold Call</option>
                      <option value="social_media">Social Media</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>Notes</label>
                    <textarea {...register('notes')} placeholder="Additional notes..." rows={3} className="input-field resize-none" />
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <button type="button" onClick={() => setDialogOpen(false)} className="btn-secondary">Cancel</button>
                    <button type="submit" disabled={submitting} className="btn-primary">
                      {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Add Client'}
                    </button>
                  </div>
                </form>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {transcriptOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/50 z-40"
              onClick={() => setTranscriptOpen(null)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="fixed inset-0 z-50 flex items-center justify-center p-4"
            >
              <div className="card-raised w-full max-w-lg p-6" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-5">
                  <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-1)' }}>Chat Transcript</h2>
                  <button onClick={() => setTranscriptOpen(null)} className="p-1 rounded-lg hover:bg-[var(--bg-raised)]">
                    <X className="w-4 h-4" style={{ color: 'var(--text-3)' }} />
                  </button>
                </div>
                <div className="max-h-96 overflow-y-auto text-[13px] whitespace-pre-wrap" style={{ color: 'var(--text-2)' }}>
                  {transcriptContent}
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  )
}
