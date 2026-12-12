'use client'

import { useCallback, useRef, useState } from 'react'

export function usePendingActions() {
  const inFlight = useRef(new Map<string, string>())
  const [actions, setActions] = useState<ReadonlyMap<string, string>>(() => new Map())

  const run = useCallback(async (key: string, action: string, work: () => Promise<void>) => {
    if (inFlight.current.has(key)) return
    inFlight.current.set(key, action)
    setActions(new Map(inFlight.current))
    try {
      await work()
    } finally {
      inFlight.current.delete(key)
      setActions(new Map(inFlight.current))
    }
  }, [])

  return { actions, run }
}
