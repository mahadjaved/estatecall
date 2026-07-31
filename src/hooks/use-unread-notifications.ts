'use client'

import { useEffect, useState, useCallback } from 'react'
import { createClient } from '@/lib/supabase/client'
import { getAccessibleBusiness } from '@/lib/business/access'

/**
 * Returns the count of unread notifications for the current business.
 * Polls every 15s and refreshes on window focus so badges stay current
 * whether the indicator lives in the sidebar or the top bar.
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
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [fetchCount])

  return unreadCount
}
