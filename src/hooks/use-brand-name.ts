'use client'

/**
 * The business's brand name (Settings → Branding).
 *
 * Cached per tab. Feeds every UI surface that formerly hardcoded a product
 * name — sidebar, emails, widgets, and public pages all read from here.
 */

import { useEffect, useState } from 'react'

const DEFAULT_BRAND = 'Dashboard'

let cache: string | null = null
let inflight: Promise<string> | null = null

async function loadBrandName(): Promise<string> {
  if (cache) return cache
  if (inflight) return inflight

  inflight = (async () => {
    try {
      const res = await fetch('/api/account/brand', { cache: 'no-store' })
      if (!res.ok) return DEFAULT_BRAND
      const json = (await res.json()) as { brand_name?: string }
      const value = json.brand_name || DEFAULT_BRAND
      cache = value
      return value
    } catch {
      return DEFAULT_BRAND
    } finally {
      inflight = null
    }
  })()

  return inflight
}

/** Drop the cached brand name — call after a save lands. */
export function invalidateBrandName() {
  cache = null
}

export function useBrandName(): { brandName: string; loading: boolean } {
  const [brandName, setBrandName] = useState<string>(cache ?? DEFAULT_BRAND)
  const [loading, setLoading] = useState(cache === null)

  useEffect(() => {
    let active = true
    if (cache) {
      setBrandName(cache)
      setLoading(false)
      return
    }
    loadBrandName().then((next) => {
      if (!active) return
      setBrandName(next)
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [])

  return { brandName, loading }
}
