'use client'

import { LoadingRows } from '@/components/dashboard-skeleton'
import { useState, useEffect, useCallback } from 'react'
import { useDashboardNavigation } from '@/components/dashboard-navigation-progress'
import { createClient } from '@/lib/supabase/client'
import { getAccessibleBusiness } from '@/lib/business/access'
import { format } from 'date-fns'
import {
  Bell,
  MessageSquare,
  Calendar,
  Clock,
  Loader2,
  Check,
  MessageCircle,
  Ticket,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useModuleAccess } from '@/hooks/use-business-access'
import { announceUnreadNotificationsChanged } from '@/hooks/use-unread-notifications'
import { addToast } from '@/lib/toast-store'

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
  ticket: Ticket,
  appointment: Calendar,
  reschedule: Clock,
  whatsapp: MessageCircle,
  message: MessageSquare,
}

/** Theme-aware color tokens (no hard-coded light-only pastels). */
const typeStyles: Record<string, string> = {
  ticket: 'bg-violet-500/15 text-violet-600 dark:text-violet-300',
  appointment: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300',
  reschedule: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  whatsapp: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300',
  message: 'bg-sky-500/15 text-sky-600 dark:text-sky-300',
}

const filterTabs = ['all', 'ticket', 'appointment', 'reschedule', 'whatsapp'] as const
type FilterTab = (typeof filterTabs)[number]

function hrefForNotification(n: Notification): string | null {
  switch (n.type) {
    case 'ticket':
      return n.ref_id ? `/admin/tickets?id=${n.ref_id}` : '/admin/tickets'
    case 'appointment':
    case 'reschedule':
      return n.ref_id ? '/admin/appointments?id=' + encodeURIComponent(n.ref_id) : '/admin/appointments'
    case 'whatsapp':
    case 'message':
      return n.ref_id ? `/admin/whatsapp?contact=${n.ref_id}` : '/admin/whatsapp'
    default:
      return null
  }
}

export default function NotificationsPage() {
  const { canEdit } = useModuleAccess('notifications')
  const { navigate } = useDashboardNavigation()
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<FilterTab>('all')
  const [markingAll, setMarkingAll] = useState(false)

  const fetchNotifications = useCallback(async () => {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    const business = await getAccessibleBusiness(supabase, user, 'id')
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
    if (!canEdit) return
    const supabase = createClient()
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('id', id)
    if (error) return
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)))
    announceUnreadNotificationsChanged()
  }

  /** Covers every unread row for the business, not just the ones rendered. */
  const markAllRead = async () => {
    if (!canEdit) return
    setMarkingAll(true)
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      const business = await getAccessibleBusiness(supabase, user, 'id')
      if (!business) return

      const { error } = await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('business_id', business.id)
        .eq('is_read', false)

      if (error) {
        addToast({
          title: 'Could not mark notifications as read',
          description: error.message,
          type: 'error',
        })
        return
      }

      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })))
      // Keeps the sidebar and bell badges from lagging behind by a poll cycle.
      announceUnreadNotificationsChanged()
    } finally {
      setMarkingAll(false)
    }
  }

  const openNotification = (notif: Notification) => {
    const href = hrefForNotification(notif)
    if (href) navigate(href)
    if (!notif.is_read) {
      void markAsRead(notif.id).catch((error) => console.error('Could not mark notification as read', error))
    }
  }

  const unreadCount = notifications.filter((n) => !n.is_read).length

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-bold text-foreground">Notifications</h1>
          <p className="text-sm mt-0.5 text-muted-foreground">
            Stay updated on tickets, appointments, and WhatsApp messages
          </p>
        </div>
        <div className="flex items-center gap-3">
          {unreadCount > 0 && (
            <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-destructive/15 text-destructive">
              {unreadCount} unread
            </span>
          )}
          <button
            onClick={markAllRead}
            disabled={!canEdit || unreadCount === 0 || markingAll}
            className="btn-secondary text-[12px] h-9 disabled:opacity-50"
          >
            {markingAll ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Check className="w-3.5 h-3.5" />
            )}
            Mark as read
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        {filterTabs.map((tab) => (
          <button
            key={tab}
            onClick={() => setFilter(tab)}
            className={cn(
              'px-3 py-1.5 rounded-lg text-[12px] font-medium transition-all',
              filter === tab
                ? 'bg-primary/10 text-primary'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
          >
            {tab === 'all' ? 'All' : tab === 'whatsapp' ? 'WhatsApp' : tab.charAt(0).toUpperCase() + tab.slice(1)}
          </button>
        ))}
      </div>

      <div className="card-surface overflow-hidden">
        {loading ? (
          <LoadingRows label="Loading notifications…" avatars className="rounded-lg border" />
        ) : notifications.length === 0 ? (
          <div className="text-center py-16">
            <Bell className="w-10 h-10 mx-auto mb-3 text-muted-foreground/40" />
            <p className="text-[13px] font-medium text-muted-foreground">No notifications</p>
            <p className="text-[12px] mt-1 text-muted-foreground/70">You&apos;re all caught up!</p>
          </div>
        ) : (
          <div>
            {notifications.map((notif) => {
              const Icon = typeIcons[notif.type] || Bell
              const style = typeStyles[notif.type] || 'bg-muted text-muted-foreground'
              const dest = hrefForNotification(notif)
              return (
                <button
                  key={notif.id}
                  type="button"
                  onClick={() => openNotification(notif)}
                  className={cn(
                    'flex w-full items-start gap-4 px-5 py-4 border-b last:border-0 text-left transition-colors',
                    'hover:bg-muted/40',
                    !notif.is_read && 'bg-muted/30'
                  )}
                  style={{ borderColor: 'hsl(var(--divider))' }}
                >
                  <div
                    className={cn(
                      'w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5',
                      style
                    )}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-semibold text-foreground">{notif.title}</span>
                      {!notif.is_read && (
                        <span className="w-2 h-2 rounded-full shrink-0 bg-primary" />
                      )}
                    </div>
                    {notif.description && (
                      <p className="text-[12px] mt-0.5 text-muted-foreground line-clamp-2">{notif.description}</p>
                    )}
                    <p className="text-[11px] mt-1 text-muted-foreground/70">
                      {format(new Date(notif.created_at), 'MMM d, yyyy h:mm a')}
                      {dest && <span className="ml-2 text-primary/80">Open →</span>}
                    </p>
                  </div>
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
