type ToastType = 'success' | 'info' | 'warning' | 'error'
type ToastVariant = 'full' | 'compact'

interface Toast {
  id: string
  title: string
  description?: string
  type: ToastType
  variant: ToastVariant
  duration?: number
}

type ToastListener = (toasts: Toast[]) => void

let toasts: Toast[] = []
let listeners: ToastListener[] = []
let idCounter = 0

function notify() {
  listeners.forEach((fn) => fn([...toasts]))
}

export function addToast(opts: { title: string; description?: string; type?: ToastType; variant?: ToastVariant; duration?: number }) {
  const toast: Toast = {
    id: `toast_${++idCounter}_${Date.now()}`,
    title: opts.title,
    description: opts.description,
    type: opts.type || 'success',
    variant: opts.variant || 'full',
    duration: opts.duration || (opts.variant === 'compact' ? 3000 : 7000),
  }
  toasts = [...toasts, toast]
  notify()

  setTimeout(() => {
    removeToast(toast.id)
  }, toast.duration)

  return toast.id
}

export function removeToast(id: string) {
  toasts = toasts.filter((t) => t.id !== id)
  notify()
}

export function subscribeToasts(fn: ToastListener) {
  listeners.push(fn)
  return () => {
    listeners = listeners.filter((l) => l !== fn)
  }
}

export function getToasts() {
  return [...toasts]
}

export type { Toast, ToastType, ToastVariant }
