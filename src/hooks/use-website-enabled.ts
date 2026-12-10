'use client'

import { useCallback, useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useBusinessAccess } from '@/hooks/use-business-access'

export const WEBSITE_STATE_EVENT = 'estatecall:website-state'

export function announceWebsiteState(isPublished: boolean) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(WEBSITE_STATE_EVENT, { detail: { isPublished } }))
  }
}

const cache = new Map<string, boolean>()
const requests = new Map<string, Promise<boolean>>()

async function loadWebsiteEnabled(businessId: string, revalidate: boolean): Promise<boolean> {
  const pending = requests.get(businessId)
  if (pending) return pending
  const cached = cache.get(businessId)
  if (!revalidate && cached !== undefined) return cached

  const supabase = createClient()
  if (!supabase) return true
  const request: Promise<boolean> = Promise.resolve().then(async () => {
    try {
      const { data, error } = await supabase.from('websites').select('is_published')
        .eq('business_id', businessId).limit(1).maybeSingle()
      if (requests.get(businessId) !== request) return cache.get(businessId) ?? true
      if (error) return cache.get(businessId) ?? true
      const enabled = data?.is_published !== false
      cache.set(businessId, enabled)
      return enabled
    } catch {
      return cache.get(businessId) ?? true
    } finally {
      if (requests.get(businessId) === request) requests.delete(businessId)
    }
  })

  requests.set(businessId, request)
  return request
}

export function useWebsiteEnabled() {
  const { businessId } = useBusinessAccess()
  const cached = businessId ? cache.get(businessId) : undefined
  const [websiteEnabled, setWebsiteEnabled] = useState(cached ?? true)
  const [loading, setLoading] = useState(Boolean(businessId && cached === undefined))

  const refresh = useCallback(async () => {
    if (!businessId) return
    setWebsiteEnabled(await loadWebsiteEnabled(businessId, true))
    setLoading(false)
  }, [businessId])

  useEffect(() => {
    if (!businessId) return
    let active = true
    void loadWebsiteEnabled(businessId, false).then(enabled => {
      if (!active) return
      setWebsiteEnabled(enabled)
      setLoading(false)
    })

    const onEvent = (event: Event) => {
      const isPublished = (event as CustomEvent<{ isPublished?: boolean }>).detail?.isPublished
      if (typeof isPublished !== 'boolean') {
        void refresh()
        return
      }
      requests.delete(businessId)
      cache.set(businessId, isPublished)
      setWebsiteEnabled(isPublished)
      setLoading(false)
    }
    const onFocus = () => { void refresh() }

    window.addEventListener(WEBSITE_STATE_EVENT, onEvent)
    window.addEventListener('focus', onFocus)
    return () => {
      active = false
      window.removeEventListener(WEBSITE_STATE_EVENT, onEvent)
      window.removeEventListener('focus', onFocus)
    }
  }, [businessId, refresh])

  return { websiteEnabled, loading, refresh }
}
