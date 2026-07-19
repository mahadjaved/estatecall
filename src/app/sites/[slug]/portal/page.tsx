'use client'

import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { useClientAuth } from '@/lib/client-auth'
import { format } from 'date-fns'
import {
  Calendar, Clock, Loader2, CheckCircle2, MessageSquare,
  LogOut, ChevronDown, RefreshCw, ArrowRight
} from 'lucide-react'
import type { Business, Website } from '@/types'

interface Appointment {
  id: string
  lead_name: string
  lead_email: string | null
  lead_phone: string | null
  scheduled_at: string
  status: string
  notes: string | null
}

export default function PortalPage() {
  const params = useParams()
  const router = useRouter()
  const slug = params.slug as string
  const { user, loading: authLoading, signOut } = useClientAuth()
  const [business, setBusiness] = useState<Business | null>(null)
  const [website, setWebsite] = useState<Website | null>(null)
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [loading, setLoading] = useState(true)
  const [actionId, setActionId] = useState<string | null>(null)
  const [rescheduleId, setRescheduleId] = useState<string | null>(null)
  const [rescheduleDate, setRescheduleDate] = useState('')
  const [rescheduleTime, setRescheduleTime] = useState('')
  const [successMsg, setSuccessMsg] = useState('')
  const [expandedId, setExpandedId] = useState<string | null>(null)

  useEffect(() => {
    async function fetchBiz() {
      const supabase = createClient()
      const { data: biz } = await supabase.from('businesses').select('*').eq('slug', slug).single()
      if (biz) {
        setBusiness(biz)
        const { data: site } = await supabase.from('websites').select('*').eq('business_id', biz.id).single()
        if (site) setWebsite(site as unknown as Website)
      }
    }
    fetchBiz()
  }, [slug])

  useEffect(() => {
    if (!user || !business) return
    async function fetchAppointments() {
      setLoading(true)
      const supabase = createClient()
      const { data } = await supabase
        .from('appointments')
        .select('*')
        .eq('business_id', business!.id)
        .eq('lead_email', user!.email)
        .order('scheduled_at', { ascending: false })
      setAppointments((data ?? []) as Appointment[])
      setLoading(false)
    }
    fetchAppointments()
  }, [user, business])

  async function handleRefresh() {
    if (!user || !business) return
    setLoading(true)
    const supabase = createClient()
    const { data } = await supabase
      .from('appointments')
      .select('*')
      .eq('business_id', business!.id)
      .eq('lead_email', user!.email)
      .order('scheduled_at', { ascending: false })
    setAppointments((data ?? []) as Appointment[])
    setLoading(false)
  }

  async function handleCancel(id: string) {
    setActionId(id)
    const res = await fetch(`/api/appointments/manage?id=${id}`, { method: 'DELETE' })
    if (res.ok) {
      setAppointments((prev) => prev.map((a) => a.id === id ? { ...a, status: 'cancelled' } : a))
      setSuccessMsg('Appointment cancelled successfully.')
      setTimeout(() => setSuccessMsg(''), 4000)
    }
    setActionId(null)
  }

  async function handleReschedule(id: string) {
    if (!rescheduleDate || !rescheduleTime || !business) return
    setActionId(id)
    const new_scheduled_at = new Date(`${rescheduleDate}T${rescheduleTime}`).toISOString()
    const apt = appointments.find((a) => a.id === id)
    const supabase = createClient()
    const { error } = await supabase.from('reschedule_requests').insert({
      appointment_id: id,
      business_id: business.id,
      client_email: user!.email!,
      client_name: apt?.lead_name || user!.email!.split('@')[0],
      new_scheduled_at,
    })
    if (!error) {
      setRescheduleId(null)
      setRescheduleDate('')
      setRescheduleTime('')
      setSuccessMsg('Reschedule request sent. Waiting for admin approval.')
      setTimeout(() => setSuccessMsg(''), 5000)
    }
    setActionId(null)
  }

  async function handleSignOut() {
    await signOut()
    router.push(`/sites/${slug}/portal/login`)
  }

  function getAppointmentType(notes: string | null) {
    if (!notes) return 'Property Viewing'
    const lower = notes.toLowerCase()
    if (lower.includes('consultation') || lower.includes('buyer')) return 'Buyer Consultation'
    if (lower.includes('sale')) return 'Sale Meeting'
    return 'Property Viewing'
  }

  if (authLoading || !business) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: '#f5f3ef' }}>
        <Loader2 className="w-6 h-6 animate-spin" style={{ color: '#1a3a2a' }} />
      </div>
    )
  }

  if (!user) {
    return (
      <div className="min-h-screen" style={{ background: '#f5f3ef', fontFamily: 'Inter' }}>
        <header className="border-b" style={{ borderColor: '#e5e5e5', background: '#fff' }}>
          <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Link href={`/sites/${slug}`} className="text-[12px] font-medium hover:opacity-70 transition-opacity" style={{ color: '#888' }}>
                ← Back to {business.name}
              </Link>
            </div>
            <div className="flex items-center gap-3">
              <Link href={`/sites/${slug}/portal/login`} className="px-4 py-2 rounded-xl text-[13px] font-semibold" style={{ color: '#1a3a2a' }}>
                Sign In
              </Link>
              <Link href={`/sites/${slug}/portal/signup`} className="px-5 py-2 rounded-xl text-[13px] font-semibold text-white" style={{ background: '#1a3a2a' }}>
                Get Started
              </Link>
            </div>
          </div>
        </header>

        <main className="max-w-3xl mx-auto py-20 px-6 text-center">
          <div className="w-20 h-20 rounded-2xl mx-auto mb-6 flex items-center justify-center" style={{ background: '#e8f5e9' }}>
            <Calendar className="w-9 h-9" style={{ color: '#1a3a2a' }} />
          </div>
          <h1 className="text-[28px] font-bold mb-3" style={{ color: '#1a1a1a' }}>Access Your Appointments</h1>
          <p className="text-[15px] mb-8 max-w-md mx-auto leading-relaxed" style={{ color: '#888' }}>
            Sign in to view, manage, and reschedule your property viewings.
          </p>
          <div className="flex items-center justify-center gap-3">
            <Link href={`/sites/${slug}/portal/login`} className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-[14px] font-semibold text-white" style={{ background: '#1a3a2a' }}>
              Sign In <ArrowRight className="w-4 h-4" />
            </Link>
            <Link href={`/sites/${slug}/portal/signup`} className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-[14px] font-semibold border" style={{ borderColor: '#ddd', color: '#555' }}>
              Create Account
            </Link>
          </div>

          <div className="mt-16 grid grid-cols-3 gap-8 max-w-lg mx-auto">
            {[
              { icon: Calendar, title: 'View Appointments', desc: 'See all your upcoming and past viewings' },
              { icon: Clock, title: 'Reschedule', desc: 'Change dates and times with ease' },
              { icon: MessageSquare, title: 'Get Support', desc: 'Chat directly with our team' },
            ].map((f) => (
              <div key={f.title} className="text-center">
                <div className="w-10 h-10 rounded-xl mx-auto mb-3 flex items-center justify-center" style={{ background: '#e8f5e9' }}>
                  <f.icon className="w-5 h-5" style={{ color: '#1a3a2a' }} />
                </div>
                <h3 className="text-[13px] font-bold mb-1" style={{ color: '#1a1a1a' }}>{f.title}</h3>
                <p className="text-[11px] leading-relaxed" style={{ color: '#888' }}>{f.desc}</p>
              </div>
            ))}
          </div>
        </main>
      </div>
    )
  }

  const upcoming = appointments.filter((a) => a.status !== 'cancelled')
  const past = appointments.filter((a) => a.status === 'cancelled')

  return (
    <div className="min-h-screen" style={{ background: '#f5f3ef', fontFamily: 'Inter' }}>
      <header className="border-b" style={{ borderColor: '#e5e5e5', background: '#fff' }}>
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Link href={`/sites/${slug}`} className="text-[12px] font-medium hover:opacity-70 transition-opacity" style={{ color: '#888' }}>
              ← Back to {business.name}
            </Link>
          </div>
          <nav className="hidden md:flex items-center gap-1">
            <Link href={`/sites/${slug}/portal`} className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-[13px] font-semibold" style={{ background: '#1a3a2a', color: '#fff' }}>
              <Calendar className="w-3.5 h-3.5" /> My Viewings
            </Link>
            <Link href={`/sites/${slug}/portal/support`} className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-[13px] font-medium hover:bg-black/5 transition-colors" style={{ color: '#555' }}>
              <MessageSquare className="w-3.5 h-3.5" /> Support
            </Link>
          </nav>
          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg" style={{ background: '#f0f0f0' }}>
              <div className="w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold text-white" style={{ background: '#1a3a2a' }}>
                {(user.user_metadata?.full_name || user.email || 'U').charAt(0).toUpperCase()}
              </div>
              <span className="text-[12px] font-medium" style={{ color: '#555' }}>{user.user_metadata?.full_name || user.email?.split('@')[0]}</span>
            </div>
            <button onClick={handleSignOut} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-[13px] font-medium border hover:bg-black/5 transition-colors" style={{ borderColor: '#ddd', color: '#555' }}>
              <LogOut className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto py-10 px-6">
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-[26px] font-bold" style={{ color: '#1a1a1a' }}>My Appointments</h1>
            <p className="text-[13px] mt-1" style={{ color: '#888' }}>{user.email}</p>
          </div>
          <button
            onClick={handleRefresh}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[13px] font-medium border hover:bg-black/5 transition-colors"
            style={{ borderColor: '#ddd', color: '#555' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>

        {successMsg && (
          <div className="mb-6 p-4 rounded-xl text-[13px] font-medium flex items-center gap-2.5" style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', color: '#166534' }}>
            <CheckCircle2 className="w-4 h-4" />{successMsg}
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-24">
            <Loader2 className="w-6 h-6 animate-spin" style={{ color: '#1a3a2a' }} />
          </div>
        ) : appointments.length === 0 ? (
          <div className="text-center py-24 rounded-2xl" style={{ background: '#fff', border: '1px solid #eee' }}>
            <div className="w-16 h-16 rounded-2xl mx-auto mb-4 flex items-center justify-center" style={{ background: '#f5f5f5' }}>
              <Calendar className="w-7 h-7" style={{ color: '#ccc' }} />
            </div>
            <p className="text-[16px] font-bold mb-1.5" style={{ color: '#1a1a1a' }}>No appointments yet</p>
            <p className="text-[13px]" style={{ color: '#888' }}>You don&apos;t have any appointments scheduled.</p>
          </div>
        ) : (
          <>
            {upcoming.length > 0 && (
              <div className="mb-10">
                <div className="flex items-center gap-2 mb-4">
                  <span className="text-[11px] font-bold uppercase tracking-widest" style={{ color: '#888' }}>Upcoming</span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold" style={{ background: '#e8f5e9', color: '#1a3a2a' }}>{upcoming.length}</span>
                </div>
                <div className="space-y-3">
                  {upcoming.map((apt) => {
                    const date = new Date(apt.scheduled_at)
                    const dayNum = format(date, 'd')
                    const month = format(date, 'MMM').toUpperCase()
                    const type = getAppointmentType(apt.notes)
                    const isExpanded = expandedId === apt.id
                    const isRescheduling = rescheduleId === apt.id

                    return (
                      <div key={apt.id} className="rounded-2xl overflow-hidden" style={{ background: '#fff', border: '1px solid #eee', boxShadow: '0 1px 3px rgba(0,0,0,0.03)' }}>
                        <div className="p-5">
                          <div className="flex items-start gap-5">
                            <div className="text-center shrink-0" style={{ minWidth: '56px' }}>
                              <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: '#888' }}>{month}</div>
                              <div className="text-[36px] font-bold leading-tight" style={{ color: '#1a3a2a' }}>{dayNum}</div>
                              <div className="text-[11px] font-medium" style={{ color: '#aaa' }}>{format(date, 'EEE')}</div>
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-2">
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold" style={{ background: '#dcfce7', color: '#166534' }}>
                                  <CheckCircle2 className="w-3 h-3" /> Confirmed
                                </span>
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold" style={{ background: '#dcfce7', color: '#166534' }}>
                                  <CheckCircle2 className="w-3 h-3" /> Paid
                                </span>
                              </div>
                              <h3 className="text-[16px] font-bold mb-1.5" style={{ color: '#1a1a1a' }}>{type}</h3>
                              <div className="flex flex-wrap items-center gap-3 text-[13px]" style={{ color: '#888' }}>
                                <span className="flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" />{format(date, 'h:mm a')}</span>
                                <span className="flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" />{format(date, 'EEEE, MMMM d, yyyy')}</span>
                              </div>
                              {(apt.lead_name || apt.lead_phone) && (
                                <div className="flex items-center gap-3 mt-2 text-[12px]" style={{ color: '#aaa' }}>
                                  {apt.lead_name && <span>{apt.lead_name}</span>}
                                  {apt.lead_phone && <span>{apt.lead_phone}</span>}
                                </div>
                              )}
                            </div>
                            <button
                              onClick={() => setExpandedId(isExpanded ? null : apt.id)}
                              className="shrink-0 w-9 h-9 rounded-xl flex items-center justify-center hover:bg-gray-100 transition-colors"
                            >
                              <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`} style={{ color: '#888' }} />
                            </button>
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="border-t px-5 py-4" style={{ borderColor: '#f0f0f0', background: '#fafafa' }}>
                            {isRescheduling ? (
                              <div>
                                <p className="text-[13px] font-bold mb-3" style={{ color: '#1a1a1a' }}>Select new date and time</p>
                                <div className="flex items-center gap-3 mb-3">
                                  <input
                                    type="date"
                                    value={rescheduleDate}
                                    onChange={(e) => setRescheduleDate(e.target.value)}
                                    className="flex-1 text-[13px] px-3 py-2.5 rounded-xl border outline-none"
                                    style={{ borderColor: '#ddd', background: '#fff', color: '#1a1a1a' }}
                                  />
                                  <input
                                    type="time"
                                    value={rescheduleTime}
                                    onChange={(e) => setRescheduleTime(e.target.value)}
                                    step="3600"
                                    className="flex-1 text-[13px] px-3 py-2.5 rounded-xl border outline-none"
                                    style={{ borderColor: '#ddd', background: '#fff', color: '#1a1a1a' }}
                                  />
                                </div>
                                <div className="flex gap-2">
                                  <button
                                    onClick={() => handleReschedule(apt.id)}
                                    disabled={!rescheduleDate || !rescheduleTime || actionId === apt.id}
                                    className="px-5 py-2.5 rounded-xl text-[13px] font-semibold text-white disabled:opacity-50"
                                    style={{ background: '#1a3a2a' }}
                                  >
                                    {actionId === apt.id ? <Loader2 className="w-3.5 h-3.5 animate-spin inline" /> : 'Confirm Reschedule'}
                                  </button>
                                  <button
                                    onClick={() => { setRescheduleId(null); setRescheduleDate(''); setRescheduleTime('') }}
                                    className="px-5 py-2.5 rounded-xl text-[13px] font-medium border"
                                    style={{ borderColor: '#ddd', color: '#666' }}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={() => setRescheduleId(apt.id)}
                                  className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-[13px] font-medium border hover:bg-black/5 transition-colors"
                                  style={{ borderColor: '#ddd', color: '#555' }}
                                >
                                  <Clock className="w-3.5 h-3.5" /> Reschedule
                                </button>
                                <button
                                  onClick={() => handleCancel(apt.id)}
                                  disabled={actionId === apt.id}
                                  className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-[13px] font-medium border hover:bg-red-50 disabled:opacity-50 transition-colors"
                                  style={{ borderColor: '#fecaca', color: '#dc2626' }}
                                >
                                  {actionId === apt.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Cancel Appointment'}
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {past.length > 0 && (
              <div>
                <div className="flex items-center gap-2 mb-4">
                  <span className="text-[11px] font-bold uppercase tracking-widest" style={{ color: '#888' }}>Cancelled</span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold" style={{ background: '#f3f4f6', color: '#6b7280' }}>{past.length}</span>
                </div>
                <div className="space-y-3">
                  {past.map((apt) => {
                    const date = new Date(apt.scheduled_at)
                    const dayNum = format(date, 'd')
                    const month = format(date, 'MMM').toUpperCase()
                    const type = getAppointmentType(apt.notes)

                    return (
                      <div key={apt.id} className="rounded-2xl p-5 opacity-50" style={{ background: '#fff', border: '1px solid #eee' }}>
                        <div className="flex items-start gap-5">
                          <div className="text-center shrink-0" style={{ minWidth: '56px' }}>
                            <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: '#ccc' }}>{month}</div>
                            <div className="text-[36px] font-bold leading-tight" style={{ color: '#ccc' }}>{dayNum}</div>
                          </div>
                          <div className="flex-1">
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold mb-2" style={{ background: '#fee2e2', color: '#991b1b' }}>
                              Cancelled
                            </span>
                            <h3 className="text-[16px] font-bold" style={{ color: '#999' }}>{type}</h3>
                            <div className="flex items-center gap-3 text-[13px] mt-1" style={{ color: '#bbb' }}>
                              <span>{format(date, 'h:mm a')}</span>
                              <span>{format(date, 'EEEE, MMMM d, yyyy')}</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </main>

      <footer className="py-6 px-6 border-t mt-12" style={{ borderColor: '#e5e5e5', background: '#fff' }}>
        <div className="max-w-3xl mx-auto flex items-center justify-between">
          <span className="text-[12px]" style={{ color: '#aaa' }}>Powered by EstateCall AI</span>
          <span className="text-[12px]" style={{ color: '#aaa' }}>&copy; {new Date().getFullYear()}</span>
        </div>
      </footer>
    </div>
  )
}
