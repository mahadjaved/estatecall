'use client'

import { useEffect, useState, useCallback } from 'react'
import { createClient } from '@/lib/supabase/client'
import { getAccessibleBusiness } from '@/lib/business/access'

/**
 * Broadcast that the unread count has changed.
 *
 * Marking notifications read happens in the bell, but the count is owned by
 * this hook and rendered in two places (bell + sidebar). Without a nudge both
 * badges keep their stale value until the next 15s poll, which reads as "mark
 * all didn't work". Mirrors the `estatecall:website-state` pattern.
 */
export const UNREAD_NOTIFICATIONS_EVENT = 'estatecall:unread-notifications'

export function announceUnreadNotificationsChanged() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(UNREAD_NOTIFICATIONS_EVENT))
}

/**
 * Returns the count of unread notifications for the current business.
 * Polls every 15s, refreshes on window focus, and re-reads immediately when
 * something announces a change, so badges stay current whether the indicator
 * lives in the sidebar or the top bar.
 */
export function useUnreadNotifications() {
  const [unreadCount, setUnreadCount] = useState(0)

  const fetchCount = useCallback(async () => {
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      const business = await getAccessibleBusiness(supabase, user, 'id')
      if (!business) return
      const { count } = await supabase
        .from('notifications')
        .select('*', { count: 'exact', head: true })
        .eq('business_id', business.id)
        .eq('is_read', false)
      setUnreadCount(count || 0)
    } catch {
      // ignore — badge simply stays at its last value
    }
  }, [])

  useEffect(() => {
    fetchCount()
    const interval = setInterval(fetchCount, 15000)
    return () => clearInterval(interval)
  }, [fetchCount])

  useEffect(() => {
    const onFocus = () => {
      void fetchCount()
    }
    const onChanged = () => {
      void fetchCount()
    }
    window.addEventListener('focus', onFocus)
    window.addEventListener(UNREAD_NOTIFICATIONS_EVENT, onChanged)
    return () => {
      window.removeEventListener('focus', onFocus)
      window.removeEventListener(UNREAD_NOTIFICATIONS_EVENT, onChanged)
    }
  }, [fetchCount])

  return unreadCount
}
