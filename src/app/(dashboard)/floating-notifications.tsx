'use client'

/**
 * Surfaces new workspace notifications as toasts.
 *
 * This file used to do two jobs: poll for notifications *and* render the toast
 * stack itself (a framer-motion list driven by a hand-rolled store). Rendering
 * is now Sonner's — mounted once as `<Toaster />` in the root layout — so only
 * the polling remains.
 */

import { useEffect, useCallback, useRef } from 'react'
import { addToast } from '@/lib/toast-store'
import { createClient } from '@/lib/supabase/client'
import { getAccessibleBusiness } from '@/lib/business/access'

/** Ids already shown, so a row is not re-toasted on the next poll. */
const seenNotificationIds = new Set<string>()

export default function FloatingNotifications() {
  // Only notifications created after this component mounted are toasted;
  // otherwise every unread row would pop on each page load.
  const mountedAtRef = useRef<string>(new Date().toISOString())

  const pollNotifications = useCallback(async () => {
    try {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      // Prefer membership-aware lookup so team members also get toasts.
      let businessId: string | null = null
      const { data: membership } = await supabase
        .from('business_members')
        .select('business_id')
        .eq('user_id', user.id)
        .order('joined_at', { ascending: true })
        .limit(1)
        .maybeSingle()
      if (membership?.business_id) {
        businessId = membership.business_id as string
      } else {
        const owned = await getAccessibleBusiness(supabase, user, 'id')
        businessId = owned?.id ?? null
      }
      if (!businessId) return

      const { data } = await supabase
        .from('notifications')
        .select('id, type, title, description')
        .eq('business_id', businessId)
        .in('type', ['appointment', 'reschedule', 'ticket', 'whatsapp'])
        .eq('is_read', false)
        .gte('created_at', mountedAtRef.current)
        .order('created_at', { ascending: false })
        .limit(5)

      if (!data) return

      data.forEach((n: { id: string; type: string; title: string; description: string | null }) => {
        if (seenNotificationIds.has(n.id)) return
        seenNotificationIds.add(n.id)
        addToast({
          title: n.title,
          description: n.description || undefined,
          type: n.type === 'whatsapp' ? 'success' : 'info',
          variant: 'compact',
          duration: 5000,
        })
      })
    } catch {
      // Polling is best-effort; a failed cycle just retries in 15s.
    }
  }, [])

  useEffect(() => {
    pollNotifications()
    const interval = setInterval(pollNotifications, 15000)
    return () => clearInterval(interval)
  }, [pollNotifications])

  return null
}
