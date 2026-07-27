'use client'

import { useState, useEffect, useCallback } from 'react'
import { createClient } from '@/lib/supabase/client'
import { format } from 'date-fns'
import {
  Bell,
  MessageSquare,
  Calendar,
  Clock,
  Loader2,
  Check,
} from 'lucide-react'

interface Notification {
  id: string
  business_id: string
  type: string
  title: string
  description: string | null
  is_read: boolean
  ref_id: string | null
  created_at: string
}

const typeIcons: Record<string, typeof Bell> = {
  ticket: MessageSquare,
  appointment: Calendar,
  reschedule: Clock,
}

const typeColors: Record<string, { bg: string; color: string }> = {
  ticket: { bg: '#ede9fe', color: '#7c3aed' },
  appointment: { bg: '#eef2ff', color: '#4f46e5' },
  reschedule: { bg: '#fef3c7', color: '#d97706' },
}

const filterTabs = ['all', 'ticket', 'appointment', 'reschedule'] as const
type FilterTab = (typeof filterTabs)[number]

export default function NotificationsPage() {
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<FilterTab>('all')

  const fetchNotifications = useCallback(async () => {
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
      .from('notifications')
      .select('*')
      .eq('business_id', business.id)
      .order('created_at', { ascending: false })
      .limit(100)

    if (filter !== 'all') {
      query = query.eq('type', filter)
    }

    const { data } = await query
    setNotifications((data ?? []) as Notification[])
    setLoading(false)
  }, [filter])

  useEffect(() => {
    fetchNotifications()
  }, [fetchNotifications])

  const markAsRead = async (id: string) => {
    const supabase = createClient()
    await supabase.from('notifications').update({ is_read: true }).eq('id', id)
    setNotifications((prev) => prev.map((n) => n.id === id ? { ...n, is_read: true } : n))
  }

  const markAllRead = async () => {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    const { data: business } = await supabase.from('businesses').select('id').eq('user_id', user.id).single()
    if (!business) return
    await supabase.from('notifications').update({ is_read: true }).eq('business_id', business.id).eq('is_read', false)
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })))
  }

  const unreadCount = notifications.filter((n) => !n.is_read).length

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>Notifications</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-3)' }}>Stay updated on tickets and appointments</p>
        </div>
        <div className="flex items-center gap-3">
          {unreadCount > 0 && (
            <span className="px-2.5 py-1 rounded-full text-[11px] font-bold" style={{ background: '#fee2e2', color: '#991b1b' }}>
              {unreadCount} unread
            </span>
          )}
          {unreadCount > 0 && (
            <button onClick={markAllRead} className="btn-secondary text-[12px]">
              <Check className="w-3.5 h-3.5" /> Mark all read
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        {filterTabs.map((tab) => (
          <button
            key={tab}
            onClick={() => setFilter(tab)}
            className="px-3 py-1.5 rounded-lg text-[12px] font-medium transition-all"
            style={filter === tab ? { background: 'var(--teal-700)', color: '#fff' } : { color: 'var(--text-3)' }}
          >
            {tab === 'all' ? 'All' : tab.charAt(0).toUpperCase() + tab.slice(1)}
          </button>
        ))}
      </div>

      <div className="card-surface overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-5 h-5 animate-spin" style={{ color: 'var(--text-3)' }} />
          </div>
        ) : notifications.length === 0 ? (
          <div className="text-center py-16">
            <Bell className="w-10 h-10 mx-auto mb-3" style={{ color: 'var(--text-4)' }} />
            <p className="text-[13px] font-medium" style={{ color: 'var(--text-3)' }}>No notifications</p>
            <p className="text-[12px] mt-1" style={{ color: 'var(--text-4)' }}>You&apos;re all caught up!</p>
          </div>
        ) : (
          <div>
            {notifications.map((notif) => {
              const Icon = typeIcons[notif.type] || Bell
              const colors = typeColors[notif.type] || { bg: '#f3f4f6', color: '#6b7280' }
              return (
                <div
                  key={notif.id}
                  onClick={() => !notif.is_read && markAsRead(notif.id)}
                  className="flex items-start gap-4 px-5 py-4 border-b last:border-0 transition-colors"
                  style={{
                    borderColor: 'hsl(var(--divider))',
                    background: notif.is_read ? 'transparent' : 'var(--bg-raised)',
                    cursor: notif.is_read ? 'default' : 'pointer',
                  }}
                >
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                    style={{ background: colors.bg }}
                  >
                    <Icon className="w-4 h-4" style={{ color: colors.color }} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-semibold" style={{ color: 'var(--text-1)' }}>{notif.title}</span>
                      {!notif.is_read && (
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: 'var(--teal-500)' }} />
                      )}
                    </div>
                    {notif.description && (
                      <p className="text-[12px] mt-0.5" style={{ color: 'var(--text-3)' }}>{notif.description}</p>
                    )}
                    <p className="text-[11px] mt-1" style={{ color: 'var(--text-4)' }}>
                      {format(new Date(notif.created_at), 'MMM d, yyyy h:mm a')}
                    </p>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
