'use client'

import { DashboardLink } from '@/components/dashboard-navigation-progress'
import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { Eye, Loader2, LockKeyhole } from 'lucide-react'
import { useBusinessAccess } from '@/hooks/use-business-access'
import {
  firstAccessibleHref,
  permissionForHref,
  PERMISSION_DEFINITIONS,
} from '@/lib/permissions'

/**
 * Fails closed for direct URL visits and adds an unambiguous read-only banner.
 * API guards and RLS remain the security boundary; this is the dashboard UX.
 */
export function DashboardAccessGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const { loading, permissions, isOwner, accessFor, refresh } = useBusinessAccess()
  const key = permissionForHref(pathname)

  useEffect(() => {
    const onFocus = () => { void refresh(true) }
    const timer = window.setInterval(() => { void refresh(true) }, 30_000)
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [refresh])

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  const access = key ? accessFor(key) : 'full'
  if (key && access === 'none' && !isOwner) {
    const fallback = firstAccessibleHref(permissions)
    return (
      <main className="flex flex-1 items-center justify-center overflow-auto p-6">
        <div className="max-w-md rounded-2xl border bg-card p-8 text-center shadow-sm">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-muted">
            <LockKeyhole className="h-5 w-5 text-muted-foreground" />
          </span>
          <h1 className="mt-4 text-lg font-semibold">Page not available</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            This page is not included in your dashboard permissions. It is also hidden from your navigation and search.
          </p>
          {fallback ? (
            <DashboardLink href={fallback} className="btn-primary mt-6 inline-flex">
              Go to my dashboard
            </DashboardLink>
          ) : (
            <p className="mt-5 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
              Ask the workspace owner to enable at least one page.
            </p>
          )}
        </div>
      </main>
    )
  }

  const definition = key ? PERMISSION_DEFINITIONS.find((item) => item.key === key) : null

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {access === 'view' && !isOwner ? (
        <div className="flex shrink-0 items-center justify-center gap-2 border-b border-sky-500/20 bg-sky-500/10 px-4 py-1.5 text-xs text-sky-700 dark:text-sky-300">
          <Eye className="h-3.5 w-3.5" />
          {definition?.label || 'This page'} is view only. Changes and replies are disabled.
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </div>
  )
}
