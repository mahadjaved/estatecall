'use client'

import { useEffect, useRef } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { ACTION_PARAM, TAB_PARAM } from '@/lib/search/registry'

/**
 * Run a handler when the page is opened with `?action=<name>`, then strip the
 * param from the URL.
 *
 * This is what lets global search do more than navigate: searching
 * "Create new listing" routes to `/admin/listings?action=new`, and the
 * listings page uses this hook to pop its form modal on arrival.
 *
 * The param is removed with `router.replace` so a refresh or back-navigation
 * doesn't re-fire the action, and each action fires at most once per value.
 */
export function useDeepLinkAction(handlers: Record<string, () => void>) {
  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const handledRef = useRef<string | null>(null)

  // Keep the latest handlers without making them a dependency — callers
  // usually pass inline closures, which would otherwise re-run the effect
  // on every render.
  const handlersRef = useRef(handlers)
  handlersRef.current = handlers

  useEffect(() => {
    const action = searchParams.get(ACTION_PARAM)
    if (!action) {
      handledRef.current = null
      return
    }
    if (handledRef.current === action) return

    const handler = handlersRef.current[action]
    if (!handler) return

    handledRef.current = action
    handler()

    const params = new URLSearchParams(Array.from(searchParams.entries()))
    params.delete(ACTION_PARAM)
    const query = params.toString()
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
  }, [searchParams, router, pathname])
}

/**
 * Read `?tab=<id>` once on mount so search results can land directly on a
 * sub-page (e.g. AI Agent → Knowledge) instead of the default tab.
 */
export function useDeepLinkTab<T extends string>(valid: readonly T[], apply: (tab: T) => void) {
  const searchParams = useSearchParams()
  const appliedRef = useRef<string | null>(null)
  const applyRef = useRef(apply)
  applyRef.current = apply

  useEffect(() => {
    const tab = searchParams.get(TAB_PARAM)
    if (!tab || appliedRef.current === tab) return
    if (!(valid as readonly string[]).includes(tab)) return
    appliedRef.current = tab
    applyRef.current(tab as T)
    // The tab param is intentionally left in the URL: it's a legitimate,
    // shareable representation of which sub-page is open.
  }, [searchParams, valid])
}
