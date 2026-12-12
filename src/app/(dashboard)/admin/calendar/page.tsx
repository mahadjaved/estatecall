'use client'

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { FlowReturn } from '@/components/crm/flow-mode/flow-return'
import { addDays, addMonths, format, isSameDay, isSameMonth, startOfDay, startOfMonth, startOfWeek } from 'date-fns'
import { CalendarDays, ChevronLeft, ChevronRight, List, Loader2, Plus, SlidersHorizontal } from 'lucide-react'
import { DashboardLink } from '@/components/dashboard-navigation-progress'
import { DashboardSkeleton } from '@/components/dashboard-skeleton'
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

const APPOINTMENT_FIELDS = 'id, lead_name, lead_email, lead_phone, scheduled_at, status, notes, assigned_to, booking_version, ends_at'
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
          if (upcoming) request = request.in('status', ['scheduled', 'confirmed', 'pending'])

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
      setFilters((current) => ['cancelled', 'completed', 'no_show'].includes(current.status)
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

  const openDetails = useCallback((appointment: Appointment) => {
    setBooking({ date: new Date(appointment.scheduled_at), appointment })
  }, [])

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
    return <div className="p-4"><DashboardSkeleton pathname="/admin/calendar" /></div>
  }

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-background" aria-labelledby="calendar-heading">
      <h1 id="calendar-heading" className="sr-only">Calendar</h1>
      {!accessLoading && <Suspense fallback={null}>
        <CalendarDeepLinks onBook={() => openBooking()} onUpcoming={() => changeView('upcoming')} onViewing={openDetails} />
        <div className="has-[a]:p-3"><FlowReturn /></div>
      </Suspense>}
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
                  <DashboardLink href="/admin/appointments"><List /> Appointments</DashboardLink>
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

function CalendarDeepLinks({ onBook, onUpcoming, onViewing }: {
  onBook: () => void; onUpcoming: () => void; onViewing: (appointment: Appointment) => void
}) {
  useDeepLinkAction({ new: onBook, upcoming: onUpcoming })
  const query = useSearchParams().toString()
  const router = useRouter()
  const pathname = usePathname()
  const [error, setError] = useState('')
  useEffect(() => {
    const params = new URLSearchParams(query)
    const id = params.get('id')
    if (!id) return
    const controller = new AbortController()
    setError('')
    async function open(id: string) {
      try {
        const response = await fetch('/api/crm/appointments/' + encodeURIComponent(id), { signal: controller.signal })
        const body = await response.json()
        if (!response.ok) throw new Error(body.error)
        if (!controller.signal.aborted) onViewing(body.appointment)
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Viewing unavailable.')
      } finally {
        if (!controller.signal.aborted) {
          params.delete('id')
          router.replace(params.size ? pathname + '?' + params : pathname, { scroll: false })
        }
      }
    }
    void open(id)
    return () => controller.abort()
  }, [query, pathname, router, onViewing])
  return error ? <p className="px-4 py-2 text-sm text-destructive" role="alert">{error}</p> : null
}
