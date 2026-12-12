'use client'

import { useEffect, useMemo, useState } from 'react'
import { addDays, addMonths, format, isSameDay, isSameMonth, startOfDay, startOfMonth, startOfWeek } from 'date-fns'
import { CalendarDays, ChevronLeft, ChevronRight, List, Loader2, Plus, SlidersHorizontal } from 'lucide-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { SelectMenu } from '@/components/ui/select-menu'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { useModuleAccess } from '@/hooks/use-business-access'
import { useDeepLinkAction } from '@/hooks/use-deep-link-action'
import { createClient } from '@/lib/supabase/client'
import type { Appointment } from '../appointments/columns'
import { CalendarFilters, DEFAULT_FILTERS, matchesFilters, type Filters } from './calendar-filters'
import { AppointmentDialog } from './appointment-dialog'
import { AppointmentList, MonthGrid, TimeGrid } from './calendar-views'

const VIEWS = [
  { value: 'week', label: 'Week' },
  { value: 'day', label: 'Day' },
  { value: 'month', label: 'Month' },
  { value: 'upcoming', label: 'Upcoming' },
] as const

type View = (typeof VIEWS)[number]['value']

const APPOINTMENT_FIELDS = 'id, lead_name, lead_email, lead_phone, scheduled_at, status, notes, assigned_to'
const PAGE_SIZE = 500

function rangeFor(date: Date, view: View) {
  if (view === 'upcoming') {
    return { start: date, end: addDays(date, 30), days: [] }
  }

  const month = startOfMonth(date)
  const start = view === 'month' ? startOfWeek(month) : view === 'week' ? startOfWeek(date) : startOfDay(date)
  const count = view === 'month' ? 42 : view === 'week' ? 7 : 1
  return {
    start,
    end: addDays(start, count),
    days: Array.from({ length: count }, (_, index) => addDays(start, index)),
  }
}

function periodLabel(date: Date, view: View, days: Date[]) {
  if (view === 'upcoming') return 'Next 30 days'
  if (view === 'day') return format(date, 'EEE, MMM d, yyyy')
  if (view === 'month') return format(date, 'MMMM yyyy')

  const first = days[0]
  const last = days[6]
  const firstFormat = first.getFullYear() !== last.getFullYear() ? 'MMM d, yyyy' : 'MMM d'
  const lastFormat = isSameMonth(first, last) ? 'd, yyyy' : 'MMM d, yyyy'
  return format(first, firstFormat) + ' – ' + format(last, lastFormat)
}

type Booking = { date: Date; appointment?: Appointment }
type Result = { key: string; appointments: Appointment[]; error?: string }

export default function CalendarPage() {
  const { businessId, userId, can, canEdit, canView, loading: accessLoading } = useModuleAccess('schedule')
  const [date, setDate] = useState(() => new Date())
  const [view, setView] = useState<View>('week')
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [booking, setBooking] = useState<Booking | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [result, setResult] = useState<Result | null>(null)
  const [timeZone, setTimeZone] = useState('')
  const range = useMemo(() => rangeFor(date, view), [date, view])
  const start = range.start.toISOString()
  const end = range.end.toISOString()
  const upcoming = view === 'upcoming'
  const queryKey = [businessId, start, end, upcoming, refresh].join('|')

  useEffect(() => {
    setTimeZone(new Intl.DateTimeFormat().resolvedOptions().timeZone)
  }, [])

  useEffect(() => {
    if (!businessId || !canView) return
    const controller = new AbortController()
    const workspace = businessId

    async function load() {
      try {
        const supabase = createClient()
        const appointments: Appointment[] = []

        for (let offset = 0; ; offset += PAGE_SIZE) {
          let request = supabase.from('appointments')
            .select(APPOINTMENT_FIELDS)
            .eq('business_id', workspace)
            .gte('scheduled_at', start)
            .lt('scheduled_at', end)
            .order('scheduled_at')
            .order('id')
            .range(offset, offset + PAGE_SIZE - 1)
          if (upcoming) request = request.not('status', 'in', '("cancelled","completed")')

          const { data, error } = await request.abortSignal(controller.signal)
          if (controller.signal.aborted) return
          if (error) throw error
          const batch = data ?? []
          appointments.push(...batch)
          if (batch.length < PAGE_SIZE) break
        }

        setResult({ key: queryKey, appointments })
      } catch {
        if (!controller.signal.aborted) {
          setResult({ key: queryKey, appointments: [], error: 'Could not load appointments.' })
        }
      }
    }

    void load()
    return () => controller.abort()
  }, [businessId, canView, start, end, upcoming, queryKey])

  function openBooking(slot?: Date) {
    if (!canEdit) return
    if (slot) {
      setBooking({ date: slot })
      return
    }

    const now = new Date()
    const day = view === 'upcoming' ? new Date(now) : new Date(date)
    if (isSameDay(day, now)) {
      day.setHours(now.getHours(), now.getMinutes() < 30 ? 30 : 60, 0, 0)
    } else {
      day.setHours(10, 0, 0, 0)
    }
    setBooking({ date: day })
  }

  function changeView(next: View) {
    if (next === 'upcoming') {
      setDate(new Date())
      setFilters((current) => current.status === 'cancelled' || current.status === 'completed'
        ? { ...current, status: 'all' }
        : current)
    }
    setView(next)
  }

  function move(direction: number) {
    setDate((current) => view === 'month'
      ? addMonths(current, direction)
      : addDays(current, direction * (view === 'week' ? 7 : 1)))
  }

  function openDay(day: Date) {
    setDate(day)
    setView('day')
  }

  const stats = getTodayStats()
  const selectedDayAppointments = getSelectedDayAppointments()
  const days = getDaysInMonth(currentDate)

  if (loading) return <DashboardSkeleton pathname="/admin/calendar" />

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
                 <DashboardLink href="/admin/appointments" className="text-[11px] text-primary hover:underline flex items-center gap-1">
                    View all <ArrowRight className="w-3 h-3" />
                 </DashboardLink>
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
  function openDetails(appointment: Appointment) {
    setBooking({ date: new Date(appointment.scheduled_at), appointment })
  }

  function saved(appointment: Appointment) {
    setBooking(null)
    setRefresh((value) => value + 1)
    if (view === 'upcoming') {
      setDate(new Date())
    } else {
      const when = new Date(appointment.scheduled_at)
      if (when < range.start || when >= range.end) setDate(when)
    }
  }

  const current = result?.key === queryKey ? result : null
  const loading = accessLoading || Boolean(businessId && canView && !current)
  const error = current?.error ?? (!accessLoading && (!businessId || !canView) ? 'Calendar access is unavailable.' : undefined)
  const filtered = current?.appointments.filter((appointment) => matchesFilters(appointment, filters, userId)) ?? []
  const filterCount = Number(filters.status !== 'all') + Number(filters.assignment !== 'all') + Number(Boolean(filters.search.trim()))

  if (!timeZone) {
    return <p role="status" className="p-4 text-sm text-muted-foreground">Loading calendar</p>
  }

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-background" aria-labelledby="calendar-heading">
      <h1 id="calendar-heading" className="sr-only">Calendar</h1>
      {!accessLoading && <CalendarDeepLinks onBook={() => openBooking()} onUpcoming={() => changeView('upcoming')} />}
      <div className="flex min-h-0 flex-1 border-t">
        <aside aria-label="Calendar filters" className="hidden w-56 shrink-0 overflow-y-auto border-r lg:block">
          <div className="p-4">
            <h2 className="mb-4 text-sm font-semibold">Filters</h2>
            <CalendarFilters value={filters} onChange={setFilters} upcoming={upcoming} canFilterMine={Boolean(userId)} />
          </div>
        </aside>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2.5 sm:px-4">
            <div className="flex flex-wrap items-center gap-2">
              {!upcoming && (
                <>
                  <Button variant="outline" size="sm" onClick={() => setDate(new Date())}>Today</Button>
                  <div className="flex items-center rounded-md border">
                    <Button variant="ghost" size="icon" className="size-8" aria-label="Previous period" onClick={() => move(-1)}>
                      <ChevronLeft />
                    </Button>
                    <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
                      <PopoverTrigger asChild>
                        <Button variant="ghost" size="sm" className="h-8" aria-label={'Jump to date, ' + periodLabel(date, view, range.days)}>
                          <CalendarDays className="hidden text-muted-foreground sm:block" />
                          {periodLabel(date, view, range.days)}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent align="start" className="w-auto p-0">
                        <Calendar mode="single" selected={date} defaultMonth={date} onSelect={(selected) => {
                          if (selected) {
                            setDate(selected)
                            setPickerOpen(false)
                          }
                        }} />
                      </PopoverContent>
                    </Popover>
                    <Button variant="ghost" size="icon" className="size-8" aria-label="Next period" onClick={() => move(1)}>
                      <ChevronRight />
                    </Button>
                  </div>
                </>
              )}
              {upcoming && <p className="px-1 text-sm font-medium">{periodLabel(date, view, range.days)}</p>}
              <SelectMenu aria-label="Calendar view" className="w-28" value={view} options={[...VIEWS]} onChange={(next) => changeView(next as View)} />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Sheet>
                <SheetTrigger asChild>
                  <Button variant="outline" size="sm" className="lg:hidden">
                    <SlidersHorizontal /> Filters{filterCount > 0 && ' (' + filterCount + ')'}
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="w-[min(20rem,90vw)] overflow-y-auto px-4">
                  <SheetHeader className="mb-5 text-left">
                    <SheetTitle>Calendar filters</SheetTitle>
                    <SheetDescription>Filter viewings by status, assignment, or search.</SheetDescription>
                  </SheetHeader>
                  <CalendarFilters value={filters} onChange={setFilters} upcoming={upcoming} canFilterMine={Boolean(userId)} />
                </SheetContent>
              </Sheet>
              {can('viewings') && (
                <Button asChild variant="outline" size="sm">
                  <Link href="/admin/appointments"><List /> Appointments</Link>
                </Button>
              )}
              {canEdit && businessId && (
                <Button size="sm" onClick={() => openBooking()}><Plus /> Book viewing</Button>
              )}
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-xs text-muted-foreground">
            <div role="status" className="flex items-center gap-2">
              {loading && <Loader2 className="size-3.5 animate-spin" />}
              {loading ? 'Loading viewings' : error ? error : filtered.length + (filtered.length === 1 ? ' viewing' : ' viewings')}
              {current?.error && (
                <button type="button" className="font-medium text-primary underline" onClick={() => setRefresh((value) => value + 1)}>Retry</button>
              )}
            </div>
            <span>Time zone · {timeZone.replace(/_/g, ' ')}</span>
          </div>

          {view === 'month' ? (
            <MonthGrid days={range.days} month={date} appointments={filtered} onDay={openDay} onDetails={openDetails} />
          ) : view === 'upcoming' ? (
            <div className="min-h-0 flex-1 overflow-auto" tabIndex={0} aria-label="Upcoming appointments">
              <AppointmentList appointments={filtered} onDetails={openDetails} empty={!loading && !error} />
            </div>
          ) : (
            <TimeGrid
              days={range.days}
              appointments={filtered}
              onDay={openDay}
              onDetails={openDetails}
              onBook={canEdit && businessId && !loading && !error ? openBooking : undefined}
            />
          )}
        </div>
      </div>

      {booking && businessId && (
        <AppointmentDialog
          businessId={businessId}
          defaultDate={booking.date}
          appointment={booking.appointment}
          canEdit={canEdit}
          onClose={() => setBooking(null)}
          onSaved={saved}
        />
      )}
    </section>
  )
}

function CalendarDeepLinks({ onBook, onUpcoming }: { onBook: () => void; onUpcoming: () => void }) {
  useDeepLinkAction({ new: onBook, upcoming: onUpcoming })
  return null
}
