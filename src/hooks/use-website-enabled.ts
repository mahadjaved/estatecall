'use client'

import { useCallback, useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { getAccessibleBusiness } from '@/lib/business/access'

/**
 * Is the built-in website builder (custom site + listing manager) enabled?
 *
 * Realtors with their own existing website turn the builder off — the built-in
 * listing manager, its public listing pages and the AI's listing-database
 * context all disable together, while the embeddable widget and Website
 * Knowledge Import become the source of truth.
 *
 * Tri-state semantics: `true` is the default (builder never touched → no
 * websites row, or an error reading state), `false` only when the row exists
 * and is explicitly unpublished.
 *
 * The website builder page dispatches `estatecall:website-state` after saving
 * so every consumer updates instantly; a focus refresh covers edits made in
 * another tab.
 */

export const WEBSITE_STATE_EVENT = 'estatecall:website-state'

export function announceWebsiteState(isPublished: boolean) {
  if (typeof window === 'undefined') return
  cache = isPublished
  window.dispatchEvent(new CustomEvent(WEBSITE_STATE_EVENT, { detail: { isPublished } }))
}

let cache: boolean | null = null
let inflight: Promise<boolean> | null = null

async function loadWebsiteEnabled(): Promise<boolean> {
  if (cache !== null) return cache
  if (inflight) return inflight

  inflight = (async () => {
    try {
      const supabase = createClient()
      if (!supabase) return true
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) return true

      const biz = await getAccessibleBusiness(supabase, user, 'id')
      if (!biz) return true

      const { data: site } = await supabase
        .from('websites')
        .select('is_published')
        .eq('business_id', biz.id)
        .limit(1)
        .maybeSingle()

      const enabled = (site as { is_published?: boolean } | null)?.is_published !== false
      cache = enabled
      return enabled
    } catch {
      // Fail open — the builder is the default experience.
      return true
    } finally {
      inflight = null
    }
  })()

  return inflight
}

export function useWebsiteEnabled() {
  const [websiteEnabled, setWebsiteEnabled] = useState(cache ?? true)
  const [loading, setLoading] = useState(cache === null)

  const refresh = useCallback(async () => {
    cache = null
    const next = await loadWebsiteEnabled()
    setWebsiteEnabled(next)
    setLoading(false)
  }, [])

  useEffect(() => {
    let active = true
    void loadWebsiteEnabled().then((next) => {
      if (active) {
        setWebsiteEnabled(next)
        setLoading(false)
      }
    })

    const onEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ isPublished?: boolean }>).detail
      if (typeof detail?.isPublished === 'boolean') {
        setWebsiteEnabled(detail.isPublished)
        setLoading(false)
      } else {
        void refresh()
      }
    }
    const onFocus = () => {
      void refresh()
    }

    window.addEventListener(WEBSITE_STATE_EVENT, onEvent)
    window.addEventListener('focus', onFocus)
    return () => {
      active = false
      window.removeEventListener(WEBSITE_STATE_EVENT, onEvent)
      window.removeEventListener('focus', onFocus)
    }
  }, [refresh])

  return { websiteEnabled, loading, refresh }
}
