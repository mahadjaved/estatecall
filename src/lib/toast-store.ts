/**
 * Toast facade over Sonner — shadcn's toast component for Radix-based apps.
 *
 * This used to be a hand-rolled store (module-level array + listener list +
 * setTimeout per toast) rendered by a bespoke framer-motion stack. Sonner
 * already does all of that, better: swipe-to-dismiss, hover-to-pause, stacking,
 * screen-reader announcements, and reduced-motion handling.
 *
 * The `addToast` signature is kept exactly as it was so the ~135 existing call
 * sites did not have to change. Only the rendering moved.
 *
 * shadcn's own Radix "Toast" page now says: "The toast component has been
 * deprecated. Use the sonner component instead." — which is what this does.
 * The Base UI toast is a different primitive stack (@base-ui-components) that
 * this app does not use; adopting it would mean a second primitive library
 * alongside the 16 Radix packages already here.
 */

import { toast as sonner } from 'sonner'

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

/**
 * `compact` is the short-lived confirmation used for routine actions;
 * `full` is the longer-lived variant for things worth reading.
 */
const DURATION: Record<ToastVariant, number> = {
  compact: 3000,
  full: 7000,
}

export function addToast(opts: {
  title: string
  description?: string
  type?: ToastType
  variant?: ToastVariant
  duration?: number
}): string | number {
  const type = opts.type || 'success'
  const variant = opts.variant || 'full'
  const duration = opts.duration || DURATION[variant]

  // Sonner exposes one function per semantic type, which is what gives each
  // toast its icon and colour treatment.
  const emit =
    type === 'error'
      ? sonner.error
      : type === 'warning'
        ? sonner.warning
        : type === 'info'
          ? sonner.info
          : sonner.success

  return emit(opts.title, {
    description: opts.description,
    duration,
  })
}

export function removeToast(id: string | number) {
  sonner.dismiss(id)
}

export type { Toast, ToastType, ToastVariant }
