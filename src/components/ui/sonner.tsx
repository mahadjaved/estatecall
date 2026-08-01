'use client'

import { useTheme } from 'next-themes'
import { Toaster as Sonner } from 'sonner'
import { CheckCircle2, Info, AlertTriangle, AlertCircle, Loader2 } from 'lucide-react'

type ToasterProps = React.ComponentProps<typeof Sonner>

/**
 * Toast renderer — shadcn's Sonner component.
 *
 * Two deliberate choices carried over from the hand-rolled stack this
 * replaced, so the change is not a visual regression:
 *
 *  - top-right placement, matching where toasts used to appear;
 *  - a coloured leading icon per type, which is how success and error were
 *    told apart at a glance.
 *
 * `richColors` is intentionally off: it paints the whole toast in a semantic
 * colour, which would ignore the accent system and look wrong in monochrome.
 * The icon carries the meaning instead, and the surface stays themed.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = 'system' } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps['theme']}
      position="top-right"
      className="toaster group"
      icons={{
        success: <CheckCircle2 className="size-5 text-emerald-500" />,
        info: <Info className="size-5 text-primary" />,
        warning: <AlertTriangle className="size-5 text-amber-500" />,
        error: <AlertCircle className="size-5 text-destructive" />,
        loading: <Loader2 className="size-5 animate-spin text-muted-foreground" />,
      }}
      toastOptions={{
        classNames: {
          toast:
            'group toast group-[.toaster]:bg-card group-[.toaster]:text-card-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg group-[.toaster]:rounded-xl',
          title: 'group-[.toast]:text-sm group-[.toast]:font-semibold',
          description: 'group-[.toast]:text-muted-foreground group-[.toast]:text-xs',
          actionButton:
            'group-[.toast]:bg-primary group-[.toast]:text-primary-foreground',
          cancelButton:
            'group-[.toast]:bg-muted group-[.toast]:text-muted-foreground',
          closeButton:
            'group-[.toast]:bg-card group-[.toast]:text-muted-foreground group-[.toast]:border-border',
        },
      }}
      closeButton
      {...props}
    />
  )
}

export { Toaster }
