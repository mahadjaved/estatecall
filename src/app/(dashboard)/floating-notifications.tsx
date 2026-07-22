'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { X, CheckCircle2, Info, AlertTriangle, AlertCircle, Calendar } from 'lucide-react'
import { subscribeToasts, removeToast, addToast, type Toast } from '@/lib/toast-store'
import { createClient } from '@/lib/supabase/client'

const typeConfig: Record<string, { icon: React.ElementType; color: string }> = {
  success: { icon: CheckCircle2, color: '#059669' },
  info: { icon: Info, color: '#4f46e5' },
  warning: { icon: AlertTriangle, color: '#d97706' },
  error: { icon: AlertCircle, color: '#dc2626' },
}

const seenNotificationIds = new Set<string>()

export default function FloatingNotifications() {
  const [toasts, setToasts] = useState<Toast[]>([])
  const mountedAtRef = useRef<string>(new Date().toISOString())

  useEffect(() => {
    return subscribeToasts(setToasts)
  }, [])

  const pollAppointments = useCallback(async () => {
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

      const { data } = await supabase
        .from('notifications')
        .select('id, type, title, description')
        .eq('business_id', business.id)
        .eq('type', 'appointment')
        .eq('is_read', false)
        .gte('created_at', mountedAtRef.current)
        .order('created_at', { ascending: false })
        .limit(3)

      if (data) {
        data.forEach((n: { id: string; title: string; description: string | null }) => {
          if (!seenNotificationIds.has(n.id)) {
            seenNotificationIds.add(n.id)
            addToast({
              title: n.title,
              description: n.description || undefined,
              type: 'info',
              variant: 'compact',
              duration: 5000,
            })
          }
        })
      }
    } catch {
      // ignore
    }
  }, [])

  useEffect(() => {
    pollAppointments()
    const interval = setInterval(pollAppointments, 20000)
    return () => clearInterval(interval)
  }, [pollAppointments])

  return (
    <div className="fixed bottom-6 right-6 z-[9999] flex flex-col gap-3 pointer-events-none max-w-sm">
      <AnimatePresence>
        {toasts.map((toast) => {
          const config = typeConfig[toast.type] || typeConfig.info
          const Icon = config.icon

          if (toast.variant === 'compact') {
            return (
              <motion.div
                key={toast.id}
                initial={{ opacity: 0, y: 10, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, x: 80, scale: 0.95 }}
                transition={{ duration: 0.2 }}
                className="pointer-events-auto flex items-center gap-2.5 px-3 py-2 rounded-lg shadow-md"
                style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)' }}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" style={{ color: config.color }} />
                <span className="text-[12px] font-medium" style={{ color: 'var(--text-1)' }}>
                  {toast.title}
                </span>
                <button
                  onClick={() => removeToast(toast.id)}
                  className="ml-auto w-5 h-5 rounded flex items-center justify-center shrink-0 hover:bg-black/5 transition-colors"
                >
                  <X className="w-3 h-3" style={{ color: 'var(--text-4)' }} />
                </button>
              </motion.div>
            )
          }

          return (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: 20, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 100, scale: 0.95 }}
              transition={{ duration: 0.25 }}
              className="pointer-events-auto w-full rounded-xl overflow-hidden shadow-lg"
              style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)' }}
            >
              <div className="flex items-start gap-3 p-4">
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                  style={{ background: `${config.color}15` }}
                >
                  <Icon className="w-4.5 h-4.5" style={{ color: config.color }} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-semibold" style={{ color: 'var(--text-1)' }}>
                    {toast.title}
                  </p>
                  {toast.description && (
                    <p className="text-[12px] mt-0.5 line-clamp-2" style={{ color: 'var(--text-3)' }}>
                      {toast.description}
                    </p>
                  )}
                </div>
                <button
                  onClick={() => removeToast(toast.id)}
                  className="w-6 h-6 rounded-md flex items-center justify-center shrink-0 hover:bg-black/5 transition-colors"
                >
                  <X className="w-3.5 h-3.5" style={{ color: 'var(--text-4)' }} />
                </button>
              </div>
              <div className="h-0.5" style={{ background: `${config.color}40` }} />
            </motion.div>
          )
        })}
      </AnimatePresence>
    </div>
  )
}
