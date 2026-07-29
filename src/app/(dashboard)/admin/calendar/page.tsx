'use client'

import { useState, useEffect, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { createClient } from '@/lib/supabase/client'
import { ChevronLeft, ChevronRight, Clock, CalendarDays, CalendarClock, Loader2, Plus, ArrowRight, X, User, Phone, Mail } from 'lucide-react'
import Link from 'next/link'
import { cn } from '@/lib/utils'
import { addToast } from '@/lib/toast-store'
import { useDeepLinkAction } from '@/hooks/use-deep-link-action'
import { getAccessibleBusiness } from '@/lib/business/access'
import { useModuleAccess } from '@/hooks/use-business-access'

interface Appointment {
  id: string
  lead_name: string
  lead_email: string | null
  lead_phone: string | null
  scheduled_at: string
  status: string
  notes: string | null
  agent_id: string | null
}

/** "Today" / "Tomorrow" / weekday name for near dates, else a short date. */
function relativeDay(date: Date) {
  const today = new Date()
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const startOfTarget = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const days = Math.round((startOfTarget.getTime() - startOfToday.getTime()) / 86_400_000)

  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days > 1 && days < 7) return date.toLocaleDateString('en-US', { weekday: 'long' })
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

interface CalendarDay {
  date: Date
  isCurrentMonth: boolean
  isToday: boolean
  isSelected: boolean
  appointments: Appointment[]
}

export default function CalendarPage() {
  const { canEdit } = useModuleAccess('schedule')
  const [currentDate, setCurrentDate] = useState(new Date())
  const [selectedDate, setSelectedDate] = useState(new Date())
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [upcoming, setUpcoming] = useState<Appointment[]>([])
  const [loading, setLoading] = useState(true)
  const [businessId, setBusinessId] = useState<string | null>(null)
  const [bookOpen, setBookOpen] = useState(false)

  const fetchAppointments = useCallback(async () => {
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      const business = await getAccessibleBusiness(supabase, user, 'id')

      if (!business) return
      setBusinessId(business.id)

      const startDate = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1)
      const endDate = new Date(currentDate.getFullYear(), currentDate.getMonth() + 2, 0)

      const { data } = await supabase
        .from('appointments')
        .select('*')
        .eq('business_id', business.id)
        .gte('scheduled_at', startDate.toISOString())
        .lte('scheduled_at', endDate.toISOString())
        .order('scheduled_at', { ascending: true })

      setAppointments(data || [])

      // Upcoming is intentionally its own query rather than a filter over the
      // month grid: appointments beyond the visible month still belong in the
      // "what's next" card.
      const { data: upcomingData } = await supabase
        .from('appointments')
        .select('*')
        .eq('business_id', business.id)
        .gte('scheduled_at', new Date().toISOString())
        .not('status', 'in', '("cancelled","completed")')
        .order('scheduled_at', { ascending: true })
        .limit(8)

      setUpcoming(upcomingData || [])
    } catch (error) {
      console.error('Error fetching appointments:', error)
    } finally {
      setLoading(false)
    }
  }, [currentDate])

  useEffect(() => {
    fetchAppointments()
  }, [fetchAppointments])

  // Global search: "Book a viewing" and "View upcoming appointments".
  useDeepLinkAction({
    new: () => { if (canEdit) setBookOpen(true) },
    upcoming: () => document.getElementById('upcoming')?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
  })

  const getDaysInMonth = (date: Date): CalendarDay[] => {
    const year = date.getFullYear()
    const month = date.getMonth()
    const firstDay = new Date(year, month, 1)
    const lastDay = new Date(year, month + 1, 0)
    const startOffset = firstDay.getDay()
    const totalDays = lastDay.getDate()
    const today = new Date()
    const selectedStr = selectedDate.toDateString()

    const days: CalendarDay[] = []

    for (let i = startOffset - 1; i >= 0; i--) {
      const prevDate = new Date(year, month, -i)
      days.push({
        date: prevDate,
        isCurrentMonth: false,
        isToday: false,
        isSelected: prevDate.toDateString() === selectedStr,
        appointments: [],
      })
    }

    for (let day = 1; day <= totalDays; day++) {
      const date = new Date(year, month, day)
      const isToday = date.toDateString() === today.toDateString()
      const dayAppointments = appointments.filter(apt => {
        const aptDate = new Date(apt.scheduled_at)
        return aptDate.getDate() === day && aptDate.getMonth() === month && aptDate.getFullYear() === year
      })

      days.push({
        date,
        isCurrentMonth: true,
        isToday,
        isSelected: date.toDateString() === selectedStr,
        appointments: dayAppointments,
      })
    }

    const remainingDays = 42 - days.length
    for (let i = 1; i <= remainingDays; i++) {
      const nextDate = new Date(year, month + 1, i)
      days.push({
        date: nextDate,
        isCurrentMonth: false,
        isToday: false,
        isSelected: nextDate.toDateString() === selectedStr,
        appointments: [],
      })
    }

    return days
  }

  const getTodayStats = () => {
    const today = new Date()
    const todayStr = today.toDateString()
    const todayAppointments = appointments.filter(apt => {
      const aptDate = new Date(apt.scheduled_at)
      return aptDate.toDateString() === todayStr
    })

    return {
      total: todayAppointments.length,
      confirmed: todayAppointments.filter(a => ['confirmed', 'scheduled'].includes(a.status)).length,
      pending: todayAppointments.filter(a => a.status === 'pending').length,
    }
  }

  const getSelectedDayAppointments = () => {
    const selectedStr = selectedDate.toDateString()
    return appointments
      .filter(apt => {
        const aptDate = new Date(apt.scheduled_at)
        return aptDate.toDateString() === selectedStr
      })
      .sort((a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime())
  }

  const formatTime = (dateStr: string) => {
    const date = new Date(dateStr)
    return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
  }

  const navigateMonth = (direction: 'prev' | 'next') => {
    const newDate = new Date(currentDate)
    newDate.setMonth(newDate.getMonth() + (direction === 'next' ? 1 : -1))
    setCurrentDate(newDate)
  }

  const stats = getTodayStats()
  const selectedDayAppointments = getSelectedDayAppointments()
  const days = getDaysInMonth(currentDate)

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center h-96 gap-4">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
        <p className="text-sm text-muted-foreground font-medium">Loading Schedule...</p>
      </div>
    )
  }

  return (
    <div className="space-y-8 animate-in fade-in duration-500 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-bold tracking-tight">Schedule</h1>
          <p className="text-muted-foreground">Coordinate viewings and appointments.</p>
        </div>
        {canEdit ? (
          <button onClick={() => setBookOpen(true)} className="btn-primary h-11 px-6 shadow-sm">
            <Plus className="w-5 h-5 mr-2" />
            Book Viewing
          </button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Calendar Column */}
        <div className="lg:col-span-3 space-y-6">
           <div className="bg-card border rounded-2xl shadow-sm overflow-hidden">
              <div className="p-6 border-b bg-muted/20 flex flex-col sm:flex-row items-center justify-between gap-4">
                 <h2 className="text-lg font-bold">
                    {currentDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                 </h2>
                 <div className="flex items-center gap-2 bg-background border rounded-lg p-1">
                    <button onClick={() => navigateMonth('prev')} className="p-2 hover:bg-muted rounded-md transition-colors"><ChevronLeft className="w-4 h-4" /></button>
                    <button onClick={() => {setCurrentDate(new Date()); setSelectedDate(new Date())}} className="px-4 py-1.5 text-xs font-bold uppercase tracking-wider hover:bg-muted rounded-md transition-colors">Today</button>
                    <button onClick={() => navigateMonth('next')} className="p-2 hover:bg-muted rounded-md transition-colors"><ChevronRight className="w-4 h-4" /></button>
                 </div>
              </div>

              <div className="p-2">
                 <div className="grid grid-cols-7 mb-2">
                    {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
                      <div key={day} className="text-center text-[10px] font-bold text-muted-foreground uppercase tracking-widest py-3">
                         {day}
                      </div>
                    ))}
                 </div>

                 <div className="grid grid-cols-7 gap-1">
                    {days.map((day, idx) => (
                      <button
                        key={idx}
                        onClick={() => setSelectedDate(day.date)}
                        className={cn(
                          "h-16 sm:h-20 p-1.5 text-left rounded-lg transition-all border flex flex-col gap-0.5",
                          day.isSelected ? "bg-primary border-primary ring-2 ring-primary/20 shadow-lg" : "bg-card hover:bg-muted/50 border-transparent",
                          day.isToday && !day.isSelected && "border-primary/30 bg-primary/5",
                          !day.isCurrentMonth && "opacity-30 grayscale"
                        )}
                      >
                         <span className={cn(
                           "text-sm font-bold",
                           day.isSelected ? "text-primary-foreground" : (day.isToday ? "text-primary" : "text-foreground")
                         )}>
                            {day.date.getDate()}
                         </span>
                         
                         <div className="flex-1 overflow-hidden space-y-0.5 mt-0.5">
                            {day.appointments.slice(0, 2).map(apt => (
                              <div 
                                key={apt.id} 
                                className={cn(
                                  "text-[8px] px-1 py-0.5 rounded truncate font-bold uppercase leading-tight",
                                  day.isSelected ? "bg-white/20 text-white" : "bg-muted text-muted-foreground border shadow-sm"
                                )}
                              >
                                {apt.lead_name}
                              </div>
                            ))}
                            {day.appointments.length > 2 && (
                               <p className={cn("text-[8px] font-bold text-center", day.isSelected ? "text-white/50" : "text-muted-foreground/50")}>
                                  +{day.appointments.length - 2}
                               </p>
                            )}
                         </div>
                      </button>
                    ))}
                 </div>
              </div>
           </div>
        </div>

        {/* Sidebar Column */}
        <div className="space-y-6">
           {/* Mini Stats */}
           <div className="bg-card border rounded-2xl p-6 shadow-sm space-y-4">
              <h3 className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Today's Pulse</h3>
              <div className="grid grid-cols-2 gap-4">
                 <div className="bg-muted/30 p-3 rounded-xl border">
                    <p className="text-[9px] font-bold text-muted-foreground uppercase">Total</p>
                    <p className="text-xl font-black">{stats.total}</p>
                 </div>
                 <div className="bg-emerald-500/10 p-3 rounded-xl border border-emerald-500/20">
                    <p className="text-[9px] font-bold text-emerald-600 uppercase">Confirmed</p>
                    <p className="text-xl font-black text-emerald-600">{stats.confirmed}</p>
                 </div>
              </div>
           </div>

           {/* Upcoming Appointments */}
           <div id="upcoming" className="bg-card border rounded-2xl shadow-sm overflow-hidden scroll-mt-24">
              <div className="p-4 border-b bg-muted/20 flex items-center justify-between">
                 <h3 className="text-sm font-bold flex items-center gap-2">
                    <CalendarClock className="w-4 h-4 text-primary" />
                    Upcoming Appointments
                 </h3>
                 <Link href="/admin/appointments" className="text-[11px] text-primary hover:underline flex items-center gap-1">
                    View all <ArrowRight className="w-3 h-3" />
                 </Link>
              </div>
              <div className="p-3 space-y-2 max-h-[360px] overflow-y-auto">
                 {upcoming.length === 0 ? (
                   <div className="py-10 text-center space-y-2">
                      <CalendarClock className="w-8 h-8 text-muted-foreground/30 mx-auto" />
                      <p className="text-xs text-muted-foreground font-medium">Nothing scheduled ahead</p>
                      <button onClick={() => setBookOpen(true)} className="text-[11px] text-primary hover:underline">
                         Book a viewing
                      </button>
                   </div>
                 ) : (
                   upcoming.map((apt) => {
                     const when = new Date(apt.scheduled_at)
                     return (
                       <button
                         key={apt.id}
                         onClick={() => { setSelectedDate(when); setCurrentDate(when) }}
                         className="w-full text-left p-3 rounded-xl border bg-muted/10 hover:bg-muted/40 hover:border-primary/40 transition-colors group"
                       >
                          <div className="flex items-center gap-3">
                             <div className="w-11 shrink-0 text-center rounded-lg border bg-background py-1">
                                <p className="text-[9px] font-bold uppercase text-muted-foreground leading-none">
                                   {when.toLocaleDateString('en-US', { month: 'short' })}
                                </p>
                                <p className="text-base font-black leading-tight">{when.getDate()}</p>
                             </div>
                             <div className="min-w-0 flex-1">
                                <p className="text-xs font-bold truncate">{apt.lead_name}</p>
                                <p className="text-[11px] text-muted-foreground">
                                   {formatTime(apt.scheduled_at)} · {relativeDay(when)}
                                </p>
                             </div>
                             <span className={cn(
                               "text-[8px] font-bold px-1.5 py-0.5 rounded uppercase border shrink-0",
                               apt.status === 'confirmed'
                                 ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/20"
                                 : "bg-amber-500/10 text-amber-600 border-amber-500/20"
                             )}>
                                {apt.status}
                             </span>
                          </div>
                       </button>
                     )
                   })
                 )}
              </div>
           </div>

           {/* Selected Day Agenda */}
           <div className="bg-card border rounded-2xl shadow-sm overflow-hidden">
              <div className="p-4 border-b bg-muted/20">
                 <h3 className="text-sm font-bold flex items-center gap-2">
                    <CalendarDays className="w-4 h-4 text-primary" />
                    {selectedDate.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })} Agenda
                 </h3>
              </div>
              <div className="p-4 space-y-3 max-h-[400px] overflow-y-auto">
                 {selectedDayAppointments.length === 0 ? (
                   <div className="py-12 text-center space-y-2">
                      <Clock className="w-8 h-8 text-muted/20 mx-auto" />
                      <p className="text-xs text-muted-foreground font-medium">No viewings scheduled</p>
                   </div>
                 ) : (
                   selectedDayAppointments.map(apt => (
                     <div key={apt.id} className="p-4 rounded-xl border bg-muted/20 space-y-2 relative group hover:border-primary/50 transition-colors">
                        <div className="flex justify-between items-start">
                           <span className="text-xs font-black text-primary">{formatTime(apt.scheduled_at)}</span>
                           <span className={cn(
                             "text-[8px] font-bold px-1.5 py-0.5 rounded uppercase border shadow-sm",
                             apt.status === 'confirmed' ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
                           )}>
                              {apt.status}
                           </span>
                        </div>
                        <h4 className="text-sm font-bold">{apt.lead_name}</h4>
                        {apt.notes && <p className="text-[11px] text-muted-foreground italic line-clamp-2">"{apt.notes}"</p>}
                     </div>
                   ))
                 )}
              </div>
           </div>
        </div>
      </div>

      {canEdit && bookOpen && (
        <BookViewingDialog
          businessId={businessId}
          defaultDate={selectedDate}
          onClose={() => setBookOpen(false)}
          onBooked={() => {
            setBookOpen(false)
            fetchAppointments()
          }}
        />
      )}
    </div>
  )
}

/**
 * Create an appointment straight from the Schedule page.
 *
 * Writes to `appointments` and drops a matching `notifications` row so the
 * booking shows up in the bell menu, matching what the Viewings page does.
 */
function BookViewingDialog({
  businessId,
  defaultDate,
  onClose,
  onBooked,
}: {
  businessId: string | null
  defaultDate: Date
  onClose: () => void
  onBooked: () => void
}) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [notes, setNotes] = useState('')
  const [when, setWhen] = useState(() => {
    // Default to the selected day at the next round hour, formatted for
    // <input type="datetime-local"> which needs local time without a zone.
    const date = new Date(defaultDate)
    const now = new Date()
    date.setHours(date.toDateString() === now.toDateString() ? now.getHours() + 1 : 10, 0, 0, 0)
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setError(null)

    if (!name.trim()) {
      setError('Client name is required.')
      return
    }
    if (!when) {
      setError('Pick a date and time.')
      return
    }

    setSaving(true)
    try {
      const supabase = createClient()
      let targetBusinessId = businessId

      if (!targetBusinessId) {
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) throw new Error('You are signed out.')
        const business = await getAccessibleBusiness(supabase, user, 'id')
        targetBusinessId = business?.id ?? null
      }
      if (!targetBusinessId) throw new Error('No business found for this account.')

      const scheduledAt = new Date(when)
      if (Number.isNaN(scheduledAt.getTime())) throw new Error('That date is not valid.')

      const { error: insertError } = await supabase.from('appointments').insert({
        business_id: targetBusinessId,
        lead_name: name.trim(),
        lead_email: email.trim() || null,
        lead_phone: phone.trim() || null,
        scheduled_at: scheduledAt.toISOString(),
        notes: notes.trim() || null,
        status: 'scheduled',
      })
      if (insertError) throw new Error(insertError.message)

      await supabase.from('notifications').insert({
        business_id: targetBusinessId,
        type: 'appointment',
        title: 'Viewing booked',
        description: `Viewing with ${name.trim()} on ${scheduledAt.toLocaleString()}`,
      })

      addToast({ title: 'Viewing booked', description: `${name.trim()} — ${scheduledAt.toLocaleString()}`, type: 'success', variant: 'full' })
      onBooked()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not book this viewing.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <form
        onSubmit={submit}
        className="popover-surface w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-6 border-b flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-5 h-5 text-primary" />
            <h3 className="font-semibold text-lg">Book a viewing</h3>
          </div>
          <button type="button" onClick={onClose} className="p-1 hover:bg-muted rounded-full">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="space-y-2">
            <label className="text-sm font-medium flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-muted-foreground" /> Client name
            </label>
            <input className="input-field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Cooper" autoFocus />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <label className="text-sm font-medium flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-muted-foreground" /> Email
              </label>
              <input className="input-field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="jane@example.com" />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-muted-foreground" /> Phone
              </label>
              <input className="input-field" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+1 555 000 0000" />
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-muted-foreground" /> Date &amp; time
            </label>
            <input className="input-field" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium">Notes</label>
            <textarea
              className="input-field h-auto resize-none"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Property address, access instructions, preferences..."
            />
          </div>

          {error && (
            <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </p>
          )}
        </div>

        <div className="p-6 border-t flex justify-end gap-3 bg-muted/30">
          <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
          <button type="submit" disabled={saving} className="btn-primary min-w-[140px]">
            {saving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Plus className="w-4 h-4 mr-2" />}
            Book viewing
          </button>
        </div>
      </form>
    </div>
  )
}
