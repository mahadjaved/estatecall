'use client'

import { Fragment, useEffect, useMemo, useRef } from 'react'
import { format, isSameDay, isSameMonth } from 'date-fns'
import { CalendarClock, ChevronRight, Plus } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { Appointment } from '../appointments/columns'

const TIMES = Array.from({ length: 48 }, (_, index) => index)
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const SLOT_HEIGHT = 28

type ViewsProps = {
  appointments: Appointment[]
  onDetails: (appointment: Appointment) => void
}

type GridProps = ViewsProps & {
  days: Date[]
  onDay: (day: Date) => void
}

export function StatusBadge({ status }: { status: string }) {
  const variant = status === 'confirmed' ? 'default'
    : status === 'cancelled' ? 'destructive'
    : ['completed', 'no_show'].includes(status) ? 'outline'
    : 'secondary'
  return <Badge variant={variant} className="capitalize">{status === 'no_show' ? 'No-show' : status}</Badge>
}

function dayKey(date: Date) {
  return format(date, 'yyyy-MM-dd')
}

function groupAppointments(appointments: Appointment[], key: (date: Date) => string) {
  const groups = new Map<string, Appointment[]>()
  for (const appointment of appointments) {
    const groupKey = key(new Date(appointment.scheduled_at))
    const group = groups.get(groupKey)
    if (group) group.push(appointment)
    else groups.set(groupKey, [appointment])
  }
  return groups
}

function CalendarEvent({ appointment, onDetails }: {
  appointment: Appointment
  onDetails: ViewsProps['onDetails']
}) {
  const when = new Date(appointment.scheduled_at)
  const inactive = ['cancelled', 'completed', 'no_show'].includes(appointment.status)
  const time = format(when, 'p') + (appointment.ends_at ? ' – ' + format(new Date(appointment.ends_at), 'p') : '')

  return (
    <button
      type="button"
      title={appointment.lead_name + ' · ' + time + ' · ' + appointment.status}
      aria-label={appointment.lead_name + ', ' + format(when, 'PP p') + ', ' + appointment.status}
      className={cn(
        'flex w-full min-w-0 items-center gap-1.5 rounded border-l-2 px-1.5 py-1 text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
        inactive ? 'border-muted-foreground/40 bg-muted hover:bg-accent' : 'border-primary bg-primary/10 hover:bg-primary/[0.15]',
        appointment.status === 'cancelled' && 'line-through'
      )}
      onClick={() => onDetails(appointment)}
    >
      <span className="shrink-0 whitespace-nowrap text-[11px] tabular-nums">{format(when, 'h:mm a')}</span>
      <span className="truncate font-medium">{appointment.lead_name}</span>
    </button>
  )
}

export function TimeGrid({ days, appointments, onDay, onDetails, onBook }: GridProps & {
  onBook?: (date: Date) => void
}) {
  const scroll = useRef<HTMLDivElement>(null)
  const groups = useMemo(() => groupAppointments(appointments, (date) => {
    const index = date.getHours() * 2 + Math.floor(date.getMinutes() / 30)
    return dayKey(date) + ':' + index
  }), [appointments])
  const week = days.length > 1
  const today = new Date()

  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 16 * SLOT_HEIGHT
  }, [week])

  return (
    <div ref={scroll} className="min-h-0 flex-1 overflow-auto" tabIndex={0} aria-label="Time grid">
      <div
        className={cn('grid', week && 'min-w-[44rem]')}
        style={{ gridTemplateColumns: '4.75rem repeat(' + days.length + ', minmax(0, 1fr))' }}
      >
        <div className="sticky left-0 top-0 z-30 flex items-center justify-end border-b border-r bg-background px-2 text-xs text-muted-foreground">Time</div>
        {days.map((day, index) => (
          <div key={dayKey(day)} className={cn(
            'sticky top-0 z-20 flex h-12 items-center justify-center border-b bg-background',
            index < days.length - 1 && 'border-r'
          )}>
            {week ? (
              <Button variant="ghost" size="sm" aria-label={'Open ' + format(day, 'PPPP')} onClick={() => onDay(day)}>
                <span className="text-muted-foreground">{format(day, 'EEE')}</span>
                <span className={cn('grid size-6 place-items-center rounded-full', isSameDay(today, day) && 'bg-primary text-primary-foreground')}>
                  {format(day, 'd')}
                </span>
              </Button>
            ) : (
              <span className={cn('text-sm font-medium', isSameDay(today, day) && 'text-primary')}>{format(day, 'EEEE, MMMM d')}</span>
            )}
          </div>
        ))}
        {TIMES.map((index) => {
          const hour = Math.floor(index / 2)
          const minute = index % 2 * 30
          return (
            <Fragment key={index}>
              <div style={{ minHeight: SLOT_HEIGHT }} className="sticky left-0 z-10 border-r bg-background p-1.5 text-right text-[11px] tabular-nums text-muted-foreground">
                {minute === 0 ? (hour % 12 || 12) + (hour < 12 ? ' AM' : ' PM') : null}
              </div>
              {days.map((day, dayIndex) => {
                const events = groups.get(dayKey(day) + ':' + index) ?? []
                const slot = new Date(day)
                slot.setHours(hour, minute, 0, 0)
                const canBook = onBook && slot > today && slot.getHours() === hour && slot.getMinutes() === minute
                return (
                  <div key={dayKey(day)} className={cn(
                    'relative min-w-0 space-y-0.5 border-b p-0.5',
                    dayIndex < days.length - 1 && 'border-r',
                    minute === 0 && 'border-b-dashed border-b-border/60',
                    isSameDay(today, day) && 'bg-primary/[0.035]'
                  )}>
                    {events.length ? events.map((event) => (
                      <CalendarEvent key={event.id} appointment={event} onDetails={onDetails} />
                    )) : canBook ? (
                      <button
                        type="button"
                        tabIndex={-1}
                        aria-label={'Book a viewing on ' + format(slot, 'PPPP p')}
                        onClick={() => onBook?.(slot)}
                        className="group absolute inset-0 flex w-full items-center justify-center text-primary hover:bg-primary/10 focus-visible:bg-primary/10 focus-visible:outline-none"
                      >
                        <Plus className="size-3 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
                      </button>
                    ) : null}
                  </div>
                )
              })}
            </Fragment>
          )
        })}
      </div>
    </div>
  )
}

export function MonthGrid({ days, month, appointments, onDay, onDetails }: GridProps & { month: Date }) {
  const groups = useMemo(() => groupAppointments(appointments, dayKey), [appointments])
  const today = new Date()

  return (
    <div className="min-h-0 flex-1 overflow-auto" tabIndex={0} aria-label="Month grid">
      <div className="grid min-h-full min-w-[44rem] grid-cols-7 grid-rows-[auto_repeat(6,minmax(7rem,1fr))]">
        {WEEKDAYS.map((weekday) => (
          <div key={weekday} className="border-b py-2 text-center text-xs font-medium text-muted-foreground">{weekday}</div>
        ))}
        {days.map((day, index) => {
          const events = groups.get(dayKey(day)) ?? []
          return (
            <div key={dayKey(day)} className={cn(
              'min-h-28 min-w-0 space-y-1 border-b p-1.5',
              index % 7 !== 6 && 'border-r',
              index >= days.length - 7 && 'border-b-0',
              !isSameMonth(day, month) && 'bg-muted/35'
            )}>
              <Button
                variant={isSameDay(today, day) ? 'default' : 'ghost'}
                size="icon"
                className={cn('size-7 rounded-full', !isSameMonth(day, month) && 'text-muted-foreground')}
                aria-label={'Open ' + format(day, 'PPPP')}
                onClick={() => onDay(day)}
              >
                {format(day, 'd')}
              </Button>
              {events.slice(0, 2).map((event) => (
                <CalendarEvent key={event.id} appointment={event} onDetails={onDetails} />
              ))}
              {events.length > 2 && (
                <Button variant="ghost" size="sm" className="h-6 px-1.5 text-xs" onClick={() => onDay(day)}>
                  +{events.length - 2} more
                </Button>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function AppointmentList({ appointments, onDetails, empty }: ViewsProps & { empty: boolean }) {
  const groups = useMemo(() => groupAppointments(appointments, dayKey), [appointments])

  if (empty && !appointments.length) {
    return (
      <div className="flex flex-col items-center gap-2 px-4 py-16 text-center">
        <CalendarClock className="size-6 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">No upcoming viewings match this view.</p>
      </div>
    )
  }

  return (
    <div className="divide-y">
      {Array.from(groups, ([key, events]) => (
        <section key={key}>
          <h2 className="bg-muted/30 px-4 py-2 text-xs font-medium text-muted-foreground">
            {format(new Date(events[0].scheduled_at), 'EEEE, MMMM d')}
          </h2>
          <ul className="divide-y">
            {events.map((event) => (
              <li key={event.id}>
                <button type="button" onClick={() => onDetails(event)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:gap-5">
                  <span className="w-16 shrink-0 text-xs tabular-nums text-muted-foreground sm:w-20">{format(new Date(event.scheduled_at), 'p')}</span>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{event.lead_name}</span>
                  <StatusBadge status={event.status} />
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
