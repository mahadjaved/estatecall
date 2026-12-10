'use client'

/**
 * Surfaces new workspace notifications as toasts.
 *
 * This file used to do two jobs: poll for notifications *and* render the toast
 * stack itself (a framer-motion list driven by a hand-rolled store). Rendering
 * is now Sonner's — mounted once as `<Toaster />` in the root layout — so only
 * the polling remains.
 */

import { useEffect } from 'react'
import { addToast } from '@/lib/toast-store'
import { createClient } from '@/lib/supabase/client'
import { useBusinessAccess } from '@/hooks/use-business-access'

export default function FloatingNotifications() {
  const { businessId } = useBusinessAccess()

  useEffect(() => {
    if (!businessId) return
    const supabase = createClient()
    if (!supabase) return
    const controller = new AbortController()
    const mountedAt = new Date().toISOString()
    const seen = new Set<string>()
    let polling = false

    async function pollNotifications() {
      if (document.hidden || polling) return
      polling = true
      try {
        const { data } = await supabase.from('notifications').select('id, type, title, description')
          .eq('business_id', businessId)
          .in('type', ['appointment', 'reschedule', 'ticket', 'whatsapp'])
          .eq('is_read', false)
          .gte('created_at', mountedAt)
          .order('created_at', { ascending: false })
          .limit(5)
          .abortSignal(controller.signal)

        if (controller.signal.aborted) return
        for (const notification of data ?? []) {
          if (seen.has(notification.id)) continue
          seen.add(notification.id)
          addToast({
            title: notification.title,
            description: notification.description || undefined,
            type: notification.type === 'whatsapp' ? 'success' : 'info',
            variant: 'compact',
            duration: 5000,
          })
        }
      } catch {
        // Try again on the next poll.
      } finally {
        polling = false
      }
    }

    const interval = window.setInterval(pollNotifications, 15_000)
    document.addEventListener('visibilitychange', pollNotifications)
    return () => {
      controller.abort()
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', pollNotifications)
    }
  }, [businessId])

  return null
}
