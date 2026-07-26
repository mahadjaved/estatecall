'use client'

import { useState, useEffect, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { createClient } from '@/lib/supabase/client'
import { ChevronLeft, ChevronRight, Clock, CheckCircle, AlertCircle, CreditCard, CalendarDays, Filter, Loader2, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'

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
        <button className="btn-primary h-11 px-6 shadow-sm">
          <Plus className="w-5 h-5 mr-2" />
          Book Viewing
        </button>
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
                          "h-24 sm:h-32 p-2 text-left rounded-xl transition-all border flex flex-col gap-1",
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
                         
                         <div className="flex-1 overflow-hidden space-y-1 mt-1">
                            {day.appointments.slice(0, 3).map(apt => (
                              <div 
                                key={apt.id} 
                                className={cn(
                                  "text-[9px] px-1.5 py-0.5 rounded truncate font-bold uppercase",
                                  day.isSelected ? "bg-white/20 text-white" : "bg-muted text-muted-foreground border shadow-sm"
                                )}
                              >
                                {apt.lead_name}
                              </div>
                            ))}
                            {day.appointments.length > 3 && (
                               <p className={cn("text-[8px] font-bold text-center", day.isSelected ? "text-white/50" : "text-muted-foreground/50")}>
                                  +{day.appointments.length - 3} more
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
    </div>
  )
}
