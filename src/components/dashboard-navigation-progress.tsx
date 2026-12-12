'use client'

import { createContext, forwardRef, useCallback, useContext, useState, useTransition } from 'react'
import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'

const NavigationProgress = createContext<{
  destination: URL | null
  navigate: (href: string, options?: { replace?: boolean; scroll?: boolean }) => void
} | null>(null)

function isDashboardPath(pathname: string) {
  return pathname === '/admin' || pathname.startsWith('/admin/')
}

export function DashboardNavigationProgress({ children }: { children: ReactNode }) {
  const router = useRouter()
  const [destination, setDestination] = useState<URL | null>(null)
  const [pending, startTransition] = useTransition()

  const navigate = useCallback((href: string, options?: { replace?: boolean; scroll?: boolean }) => {
    const go = options?.replace ? router.replace : router.push
    const url = new URL(href, window.location.href)
    if (url.origin !== window.location.origin || !isDashboardPath(url.pathname)) {
      go(href, { scroll: options?.scroll })
      return
    }

    setDestination(url)
    startTransition(() => go(href, { scroll: options?.scroll }))
  }, [router])

  return (
    <NavigationProgress.Provider value={{ destination: pending ? destination : null, navigate }}>
      {children}
    </NavigationProgress.Provider>
  )
}

export function useDashboardNavigation() {
  const progress = useContext(NavigationProgress)
  const router = useRouter()

  return { destination: progress?.destination ?? null, navigate: progress?.navigate ?? router.push }
}

export function useDashboardDestination() {
  return useContext(NavigationProgress)?.destination ?? null
}

// Keep Next's Link for prefetching and native browser gestures.
export const DashboardLink = forwardRef<HTMLAnchorElement, ComponentPropsWithoutRef<typeof Link>>(
  ({ href, onClick, onNavigate, replace, scroll, ...props }, ref) => {
    const progress = useContext(NavigationProgress)

    return (
      <Link
        ref={ref}
        href={href}
        replace={replace}
        scroll={scroll}
        onNavigate={onNavigate}
        {...props}
        onClick={(event) => {
          onClick?.(event)
          const anchor = event.currentTarget
          if (!progress || onNavigate || event.defaultPrevented || event.button !== 0 ||
              event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
              (anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download')) return
          if (anchor.origin !== window.location.origin || !isDashboardPath(anchor.pathname)) return

          event.preventDefault()
          progress.navigate(`${anchor.pathname}${anchor.search}${anchor.hash}`, { replace, scroll })
        }}
      />
    )
  }
)
DashboardLink.displayName = 'DashboardLink'
