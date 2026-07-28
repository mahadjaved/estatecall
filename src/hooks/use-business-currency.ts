'use client'

/**
 * The signed-in user's business default currency (Settings → Deals &
 * currency). Mirrors `use-business-role.ts`'s module-level cache pattern —
 * one fetch per tab, invalidated explicitly after a save.
 */

import { useEffect, useState } from 'react'
import { DEFAULT_CURRENCY } from '@/lib/currency'

let cache: string | null = null
let inflight: Promise<string> | null = null

async function loadCurrency(): Promise<string> {
  if (cache) return cache
  if (inflight) return inflight

  inflight = (async () => {
    try {
      const res = await fetch('/api/account/currency', { cache: 'no-store' })
      if (!res.ok) return DEFAULT_CURRENCY
      const json = (await res.json()) as { default_currency?: string }
      const value = json.default_currency || DEFAULT_CURRENCY
      cache = value
      return value
    } catch {
      return DEFAULT_CURRENCY
    } finally {
      inflight = null
    }
  })()

  return inflight
}

/** Drop the cached currency — call after a save lands. */
export function invalidateBusinessCurrency() {
  cache = null
}

export function useBusinessCurrency(): { currency: string; loading: boolean } {
  const [currency, setCurrency] = useState<string>(cache ?? DEFAULT_CURRENCY)
  const [loading, setLoading] = useState(cache === null)

  useEffect(() => {
    let active = true
    if (cache) {
      setCurrency(cache)
      setLoading(false)
      return
    }
    loadCurrency().then((next) => {
      if (!active) return
      setCurrency(next)
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [])

  return { currency, loading }
}
