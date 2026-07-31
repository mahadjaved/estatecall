'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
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
import { createClient } from '@/lib/supabase/client'
import { getAccessibleBusiness } from '@/lib/business/access'
import {
  useUnreadNotifications,
  announceUnreadNotificationsChanged,
} from '@/hooks/use-unread-notifications'
import { addToast } from '@/lib/toast-store'
import { useModuleAccess } from '@/hooks/use-business-access'
import { format } from 'date-fns'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'

interface AppNotification {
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

const typeStyles: Record<string, string> = {
  ticket: 'bg-violet-500/15 text-violet-600 dark:text-violet-300',
  appointment: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300',
  reschedule: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  whatsapp: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300',
  message: 'bg-sky-500/15 text-sky-600 dark:text-sky-300',
}

function hrefForNotification(n: AppNotification): string | null {
  switch (n.type) {
    case 'ticket':
      return n.ref_id ? `/admin/tickets?id=${n.ref_id}` : '/admin/tickets'
    case 'appointment':
    case 'reschedule':
      return '/admin/appointments'
    case 'whatsapp':
    case 'message':
      return n.ref_id ? `/admin/whatsapp?contact=${n.ref_id}` : '/admin/whatsapp'
    default:
      return null
  }
}

/** Rows fetched per request — both the first page and each scroll append. */
const PAGE_SIZE = 15

export function NotificationsBell({ className }: { className?: string }) {
  const unreadCount = useUnreadNotifications()
  const { canEdit } = useModuleAccess('notifications')
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<AppNotification[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [exhausted, setExhausted] = useState(false)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  // Guards against a scroll event firing another fetch while one is in
  // flight — state updates are async and would let duplicates through.
  const fetchingRef = useRef(false)

  /**
   * Fetch one page. `offset` 0 replaces the list (panel opened), anything
   * higher appends (scrolled to the bottom).
   */
  const load = useCallback(async (offset: number) => {
    if (fetchingRef.current) return
    fetchingRef.current = true
    if (offset === 0) setLoading(true)
    else setLoadingMore(true)

    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      const business = await getAccessibleBusiness(supabase, user, 'id')
      if (!business) return
      const { data } = await supabase
        .from('notifications')
        .select('*')
        .eq('business_id', business.id)
        .order('created_at', { ascending: false })
        .range(offset, offset + PAGE_SIZE - 1)

      const page = (data ?? []) as AppNotification[]
      // A short page means the table is exhausted, which is what hides the
      // "View all" link — the panel is now showing everything.
      setExhausted(page.length < PAGE_SIZE)
      setItems((prev) => {
        if (offset === 0) return page
        // De-duplicate: a notification arriving between pages shifts every
        // row down one, which would otherwise repeat an id across pages.
        const seen = new Set(prev.map((n) => n.id))
        return [...prev, ...page.filter((n) => !seen.has(n.id))]
      })
    } finally {
      fetchingRef.current = false
      setLoading(false)
      setLoadingMore(false)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    // Reset paging each time the panel opens so it never reopens mid-list.
    setItems([])
    setExhausted(false)
    void load(0)
  }, [open, load])

  const onScroll = useCallback(() => {
    const element = scrollRef.current
    if (!element || exhausted || fetchingRef.current) return
    const remaining = element.scrollHeight - element.scrollTop - element.clientHeight
    if (remaining < 120) void load(items.length)
  }, [exhausted, items.length, load])

  const markRead = async (id: string) => {
    if (!canEdit) return
    const supabase = createClient()
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('id', id)
    if (error) return
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)))
    announceUnreadNotificationsChanged()
  }

  /**
   * Mark every unread notification read — not just the pages loaded so far.
   *
   * The filter is `business_id` + `is_read = false` with no id list, so the
   * write covers rows the panel has never fetched. Nothing here needs to know
   * how far the user scrolled.
   *
   * The local state update is applied only after the write succeeds. Doing it
   * unconditionally (as this used to) meant an RLS rejection still cleared the
   * dots, and the unread rows reappeared on the next open.
   */
  const markAll = async () => {
    if (!canEdit) return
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

    setItems((prev) => prev.map((n) => ({ ...n, is_read: true })))
    // The badge count lives in useUnreadNotifications; without this it keeps
    // the pre-write value for up to 15s and looks like nothing happened.
    announceUnreadNotificationsChanged()
  }

  const openNotification = async (n: AppNotification) => {
    setOpen(false)
    if (!n.is_read) await markRead(n.id)
    const href = hrefForNotification(n)
    if (href) router.push(href)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          className={cn(
            'relative rounded-xl w-9 h-9 border border-input bg-background shadow-soft',
            className
          )}
          aria-label="Notifications"
        >
          <Bell className="h-[1.2rem] w-[1.2rem]" />
          {unreadCount > 0 && (
            <span className="notification-badge absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full text-[10px] font-semibold flex items-center justify-center ring-2 ring-background">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 p-0">
        <div className="flex items-center justify-between px-4 py-3">
          <span className="text-sm font-semibold">Notifications</span>
          <div className="flex items-center gap-2">
            {unreadCount > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-destructive/15 text-destructive">
                {unreadCount} unread
              </span>
            )}
            <button
              type="button"
              onClick={markAll}
              disabled={!canEdit || unreadCount === 0}
              className="text-[11px] flex items-center gap-1 text-muted-foreground hover:text-foreground disabled:opacity-40"
              aria-label="Mark all as read"
            >
              <Check className="w-3.5 h-3.5" /> Mark all
            </button>
          </div>
        </div>
        <div ref={scrollRef} onScroll={onScroll} className="max-h-[28rem] overflow-y-auto border-t">
          {loading ? (
            <div className="flex items-center justify-center py-10">
              <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
            </div>
          ) : items.length === 0 ? (
            <div className="text-center py-10">
              <Bell className="w-8 h-8 mx-auto mb-2 text-muted-foreground/40" />
              <p className="text-[13px] font-medium text-muted-foreground">No notifications</p>
              <p className="text-[12px] mt-1 text-muted-foreground/70">You&apos;re all caught up!</p>
            </div>
          ) : (
            items.map((n) => {
              const Icon = typeIcons[n.type] || Bell
              const style = typeStyles[n.type] || 'bg-muted text-muted-foreground'
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => openNotification(n)}
                  className={cn(
                    'flex w-full items-start gap-3 px-4 py-3 text-left border-b last:border-0 transition-colors hover:bg-muted/40',
                    !n.is_read && 'bg-muted/30'
                  )}
                >
                  <div className={cn('w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5', style)}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-semibold text-foreground truncate">{n.title}</span>
                      {!n.is_read && <span className="w-2 h-2 rounded-full shrink-0 bg-primary" />}
                    </div>
                    {n.description && (
                      <p className="text-[12px] mt-0.5 text-muted-foreground line-clamp-2">{n.description}</p>
                    )}
                    <p className="text-[11px] mt-1 text-muted-foreground/70">
                      {format(new Date(n.created_at), 'MMM d, h:mm a')}
                    </p>
                  </div>
                </button>
              )
            })
          )}

          {loadingMore && (
            <div className="flex items-center justify-center py-3">
              <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
            </div>
          )}
        </div>

        {/* "View all" is only a way to reach the rows this panel is not
            showing. Once scrolling has loaded them all, it leads nowhere new,
            so it goes away. */}
        {!loading && !exhausted && (
          <div className="border-t p-2">
            <Button asChild variant="ghost" className="w-full text-sm">
              <Link href="/admin/notifications">View all</Link>
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
