'use client'

import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { useClientAuth } from '@/lib/client-auth'
import { format } from 'date-fns'
import {
  Calendar, Clock, Loader2, CheckCircle2, MessageSquare,
  LogOut, ChevronDown, RefreshCw, ArrowRight,
} from 'lucide-react'
import type { Business, Website } from '@/types'
import PortalShell from '@/components/site/PortalShell'
import { buttonStyle, buttonHoverHandlers } from '@/components/site/primitives'
import type { SiteTheme } from '@/components/site/theme'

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
      setSuccessMsg('Appointment cancelled.')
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
      setSuccessMsg('Reschedule request sent — awaiting confirmation.')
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
      <div className="flex min-h-screen items-center justify-center" style={{ background: '#FAFAF8' }}>
        <Loader2 className="h-6 w-6 animate-spin" style={{ color: '#9A7B4F' }} strokeWidth={1.5} />
      </div>
    )
  }

  const chipBtn = (theme: SiteTheme, danger = false) => ({
    padding: '9px 16px',
    fontSize: '10.5px',
    fontWeight: 500,
    letterSpacing: '0.16em',
    textTransform: 'uppercase' as const,
    borderRadius: '2px',
    border: `1px solid ${danger ? '#C98B8B' : theme.hairline}`,
    color: danger ? '#B0655F' : theme.text,
    background: 'transparent',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '7px',
    cursor: 'pointer',
    transition: 'border-color .3s ease, color .3s ease',
  })

  /* ------- signed-out state ------- */
  if (!user) {
    return (
      <PortalShell
        slug={slug}
        headerRight={({ theme }) => (
          <div className="flex items-center gap-3">
            <Link href={`/sites/${slug}/portal/login`} className="site-link text-[11px] font-medium uppercase tracking-[0.18em]" style={{ color: theme.text }}>
              Sign in
            </Link>
            <Link href={`/sites/${slug}/portal/signup`} style={{ ...buttonStyle(theme, 'solid'), padding: '10px 20px' }} {...buttonHoverHandlers('solid', theme)}>
              Get started
            </Link>
          </div>
        )}
      >
        {({ theme }) => (
          <div className="py-16 text-center">
            <span className="mx-auto mb-8 flex h-16 w-16 items-center justify-center" style={{ border: `1px solid ${theme.accent}`, borderRadius: '2px' }}>
              <Calendar className="h-6 w-6" strokeWidth={1.25} style={{ color: theme.accent }} />
            </span>
            <h1 className="text-[34px] font-medium leading-tight" style={{ fontFamily: theme.serifStack, color: theme.text }}>
              Your private calendar
            </h1>
            <p className="mx-auto mt-4 max-w-md text-[14px] leading-[1.8]" style={{ color: theme.muted }}>
              Sign in to view, reschedule, or cancel your property viewings — all in one considered place.
            </p>
            <div className="mt-10 flex items-center justify-center gap-4">
              <Link href={`/sites/${slug}/portal/login`} style={buttonStyle(theme, 'solid')} {...buttonHoverHandlers('solid', theme)}>
                Sign in <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
              </Link>
              <Link href={`/sites/${slug}/portal/signup`} style={buttonStyle(theme, 'outline')} {...buttonHoverHandlers('outline', theme)}>
                Create account
              </Link>
            </div>
            <div className="mx-auto mt-20 grid max-w-xl grid-cols-1 gap-10 sm:grid-cols-3">
              {[
                { icon: Calendar, title: 'Viewings', desc: 'Every upcoming and past appointment' },
                { icon: Clock, title: 'Reschedule', desc: 'Change dates with a single request' },
                { icon: MessageSquare, title: 'Support', desc: 'Direct line to our concierge team' },
              ].map((f) => (
                <div key={f.title} className="text-center">
                  <f.icon className="mx-auto mb-3 h-5 w-5" strokeWidth={1.25} style={{ color: theme.accent }} />
                  <h3 className="text-[14px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.text }}>{f.title}</h3>
                  <p className="mt-1 text-[12px] leading-relaxed" style={{ color: theme.faint }}>{f.desc}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </PortalShell>
    )
  }

  const upcoming = appointments.filter((a) => a.status !== 'cancelled')
  const past = appointments.filter((a) => a.status === 'cancelled')

  /* ------- signed-in state ------- */
  return (
    <PortalShell
      slug={slug}
      headerRight={({ theme }) => (
        <div className="flex items-center gap-2 sm:gap-4">
          <nav className="hidden items-center gap-5 md:flex" aria-label="Portal">
            <Link href={`/sites/${slug}/portal`} className="text-[11px] font-medium uppercase tracking-[0.16em]" style={{ color: theme.text, borderBottom: `1px solid ${theme.accent}`, paddingBottom: '2px' }}>
              My viewings
            </Link>
            <Link href={`/sites/${slug}/portal/support`} className="site-link text-[11px] font-medium uppercase tracking-[0.16em]" style={{ color: theme.faint }}>
              Support
            </Link>
          </nav>
          <span aria-hidden className="hidden h-4 w-px md:block" style={{ background: theme.hairline }} />
          <span className="hidden items-center gap-2.5 sm:flex">
            <span className="flex h-7 w-7 items-center justify-center text-[11px]" style={{ background: theme.accentSoft, color: theme.accent, borderRadius: '2px' }}>
              {(user.user_metadata?.full_name || user.email || 'U').charAt(0).toUpperCase()}
            </span>
            <span className="max-w-[120px] truncate text-[12px]" style={{ color: theme.muted }}>
              {user.user_metadata?.full_name || user.email?.split('@')[0]}
            </span>
          </span>
          <button onClick={handleSignOut} aria-label="Sign out" className="flex h-9 w-9 items-center justify-center transition-colors duration-300" style={{ border: `1px solid ${theme.hairline}`, borderRadius: '2px', color: theme.muted }}>
            <LogOut className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
        </div>
      )}
    >
      {({ theme }) => (
        <div className="py-4">
          <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.28em]" style={{ color: theme.accent }}>Client Portal</p>
              <h1 className="mt-3 text-[34px] font-medium leading-tight" style={{ fontFamily: theme.serifStack, color: theme.text }}>My appointments</h1>
              <p className="mt-1 text-[12.5px]" style={{ color: theme.faint }}>{user.email}</p>
            </div>
            <button onClick={handleRefresh} style={chipBtn(theme)}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.5} /> Refresh
            </button>
          </div>

          {/* mobile nav */}
          <div className="mb-8 flex gap-6 md:hidden" style={{ borderBottom: `1px solid ${theme.hairline}` }}>
            <Link href={`/sites/${slug}/portal`} className="pb-3 text-[11px] font-medium uppercase tracking-[0.16em]" style={{ color: theme.text, borderBottom: `1px solid ${theme.accent}` }}>My viewings</Link>
            <Link href={`/sites/${slug}/portal/support`} className="pb-3 text-[11px] font-medium uppercase tracking-[0.16em]" style={{ color: theme.faint }}>Support</Link>
          </div>

          {successMsg && (
            <div className="mb-8 flex items-center gap-2.5 px-4 py-3.5 text-[13px]" style={{ border: `1px solid ${theme.accent}55`, color: theme.text, borderRadius: '2px' }}>
              <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.5} style={{ color: theme.accent }} />
              {successMsg}
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center py-24">
              <Loader2 className="h-6 w-6 animate-spin" style={{ color: theme.accent }} strokeWidth={1.5} />
            </div>
          ) : appointments.length === 0 ? (
            <div className="py-24 text-center" style={{ border: `1px solid ${theme.hairline}`, borderRadius: '2px' }}>
              <Calendar className="mx-auto mb-4 h-9 w-9" strokeWidth={1} style={{ color: theme.faint }} />
              <p className="text-[20px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.text }}>No appointments yet</p>
              <p className="mt-2 text-[13px]" style={{ color: theme.muted }}>Your scheduled viewings will appear here.</p>
              <Link href={`/sites/${slug}/listings`} className="mt-6 inline-block" style={{ ...buttonStyle(theme, 'outline'), textDecoration: 'none' }} {...buttonHoverHandlers('outline', theme)}>
                Browse properties
              </Link>
            </div>
          ) : (
            <>
              {upcoming.length > 0 && (
                <div className="mb-12">
                  <div className="mb-5 flex items-center gap-3">
                    <span className="text-[10px] font-medium uppercase tracking-[0.26em]" style={{ color: theme.faint }}>Upcoming</span>
                    <span aria-hidden className="h-px flex-1" style={{ background: theme.hairline }} />
                    <span className="text-[11px]" style={{ color: theme.accent }}>{upcoming.length}</span>
                  </div>
                  <div className="space-y-4">
                    {upcoming.map((apt) => {
                      const date = new Date(apt.scheduled_at)
                      const type = getAppointmentType(apt.notes)
                      const isExpanded = expandedId === apt.id
                      const isRescheduling = rescheduleId === apt.id

                      return (
                        <div key={apt.id} style={{ background: theme.surface, border: `1px solid ${theme.hairline}`, borderRadius: '2px' }}>
                          <div className="flex items-start gap-6 p-6">
                            <div className="shrink-0 text-center" style={{ minWidth: '58px' }}>
                              <div className="text-[10px] font-medium uppercase tracking-[0.2em]" style={{ color: theme.faint }}>{format(date, 'MMM')}</div>
                              <div className="text-[34px] font-medium leading-tight" style={{ fontFamily: theme.serifStack, color: theme.text }}>{format(date, 'd')}</div>
                              <div className="text-[10px] uppercase tracking-[0.14em]" style={{ color: theme.faint }}>{format(date, 'EEE')}</div>
                            </div>
                            <span aria-hidden className="w-px self-stretch" style={{ background: theme.hairline }} />
                            <div className="min-w-0 flex-1">
                              <span className="mb-2.5 inline-block px-2.5 py-1 text-[9.5px] font-medium uppercase tracking-[0.18em]" style={{ background: theme.accentSoft, color: theme.accent, borderRadius: '2px' }}>
                                Confirmed
                              </span>
                              <h3 className="text-[17px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.text }}>{type}</h3>
                              <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[12.5px]" style={{ color: theme.muted }}>
                                <span className="flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" strokeWidth={1.5} style={{ color: theme.accent }} />{format(date, 'h:mm a')}</span>
                                <span className="flex items-center gap-1.5"><Calendar className="h-3.5 w-3.5" strokeWidth={1.5} style={{ color: theme.accent }} />{format(date, 'EEEE, MMMM d, yyyy')}</span>
                              </div>
                              {(apt.lead_name || apt.lead_phone) && (
                                <div className="mt-2 flex items-center gap-3 text-[11.5px]" style={{ color: theme.faint }}>
                                  {apt.lead_name && <span>{apt.lead_name}</span>}
                                  {apt.lead_phone && <span>{apt.lead_phone}</span>}
                                </div>
                              )}
                            </div>
                            <button
                              onClick={() => setExpandedId(isExpanded ? null : apt.id)}
                              aria-expanded={isExpanded}
                              aria-label={isExpanded ? 'Collapse actions' : 'Expand actions'}
                              className="flex h-9 w-9 shrink-0 items-center justify-center transition-colors"
                              style={{ border: `1px solid ${theme.hairline}`, borderRadius: '2px', color: theme.muted }}
                            >
                              <ChevronDown className={`h-4 w-4 transition-transform duration-300 ${isExpanded ? 'rotate-180' : ''}`} strokeWidth={1.5} />
                            </button>
                          </div>

                          {isExpanded && (
                            <div className="px-6 py-5" style={{ borderTop: `1px solid ${theme.hairline}`, background: theme.raised }}>
                              {isRescheduling ? (
                                <div>
                                  <p className="mb-3 text-[11px] font-medium uppercase tracking-[0.2em]" style={{ color: theme.faint }}>Select a new date and time</p>
                                  <div className="mb-4 flex flex-col gap-3 sm:flex-row">
                                    <input type="date" value={rescheduleDate} onChange={(e) => setRescheduleDate(e.target.value)} className="flex-1 px-3 py-2.5 text-[13px] outline-none" style={{ border: `1px solid ${theme.hairline}`, background: theme.surface, color: theme.text, borderRadius: '2px' }} />
                                    <input type="time" value={rescheduleTime} onChange={(e) => setRescheduleTime(e.target.value)} step="3600" className="flex-1 px-3 py-2.5 text-[13px] outline-none" style={{ border: `1px solid ${theme.hairline}`, background: theme.surface, color: theme.text, borderRadius: '2px' }} />
                                  </div>
                                  <div className="flex flex-wrap gap-3">
                                    <button onClick={() => handleReschedule(apt.id)} disabled={!rescheduleDate || !rescheduleTime || actionId === apt.id} style={{ ...buttonStyle(theme, 'solid'), padding: '11px 22px', opacity: !rescheduleDate || !rescheduleTime ? 0.5 : 1 }} {...buttonHoverHandlers('solid', theme)}>
                                      {actionId === apt.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.5} /> : 'Confirm reschedule'}
                                    </button>
                                    <button onClick={() => { setRescheduleId(null); setRescheduleDate(''); setRescheduleTime('') }} style={chipBtn(theme)}>
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="flex flex-wrap items-center gap-3">
                                  <button onClick={() => setRescheduleId(apt.id)} style={chipBtn(theme)}>
                                    <Clock className="h-3.5 w-3.5" strokeWidth={1.5} /> Reschedule
                                  </button>
                                  <button onClick={() => handleCancel(apt.id)} disabled={actionId === apt.id} style={chipBtn(theme, true)}>
                                    {actionId === apt.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.5} /> : 'Cancel appointment'}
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
                  <div className="mb-5 flex items-center gap-3">
                    <span className="text-[10px] font-medium uppercase tracking-[0.26em]" style={{ color: theme.faint }}>Cancelled</span>
                    <span aria-hidden className="h-px flex-1" style={{ background: theme.hairline }} />
                    <span className="text-[11px]" style={{ color: theme.faint }}>{past.length}</span>
                  </div>
                  <div className="space-y-4">
                    {past.map((apt) => {
                      const date = new Date(apt.scheduled_at)
                      const type = getAppointmentType(apt.notes)
                      return (
                        <div key={apt.id} className="flex items-start gap-6 p-6 opacity-55" style={{ border: `1px solid ${theme.hairline}`, borderRadius: '2px' }}>
                          <div className="shrink-0 text-center" style={{ minWidth: '58px' }}>
                            <div className="text-[10px] uppercase tracking-[0.2em]" style={{ color: theme.faint }}>{format(date, 'MMM')}</div>
                            <div className="text-[34px] font-medium leading-tight" style={{ fontFamily: theme.serifStack, color: theme.faint }}>{format(date, 'd')}</div>
                          </div>
                          <span aria-hidden className="w-px self-stretch" style={{ background: theme.hairline }} />
                          <div className="flex-1">
                            <span className="mb-2 inline-block px-2.5 py-1 text-[9.5px] font-medium uppercase tracking-[0.18em]" style={{ border: '1px solid #C98B8B', color: '#B0655F', borderRadius: '2px' }}>Cancelled</span>
                            <h3 className="text-[16px] font-medium" style={{ fontFamily: theme.serifStack, color: theme.muted }}>{type}</h3>
                            <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-[12.5px]" style={{ color: theme.faint }}>
                              <span>{format(date, 'h:mm a')}</span>
                              <span>{format(date, 'EEEE, MMMM d, yyyy')}</span>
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
        </div>
      )}
    </PortalShell>
  )
}
