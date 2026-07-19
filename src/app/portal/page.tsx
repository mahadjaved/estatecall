'use client'

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { format } from 'date-fns'
import { Search, Calendar, Trash2, Clock, Mail, Phone, User, Loader2, CheckCircle2, XCircle } from 'lucide-react'
import Link from 'next/link'

interface Appointment {
  id: string
  lead_name: string
  lead_email: string | null
  lead_phone: string | null
  scheduled_at: string
  status: string
  notes: string | null
  created_at: string
  businesses: { name: string } | null
}

export default function PortalPage() {
  const [email, setEmail] = useState('')
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [loading, setLoading] = useState(false)
  const [searched, setSearched] = useState(false)
  const [actionId, setActionId] = useState<string | null>(null)
  const [rescheduleId, setRescheduleId] = useState<string | null>(null)
  const [rescheduleDate, setRescheduleDate] = useState('')
  const [rescheduleTime, setRescheduleTime] = useState('')
  const [successMsg, setSuccessMsg] = useState('')

  async function handleSearch() {
    if (!email.trim()) return
    setLoading(true)
    setSearched(true)
    setSuccessMsg('')
    const supabase = createClient()
    const { data } = await supabase
      .from('appointments')
      .select('*, businesses(name)')
      .eq('lead_email', email.trim())
      .order('scheduled_at', { ascending: false })
    setAppointments(data ?? [])
    setLoading(false)
  }

  async function handleCancel(id: string) {
    setActionId(id)
    try {
      const res = await fetch(`/api/appointments/manage?id=${id}`, { method: 'DELETE' })
      if (res.ok) {
        setAppointments((prev) => prev.map((a) => a.id === id ? { ...a, status: 'cancelled' } : a))
        setSuccessMsg('Appointment cancelled. A confirmation email has been sent.')
        setTimeout(() => setSuccessMsg(''), 4000)
      }
    } catch { /* */ }
    setActionId(null)
  }

  async function handleReschedule(id: string) {
    if (!rescheduleDate || !rescheduleTime) return
    setActionId(id)
    const scheduled_at = new Date(`${rescheduleDate}T${rescheduleTime}`).toISOString()
    try {
      const res = await fetch('/api/appointments/manage', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, scheduled_at }),
      })
      if (res.ok) {
        setAppointments((prev) => prev.map((a) => a.id === id ? { ...a, scheduled_at, status: 'scheduled' } : a))
        setRescheduleId(null)
        setRescheduleDate('')
        setRescheduleTime('')
        setSuccessMsg('Appointment rescheduled. A confirmation email has been sent.')
        setTimeout(() => setSuccessMsg(''), 4000)
      }
    } catch { /* */ }
    setActionId(null)
  }

  function getStatusStyle(status: string) {
    switch (status) {
      case 'scheduled': return { bg: '#e8f5e9', color: '#1a3a2a', label: 'Scheduled' }
      case 'completed': return { bg: '#e0e7ff', color: '#3730a3', label: 'Completed' }
      case 'cancelled': return { bg: '#fee2e2', color: '#991b1b', label: 'Cancelled' }
      case 'no_show': return { bg: '#fef3c7', color: '#92400e', label: 'No Show' }
      default: return { bg: '#f3f4f6', color: '#6b7280', label: status }
    }
  }

  return (
    <div className="min-h-screen" style={{ background: '#faf9f7' }}>
      <header className="border-b" style={{ borderColor: '#e5e5e5', background: '#fff' }}>
        <div className="max-w-4xl mx-auto px-4 h-14 flex items-center justify-between">
          <Link href="/" className="text-[15px] font-bold" style={{ color: '#1a3a2a' }}>EstateCall AI</Link>
          <span className="text-[13px] font-medium" style={{ color: '#666' }}>Client Portal</span>
        </div>
      </header>

      <main className="max-w-4xl mx-auto py-10 px-4">
        <div className="mb-8">
          <h1 className="text-2xl font-bold mb-1" style={{ color: '#1a1a1a' }}>My Appointments</h1>
          <p className="text-[14px]" style={{ color: '#666' }}>View, manage, and reschedule your property viewings</p>
        </div>

        <div className="flex items-center gap-3 mb-6">
          <div className="flex items-center gap-2 flex-1 px-4 py-3 rounded-xl border bg-white" style={{ borderColor: '#ddd' }}>
            <Mail className="w-4 h-4" style={{ color: '#aaa' }} />
            <input
              className="flex-1 text-[14px] bg-transparent outline-none"
              placeholder="Enter your email address to find appointments..."
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
            />
          </div>
          <button onClick={handleSearch} disabled={loading || !email.trim()} className="px-6 py-3 rounded-xl text-[14px] font-semibold text-white transition-all disabled:opacity-50" style={{ background: '#1a3a2a' }}>
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <><Search className="w-4 h-4 inline mr-1.5" />Search</>}
          </button>
        </div>

        {successMsg && (
          <div className="mb-4 p-3 rounded-xl text-[13px] font-medium flex items-center gap-2" style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', color: '#166534' }}>
            <CheckCircle2 className="w-4 h-4" />
            {successMsg}
          </div>
        )}

        {searched && !loading && appointments.length === 0 && (
          <div className="text-center py-16 rounded-2xl" style={{ background: '#fff', border: '1px solid #eee' }}>
            <Calendar className="w-12 h-12 mx-auto mb-3" style={{ color: '#ccc' }} />
            <p className="text-[15px] font-medium mb-1" style={{ color: '#555' }}>No appointments found</p>
            <p className="text-[13px]" style={{ color: '#999' }}>No appointments are associated with this email address.</p>
          </div>
        )}

        <div className="space-y-4">
          {appointments.map((apt) => {
            const status = getStatusStyle(apt.status)
            const date = new Date(apt.scheduled_at)
            const isRescheduling = rescheduleId === apt.id
            const isActive = apt.status === 'scheduled'

            return (
              <div key={apt.id} className="rounded-2xl p-5 transition-all" style={{ background: '#fff', border: '1px solid #eee', boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}>
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <h3 className="text-[15px] font-semibold" style={{ color: '#1a1a1a' }}>
                        Property Viewing
                      </h3>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold" style={{ background: status.bg, color: status.color }}>
                        {status.label}
                      </span>
                    </div>
                    {apt.businesses && (
                      <p className="text-[12px]" style={{ color: '#888' }}>{apt.businesses.name}</p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-3.5 h-3.5" style={{ color: '#1a3a2a' }} />
                    <span className="text-[13px]" style={{ color: '#333' }}>{format(date, 'MMM d, yyyy')}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5" style={{ color: '#1a3a2a' }} />
                    <span className="text-[13px]" style={{ color: '#333' }}>{format(date, 'h:mm a')}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <User className="w-3.5 h-3.5" style={{ color: '#1a3a2a' }} />
                    <span className="text-[13px]" style={{ color: '#333' }}>{apt.lead_name}</span>
                  </div>
                  {apt.lead_phone && (
                    <div className="flex items-center gap-2">
                      <Phone className="w-3.5 h-3.5" style={{ color: '#1a3a2a' }} />
                      <span className="text-[13px]" style={{ color: '#333' }}>{apt.lead_phone}</span>
                    </div>
                  )}
                </div>

                {apt.notes && (
                  <p className="text-[12px] mb-3 px-3 py-2 rounded-lg" style={{ background: '#f8f8f8', color: '#666' }}>
                    {apt.notes}
                  </p>
                )}

                {isRescheduling && (
                  <div className="mb-4 p-4 rounded-xl" style={{ background: '#f8faf9', border: '1px solid #e5e5e5' }}>
                    <p className="text-[12px] font-semibold mb-2" style={{ color: '#1a1a1a' }}>Select new date and time</p>
                    <div className="flex items-center gap-3">
                      <input type="date" value={rescheduleDate} onChange={(e) => setRescheduleDate(e.target.value)} className="flex-1 text-[13px] px-3 py-2 rounded-lg border bg-white outline-none" style={{ borderColor: '#ddd' }} />
                      <input type="time" value={rescheduleTime} onChange={(e) => setRescheduleTime(e.target.value)} className="flex-1 text-[13px] px-3 py-2 rounded-lg border bg-white outline-none" style={{ borderColor: '#ddd' }} />
                    </div>
                    <div className="flex gap-2 mt-3">
                      <button onClick={() => handleReschedule(apt.id)} disabled={!rescheduleDate || !rescheduleTime || actionId === apt.id} className="px-4 py-2 rounded-lg text-[12px] font-semibold text-white disabled:opacity-50" style={{ background: '#1a3a2a' }}>
                        {actionId === apt.id ? <Loader2 className="w-3.5 h-3.5 animate-spin inline" /> : 'Confirm'}
                      </button>
                      <button onClick={() => { setRescheduleId(null); setRescheduleDate(''); setRescheduleTime('') }} className="px-4 py-2 rounded-lg text-[12px] font-medium border" style={{ borderColor: '#ddd', color: '#666' }}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {isActive && !isRescheduling && (
                  <div className="flex gap-2">
                    <button onClick={() => setRescheduleId(apt.id)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium border transition-all hover:bg-gray-50" style={{ borderColor: '#ddd', color: '#555' }}>
                      <Clock className="w-3.5 h-3.5" />
                      Reschedule
                    </button>
                    <button onClick={() => handleCancel(apt.id)} disabled={actionId === apt.id} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium border transition-all hover:bg-red-50 disabled:opacity-50" style={{ borderColor: '#fecaca', color: '#dc2626' }}>
                      {actionId === apt.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </main>

      <footer className="py-6 px-4 border-t" style={{ borderColor: '#e5e5e5', background: '#fff' }}>
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <span className="text-[12px]" style={{ color: '#aaa' }}>Powered by EstateCall AI</span>
          <span className="text-[12px]" style={{ color: '#aaa' }}>&copy; 2026 All rights reserved</span>
        </div>
      </footer>
    </div>
  )
}
