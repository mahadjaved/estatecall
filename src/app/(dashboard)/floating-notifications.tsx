'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { X, CheckCircle2, Info, AlertTriangle, AlertCircle } from 'lucide-react'
import { subscribeToasts, removeToast, addToast, type Toast } from '@/lib/toast-store'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'

const typeConfig: Record<string, { icon: React.ElementType; color: string; bg: string; border: string }> = {
  success: { icon: CheckCircle2, color: 'text-emerald-500', bg: 'bg-emerald-500/10', border: 'border-emerald-500/20' },
  info: { icon: Info, color: 'text-primary', bg: 'bg-primary/10', border: 'border-primary/20' },
  warning: { icon: AlertTriangle, color: 'text-amber-500', bg: 'bg-amber-500/10', border: 'border-amber-500/20' },
  error: { icon: AlertCircle, color: 'text-destructive', bg: 'bg-destructive/10', border: 'border-destructive/20' },
}

const seenNotificationIds = new Set<string>()

export default function FloatingNotifications() {
  const [toasts, setToasts] = useState<Toast[]>([])
  const mountedAtRef = useRef<string>(new Date().toISOString())

  useEffect(() => {
    return subscribeToasts(setToasts)
  }, [])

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
        const { data: owned } = await supabase
          .from('businesses')
          .select('id')
          .eq('user_id', user.id)
          .limit(1)
          .maybeSingle()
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

      if (data) {
        data.forEach((n: { id: string; type: string; title: string; description: string | null }) => {
          if (!seenNotificationIds.has(n.id)) {
            seenNotificationIds.add(n.id)
            addToast({
              title: n.title,
              description: n.description || undefined,
              type: n.type === 'whatsapp' ? 'success' : 'info',
              variant: 'compact',
              duration: 5000,
            })
          }
        })
      }
    } catch {}
  }, [])

  useEffect(() => {
    pollNotifications()
    const interval = setInterval(pollNotifications, 15000)
    return () => clearInterval(interval)
  }, [pollNotifications])

  return (
    <div className="fixed top-6 right-6 z-[9999] flex flex-col gap-3 pointer-events-none max-w-sm w-full px-4">
      <AnimatePresence mode="popLayout">
        {toasts.map((toast) => {
          const config = typeConfig[toast.type] || typeConfig.info
          const Icon = config.icon

          return (
            <motion.div
              key={toast.id}
              layout
              initial={{ opacity: 0, x: 50, scale: 0.9 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 50, scale: 0.9 }}
              className={cn(
                "pointer-events-auto w-full bg-card border rounded-xl shadow-2xl overflow-hidden flex",
                config.border
              )}
            >
              <div className={cn("w-1.5 shrink-0", config.color.replace('text-', 'bg-'))} />
              <div className="flex-1 p-4 flex items-start gap-3">
                 <div className={cn("w-8 h-8 rounded-lg flex items-center justify-center shrink-0", config.bg)}>
                    <Icon className={cn("w-5 h-5", config.color)} />
                 </div>
                 <div className="flex-1 min-w-0 pt-1">
                    <p className="text-sm font-bold leading-none">{toast.title}</p>
                    {toast.description && (
                      <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">{toast.description}</p>
                    )}
                 </div>
                 <button 
                    onClick={() => removeToast(toast.id)}
                    className="p-1 hover:bg-muted rounded-md transition-colors text-muted-foreground"
                 >
                    <X className="w-4 h-4" />
                 </button>
              </div>
            </motion.div>
          )
        })}
      </AnimatePresence>
    </div>
  )
}
