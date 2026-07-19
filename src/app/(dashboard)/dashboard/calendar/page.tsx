'use client'

import { useState, useEffect, useCallback } from 'react'
import { motion } from 'framer-motion'
import { createClient } from '@/lib/supabase/client'
import { ChevronLeft, ChevronRight, Clock, CheckCircle, AlertCircle, CreditCard, CalendarDays } from 'lucide-react'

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

interface CalendarDay {
  date: Date
  isCurrentMonth: boolean
  isToday: boolean
  isSelected: boolean
  appointments: Appointment[]
}

export default function CalendarPage() {
  const [currentDate, setCurrentDate] = useState(new Date())
  const [selectedDate, setSelectedDate] = useState(new Date())
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [loading, setLoading] = useState(true)

  const fetchAppointments = useCallback(async () => {
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      const { data: business } = await supabase
        .from('businesses')
        .select('id')
        .eq('user_id', user.id)
        .single()

      if (!business) return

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
    } catch (error) {
      console.error('Error fetching appointments:', error)
    } finally {
      setLoading(false)
    }
  }, [currentDate])

  useEffect(() => {
    fetchAppointments()
  }, [fetchAppointments])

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
      confirmed: todayAppointments.filter(a => a.status === 'confirmed' || a.status === 'scheduled').length,
      pending: todayAppointments.filter(a => a.status === 'pending').length,
      unpaid: todayAppointments.filter(a => a.status === 'scheduled').length,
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

  const getUpcomingAppointments = () => {
    const now = new Date()
    const thirtyDaysLater = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)
    return appointments
      .filter(apt => {
        const aptDate = new Date(apt.scheduled_at)
        return aptDate >= now && aptDate <= thirtyDaysLater && apt.status !== 'cancelled'
      })
      .sort((a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime())
      .slice(0, 10)
  }

  const formatTime = (dateStr: string) => {
    const date = new Date(dateStr)
    return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
  }

  const formatDate = (date: Date) => {
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  }

  const navigateMonth = (direction: 'prev' | 'next') => {
    const newDate = new Date(currentDate)
    newDate.setMonth(newDate.getMonth() + (direction === 'next' ? 1 : -1))
    setCurrentDate(newDate)
  }

  const goToToday = () => {
    setCurrentDate(new Date())
    setSelectedDate(new Date())
  }

  const stats = getTodayStats()
  const selectedDayAppointments = getSelectedDayAppointments()
  const upcomingAppointments = getUpcomingAppointments()
  const days = getDaysInMonth(currentDate)

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center">
          <div className="w-8 h-8 border-2 border-[var(--teal-500)] border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
          <p className="text-sm" style={{ color: 'var(--text-3)' }}>Loading calendar...</p>
        </div>
      </div>
    )
  }

  const statCards = [
    { label: "Today's Total", value: stats.total, icon: Clock, color: 'var(--teal-600)' },
    { label: 'Confirmed', value: stats.confirmed, icon: CheckCircle, color: '#059669' },
    { label: 'Pending', value: stats.pending, icon: AlertCircle, color: '#d97706' },
    { label: 'Unpaid Today', value: stats.unpaid, icon: CreditCard, color: '#dc2626' },
  ]

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>Schedule</h1>
        <p className="text-sm mt-0.5" style={{ color: 'var(--text-3)' }}>Manage your viewing calendar</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((card, i) => {
          const Icon = card.icon
          return (
            <motion.div
              key={card.label}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }}
              className="stat-card p-4"
            >
              <div className="flex items-center justify-between mb-3">
                <span className="text-[12px] font-medium" style={{ color: 'var(--text-3)' }}>
                  {card.label}
                </span>
                <div
                  className="w-8 h-8 rounded-lg flex items-center justify-center"
                  style={{ background: `${card.color}15` }}
                >
                  <Icon className="w-4 h-4" style={{ color: card.color }} />
                </div>
              </div>
              <div className="text-2xl font-bold" style={{ color: 'var(--text-1)' }}>
                {card.value}
              </div>
            </motion.div>
          )
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 card-surface p-6">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-1)' }}>
              {currentDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
            </h2>
            <div className="flex items-center gap-2">
              <button
                onClick={() => navigateMonth('prev')}
                className="btn-secondary !px-2 !py-1.5"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={goToToday}
                className="btn-secondary !px-3 !py-1.5 !text-[12px]"
              >
                Today
              </button>
              <button
                onClick={() => navigateMonth('next')}
                className="btn-secondary !px-2 !py-1.5"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-px mb-2">
            {['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'].map(day => (
              <div key={day} className="text-center text-[11px] font-semibold py-2 uppercase tracking-wide" style={{ color: 'var(--text-3)' }}>
                {day}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-px">
            {days.map((day, index) => (
              <button
                key={index}
                onClick={() => setSelectedDate(day.date)}
                className={`relative h-20 p-1.5 text-left transition-all duration-150 rounded-lg ${
                  day.isSelected
                    ? 'bg-[var(--teal-600)] text-white ring-2 ring-[var(--teal-400)]'
                    : day.isToday
                    ? 'bg-[var(--teal-50)] ring-1 ring-[var(--teal-300)]'
                    : 'hover:bg-[var(--bg-subtle)]'
                }`}
                style={{
                  color: day.isSelected
                    ? '#ffffff'
                    : day.isCurrentMonth
                    ? 'var(--text-1)'
                    : 'var(--text-4)',
                }}
              >
                <span className={`text-sm font-medium ${
                  day.isSelected
                    ? 'text-white font-bold'
                    : day.isToday
                    ? 'text-[var(--teal-600)] font-bold'
                    : ''
                }`}>
                  {day.date.getDate()}
                </span>
                {day.appointments.length > 0 && (
                  <div className="mt-1 space-y-0.5">
                    {day.appointments.slice(0, 2).map(apt => (
                      <div
                        key={apt.id}
                        className={`text-[9px] px-1 py-0.5 rounded truncate font-medium ${
                          day.isSelected
                            ? 'bg-white/20 text-white'
                            : apt.status === 'confirmed' || apt.status === 'scheduled'
                            ? 'bg-[var(--teal-100)] text-[var(--teal-700)]'
                            : apt.status === 'pending'
                            ? 'bg-amber-100 text-amber-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {apt.lead_name}
                      </div>
                    ))}
                    {day.appointments.length > 2 && (
                      <div className={`text-[9px] font-medium ${day.isSelected ? 'text-white/70' : 'text-[var(--text-3)]'}`}>
                        +{day.appointments.length - 2} more
                      </div>
                    )}
                  </div>
                )}
              </button>
            ))}
          </div>
        </div>

        <div className="card-surface p-6">
          <div className="flex items-center gap-2 mb-4">
            <CalendarDays className="w-4 h-4" style={{ color: 'var(--teal-600)' }} />
            <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-1)' }}>
              {selectedDate.toDateString() === new Date().toDateString() ? "Today's Schedule" : `${formatDate(selectedDate)}'s Schedule`}
            </h2>
          </div>
          <p className="text-[12px] mb-4" style={{ color: 'var(--text-3)' }}>
            {selectedDayAppointments.length} appointment{selectedDayAppointments.length !== 1 ? 's' : ''}
          </p>

          {selectedDayAppointments.length === 0 ? (
            <div className="text-center py-8">
              <div className="w-12 h-12 rounded-xl mx-auto mb-3 flex items-center justify-center" style={{ background: 'var(--bg-subtle)' }}>
                <Clock className="w-6 h-6" style={{ color: 'var(--text-4)' }} />
              </div>
              <p className="text-[13px] font-medium" style={{ color: 'var(--text-3)' }}>No appointments</p>
              <p className="text-[11px] mt-1" style={{ color: 'var(--text-4)' }}>for this day</p>
            </div>
          ) : (
            <div className="space-y-3">
              {selectedDayAppointments.map(apt => (
                <div
                  key={apt.id}
                  className="p-3 rounded-xl transition-all duration-150 hover:shadow-sm"
                  style={{
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[13px] font-semibold" style={{ color: 'var(--text-1)' }}>
                      {formatTime(apt.scheduled_at)}
                    </span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                        apt.status === 'confirmed' || apt.status === 'scheduled'
                          ? 'bg-emerald-100 text-emerald-700'
                          : apt.status === 'pending'
                          ? 'bg-amber-100 text-amber-700'
                          : apt.status === 'cancelled'
                          ? 'bg-red-100 text-red-600'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {apt.status}
                    </span>
                  </div>
                  <div className="text-[13px] font-medium" style={{ color: 'var(--text-1)' }}>{apt.lead_name}</div>
                  {apt.notes && (
                    <div className="text-[11px] mt-1 line-clamp-2" style={{ color: 'var(--text-3)' }}>{apt.notes}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="card-surface p-6">
        <div className="flex items-center gap-2 mb-4">
          <Clock className="w-4 h-4" style={{ color: 'var(--teal-600)' }} />
          <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-1)' }}>Upcoming - Next 30 Days</h2>
        </div>
        <p className="text-[12px] mb-4" style={{ color: 'var(--text-3)' }}>
          {upcomingAppointments.length} scheduled
        </p>

        {upcomingAppointments.length === 0 ? (
          <div className="text-center py-8">
            <div className="w-12 h-12 rounded-xl mx-auto mb-3 flex items-center justify-center" style={{ background: 'var(--bg-subtle)' }}>
              <CalendarDays className="w-6 h-6" style={{ color: 'var(--text-4)' }} />
            </div>
            <p className="text-[13px] font-medium" style={{ color: 'var(--text-3)' }}>No upcoming appointments</p>
            <p className="text-[11px] mt-1" style={{ color: 'var(--text-4)' }}>in the next 30 days</p>
          </div>
        ) : (
          <div className="space-y-2">
            {upcomingAppointments.map(apt => {
              const aptDate = new Date(apt.scheduled_at)
              const dayName = aptDate.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase()
              const dayNum = aptDate.getDate()
              const monthName = aptDate.toLocaleDateString('en-US', { month: 'short' }).toUpperCase()

              return (
                <div
                  key={apt.id}
                  className="flex items-center gap-4 p-3 rounded-xl transition-all duration-150 hover:shadow-sm"
                  style={{
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div className="text-center min-w-[44px]">
                    <div className="text-[9px] font-bold uppercase tracking-wider" style={{ color: 'var(--teal-600)' }}>{dayName}</div>
                    <div className="text-xl font-bold leading-tight" style={{ color: 'var(--text-1)' }}>{dayNum}</div>
                    <div className="text-[9px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>{monthName}</div>
                  </div>
                  <div className="flex-1 min-w-0 border-l pl-4" style={{ borderColor: 'var(--border)' }}>
                    <div className="text-[13px] font-semibold" style={{ color: 'var(--text-1)' }}>{apt.lead_name}</div>
                    <div className="text-[12px]" style={{ color: 'var(--text-3)' }}>
                      {formatTime(apt.scheduled_at)} - {apt.notes || 'Appointment'}
                    </div>
                  </div>
                  <span
                    className={`text-[10px] px-2.5 py-1 rounded-full font-semibold ${
                      apt.status === 'confirmed' || apt.status === 'scheduled'
                        ? 'bg-emerald-100 text-emerald-700'
                        : apt.status === 'pending'
                        ? 'bg-amber-100 text-amber-700'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {apt.status}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
