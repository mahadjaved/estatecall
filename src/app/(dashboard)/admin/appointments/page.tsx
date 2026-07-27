'use client'

import { useState, useEffect, useCallback } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Plus,
  Calendar,
  X,
  Loader2,
  Filter,
  Clock,
  CheckCircle2,
  XCircle,
  ArrowRight,
  ArrowUpDown,
} from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import { createClient } from '@/lib/supabase/client'
import { format } from 'date-fns'

const appointmentSchema = z.object({
  lead_name: z.string().min(1, 'Lead name is required'),
  lead_email: z.string().email('Invalid email').optional().or(z.literal('')),
  lead_phone: z.string().optional(),
  scheduled_at: z.string().min(1, 'Date and time is required'),
  notes: z.string().optional(),
})

type AppointmentForm = z.infer<typeof appointmentSchema>

interface Appointment {
  id: string
  lead_name: string
  lead_email: string | null
  lead_phone: string | null
  scheduled_at: string
  status: string
  notes: string | null
}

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

const statusColors: Record<string, string> = {
  scheduled: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  confirmed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  completed: 'bg-slate-50 text-slate-600 border-slate-200',
  cancelled: 'bg-red-50 text-red-600 border-red-200',
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
}

const statuses = ['all', 'scheduled', 'confirmed', 'completed', 'cancelled', 'pending']

export default function AppointmentsPage() {
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [rescheduleRequests, setRescheduleRequests] = useState<RescheduleRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('all')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc')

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
      .from('appointments')
      .select('*')
      .eq('business_id', business.id)
      .order('scheduled_at', { ascending: sortOrder === 'asc' })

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
  }, [filter, sortOrder])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  const onSubmit = async (data: AppointmentForm) => {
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

  const updateStatus = async (id: string, status: string) => {
    const supabase = createClient()
    await supabase.from('appointments').update({ status }).eq('id', id)

    const apt = appointments.find((a) => a.id === id)
    if (apt) {
      const { data: { user } } = await supabase.auth.getUser()
      if (user) {
        const { data: business } = await supabase.from('businesses').select('id').eq('user_id', user.id).single()
        if (business) {
          await supabase.from('notifications').insert({
            business_id: business.id,
            type: 'appointment',
            title: `Appointment ${status.charAt(0).toUpperCase() + status.slice(1)}`,
            description: `Appointment with ${apt.lead_name} has been ${status}`,
          })
        }
      }
    }

    fetchData()
    addToast({ title: 'Status updated', type: 'success', variant: 'compact' })
  }

  const handleReschedule = async (request: RescheduleRequest, approve: boolean) => {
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
      const { data: business } = await supabase.from('businesses').select('id').eq('user_id', user.id).single()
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
    addToast({ title: approve ? 'Reschedule approved' : 'Reschedule denied', type: approve ? 'success' : 'info', variant: 'full' })
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>Appointments</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-3)' }}>Manage your scheduled appointments</p>
        </div>
        <button onClick={() => { reset({ lead_name: '', lead_email: '', lead_phone: '', scheduled_at: '', notes: '' }); setDialogOpen(true) }} className="btn-primary">
          <Plus className="w-4 h-4" />
          New Appointment
        </button>
      </div>

      {rescheduleRequests.length > 0 && (
        <div className="card-raised p-4">
          <div className="flex items-center gap-2 mb-3">
            <Clock className="w-4 h-4" style={{ color: '#f59e0b' }} />
            <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>Pending Reschedule Requests</h2>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold" style={{ background: '#fef3c7', color: '#92400e' }}>
              {rescheduleRequests.length}
            </span>
          </div>
          <div className="space-y-2">
            {rescheduleRequests.map((req) => {
              const apt = appointments.find((a) => a.id === req.appointment_id)
              return (
                <div key={req.id} className="flex items-center justify-between p-3 rounded-lg" style={{ background: 'var(--bg-raised)' }}>
                  <div className="flex items-center gap-4">
                    <div>
                      <div className="text-[13px] font-medium" style={{ color: 'var(--text-1)' }}>
                        {req.client_name || req.client_email}
                      </div>
                      <div className="flex items-center gap-2 text-[12px] mt-0.5" style={{ color: 'var(--text-3)' }}>
                        <span>{apt ? format(new Date(apt.scheduled_at), 'MMM d, h:mm a') : '—'}</span>
                        <ArrowRight className="w-3 h-3" />
                        <span className="font-medium" style={{ color: 'var(--text-2)' }}>
                          {format(new Date(req.new_scheduled_at), 'MMM d, h:mm a')}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleReschedule(req, true)}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-[12px] font-semibold text-white"
                      style={{ background: '#16a34a' }}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                    </button>
                    <button
                      onClick={() => handleReschedule(req, false)}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-[12px] font-semibold border"
                      style={{ borderColor: '#fecaca', color: '#dc2626' }}
                    >
                      <XCircle className="w-3.5 h-3.5" /> Deny
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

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
        <div className="relative ml-auto">
          <select
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as 'asc' | 'desc')}
            className="appearance-none text-[12px] px-3 py-1.5 pr-8 rounded-lg border cursor-pointer"
            style={{ borderColor: 'hsl(var(--divider))', color: 'var(--text-2)', background: 'var(--bg-surface)' }}
          >
            <option value="desc">Newest First</option>
            <option value="asc">Oldest First</option>
          </select>
          <ArrowUpDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 pointer-events-none" style={{ color: 'var(--text-4)' }} />
        </div>
      </div>

      <div className="card-surface overflow-hidden">
        <table className="w-full">
          <thead>
            <tr className="border-b" style={{ borderColor: 'hsl(var(--divider))' }}>
              <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Lead</th>
              <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Date & Time</th>
              <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Phone</th>
              <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Status</th>
              <th className="text-right px-5 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <tr key={i} className="border-b last:border-0" style={{ borderColor: 'hsl(var(--divider))' }}>
                  <td className="px-5 py-3"><div className="w-28 h-4 rounded shimmer-bg" /></td>
                  <td className="px-5 py-3"><div className="w-36 h-4 rounded shimmer-bg" /></td>
                  <td className="px-5 py-3"><div className="w-24 h-4 rounded shimmer-bg" /></td>
                  <td className="px-5 py-3"><div className="w-20 h-5 rounded shimmer-bg" /></td>
                  <td className="px-5 py-3"><div className="w-8 h-4 rounded shimmer-bg ml-auto" /></td>
                </tr>
              ))
            ) : appointments.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-5 py-12 text-center">
                  <Calendar className="w-10 h-10 mx-auto mb-3" style={{ color: 'var(--text-4)' }} />
                  <p className="text-[13px] font-medium" style={{ color: 'var(--text-3)' }}>No appointments found</p>
                  <p className="text-[12px] mt-1" style={{ color: 'var(--text-4)' }}>Create your first appointment</p>
                </td>
              </tr>
            ) : (
              appointments.map((apt) => (
                <tr key={apt.id} className="border-b last:border-0 hover:bg-[var(--bg-raised)] transition-colors" style={{ borderColor: 'hsl(var(--divider))' }}>
                  <td className="px-5 py-3">
                    <div>
                      <div className="text-[13px] font-medium" style={{ color: 'var(--text-1)' }}>{apt.lead_name}</div>
                      {apt.lead_email && <div className="text-[12px]" style={{ color: 'var(--text-4)' }}>{apt.lead_email}</div>}
                    </div>
                  </td>
                  <td className="px-5 py-3 text-[13px]" style={{ color: 'var(--text-2)' }}>
                    <div className="flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" style={{ color: 'var(--text-4)' }} />
                      {format(new Date(apt.scheduled_at), 'MMM d, yyyy h:mm a')}
                    </div>
                  </td>
                  <td className="px-5 py-3 text-[13px]" style={{ color: 'var(--text-3)' }}>
                    {apt.lead_phone || '—'}
                  </td>
                  <td className="px-5 py-3">
                    <span className={`badge ${statusColors[apt.status] || 'bg-gray-50 text-gray-600 border-gray-200'}`}>
                      {apt.status}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <select
                      value={apt.status}
                      onChange={(e) => updateStatus(apt.id, e.target.value)}
                      className="text-[12px] px-2 py-1 rounded-lg border bg-white cursor-pointer"
                      style={{ borderColor: 'hsl(var(--divider))', color: 'var(--text-2)' }}
                    >
                      <option value="pending">Pending</option>
                      <option value="scheduled">Scheduled</option>
                      <option value="confirmed">Confirmed</option>
                      <option value="completed">Completed</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </td>
                </tr>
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
                  <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-1)' }}>New Appointment</h2>
                  <button onClick={() => setDialogOpen(false)} className="p-1 rounded-lg hover:bg-[var(--bg-raised)]">
                    <X className="w-4 h-4" style={{ color: 'var(--text-3)' }} />
                  </button>
                </div>
                <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
                  <div>
                    <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>Lead Name</label>
                    <input {...register('lead_name')} placeholder="John Smith" className="input-field" />
                    {errors.lead_name && <p className="text-[12px] text-red-500 mt-1">{errors.lead_name.message}</p>}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>Email</label>
                      <input {...register('lead_email')} type="email" placeholder="john@email.com" className="input-field" />
                      {errors.lead_email && <p className="text-[12px] text-red-500 mt-1">{errors.lead_email.message}</p>}
                    </div>
                    <div>
                      <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>Phone</label>
                      <input {...register('lead_phone')} placeholder="(555) 123-4567" className="input-field" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>Date & Time</label>
                    <input {...register('scheduled_at')} type="datetime-local" step="3600" className="input-field" />
                    {errors.scheduled_at && <p className="text-[12px] text-red-500 mt-1">{errors.scheduled_at.message}</p>}
                  </div>
                  <div>
                    <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>Notes</label>
                    <textarea {...register('notes')} placeholder="Additional notes..." rows={3} className="input-field resize-none" />
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <button type="button" onClick={() => setDialogOpen(false)} className="btn-secondary">Cancel</button>
                    <button type="submit" disabled={submitting} className="btn-primary">
                      {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Create Appointment'}
                    </button>
                  </div>
                </form>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  )
}
