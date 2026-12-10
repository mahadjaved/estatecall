'use client'

import { createContext, createElement, useContext, useEffect, useState, type ReactNode } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useBusinessAccess } from '@/hooks/use-business-access'

export const UNREAD_NOTIFICATIONS_EVENT = 'estatecall:unread-notifications'
const UnreadContext = createContext(0)

export function announceUnreadNotificationsChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(UNREAD_NOTIFICATIONS_EVENT))
}

export function UnreadNotificationsProvider({ children }: { children: ReactNode }) {
  const { businessId } = useBusinessAccess()
  return businessId
    ? createElement(WorkspaceUnreadNotifications, { key: businessId, businessId }, children)
    : createElement(UnreadContext.Provider, { value: 0 }, children)
}

function WorkspaceUnreadNotifications({ businessId, children }: { businessId: string; children?: ReactNode }) {
  const [unreadCount, setUnreadCount] = useState(0)

  useEffect(() => {
    let request: AbortController | null = null
    const supabase = createClient()
    if (!supabase) return

    async function refresh() {
      if (document.hidden || request) return
      const controller = new AbortController()
      request = controller
      try {
        const { count, error } = await supabase.from('notifications')
          .select('id', { count: 'exact', head: true })
          .eq('business_id', businessId)
          .eq('is_read', false)
          .abortSignal(controller.signal)
        if (!controller.signal.aborted && !error) setUnreadCount(count ?? 0)
      } catch {
        // Keep the existing badge if the next poll fails.
      } finally {
        if (request === controller) request = null
      }
    }

    function invalidate() {
      request?.abort()
      request = null
      void refresh()
    }

    void refresh()
    const interval = window.setInterval(refresh, 15_000)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener(UNREAD_NOTIFICATIONS_EVENT, invalidate)
    return () => {
      request?.abort()
      window.clearInterval(interval)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener(UNREAD_NOTIFICATIONS_EVENT, invalidate)
    }
  }, [businessId])

  return createElement(UnreadContext.Provider, { value: unreadCount }, children)
}

export function useUnreadNotifications() {
  return useContext(UnreadContext)
}
