'use client'

/**
 * Promise-based confirmation built on shadcn's AlertDialog.
 *
 * Replaces `window.confirm`, which renders the browser's own chrome — it
 * showed the raw deployment hostname, ignored the app's theme entirely, and
 * blocked the main thread.
 *
 * The imperative shape is deliberate. The call sites being replaced read:
 *
 *     if (!window.confirm('Delete?')) return
 *
 * so `useConfirm()` returns an async function that keeps that control flow
 * intact rather than forcing every caller to hoist dialog state:
 *
 *     if (!(await confirm({ title: 'Delete?' }))) return
 */

import * as React from 'react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export interface ConfirmOptions {
  title: string
  description?: React.ReactNode
  /** Defaults to "Continue", or "Delete" when destructive. */
  confirmLabel?: string
  cancelLabel?: string
  /** Renders the confirm button in the destructive style. */
  destructive?: boolean
}

interface PendingConfirm extends ConfirmOptions {
  resolve: (value: boolean) => void
}

const ConfirmContext = React.createContext<((options: ConfirmOptions) => Promise<boolean>) | null>(
  null
)

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [pending, setPending] = React.useState<PendingConfirm | null>(null)

  const confirm = React.useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        setPending({ ...options, resolve })
      }),
    []
  )

  // Settling in one place guarantees the promise always resolves, including
  // when the dialog is dismissed with Escape or an overlay click.
  const settle = React.useCallback(
    (result: boolean) => {
      setPending((current) => {
        current?.resolve(result)
        return null
      })
    },
    []
  )

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <AlertDialog open={pending !== null} onOpenChange={(open) => !open && settle(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pending?.title}</AlertDialogTitle>
            {pending?.description ? (
              <AlertDialogDescription asChild>
                <div>{pending.description}</div>
              </AlertDialogDescription>
            ) : null}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => settle(false)}>
              {pending?.cancelLabel ?? 'Cancel'}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => settle(true)}
              className={cn(
                pending?.destructive &&
                  buttonVariants({ variant: 'destructive' })
              )}
            >
              {pending?.confirmLabel ?? (pending?.destructive ? 'Delete' : 'Continue')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ConfirmContext.Provider>
  )
}

/**
 * Returns an async `confirm(options)` that resolves true when the user
 * accepts. Falls back to `window.confirm` if no provider is mounted, so a
 * component rendered outside the dashboard tree still works.
 */
export function useConfirm() {
  const context = React.useContext(ConfirmContext)
  return React.useMemo(
    () =>
      context ??
      (async (options: ConfirmOptions) =>
        typeof window === 'undefined' ? false : window.confirm(options.title)),
    [context]
  )
}
