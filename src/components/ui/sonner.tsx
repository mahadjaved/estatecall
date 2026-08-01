'use client'

import { useTheme } from 'next-themes'
import { Toaster as Sonner } from 'sonner'

type ToasterProps = React.ComponentProps<typeof Sonner>

/**
 * Toast renderer — shadcn's Sonner component, kept at its defaults.
 *
 * The only deviation is `position="top-right"`, matching where toasts have
 * always appeared in this app. Everything else — the surface, the built-in
 * type icons, the spacing, the close affordance on hover — is Sonner's stock
 * styling driven by the theme tokens, so a toast looks like every other shadcn
 * surface rather than a bespoke card.
 *
 * `richColors` is deliberately left off. It floods the whole toast with a
 * semantic background; the stock treatment keeps the card neutral and lets the
 * icon carry the meaning, which is the shadcn default.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = 'system' } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps['theme']}
      position="top-right"
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            'group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg',
          description: 'group-[.toast]:text-muted-foreground',
          actionButton:
            'group-[.toast]:bg-primary group-[.toast]:text-primary-foreground',
          cancelButton:
            'group-[.toast]:bg-muted group-[.toast]:text-muted-foreground',
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
