'use client'

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { Business } from '@/types'
import { getAccessibleBusiness } from '@/lib/business/access'

interface BusinessContextType {
  business: Business | null
  isLoading: boolean
  error: string | null
  refetch: () => Promise<void>
}

const BusinessContext = createContext<BusinessContextType>({
  business: null,
  isLoading: true,
  error: null,
  refetch: async () => {},
})

export function useBusiness() {
  return useContext(BusinessContext)
}

interface BusinessProviderProps {
  children: React.ReactNode
}

export default function BusinessProvider({ children }: BusinessProviderProps) {
  const [business, setBusiness] = useState<Business | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchBusiness = useCallback(async () => {
    try {
      setIsLoading(true)
      setError(null)

      const supabase = createClient()

      const {
        data: { user },
      } = await supabase.auth.getUser()

      if (!user) {
        setBusiness(null)
        return
      }

      const accessible = await getAccessibleBusiness(supabase, user, 'id')
      if (!accessible) {
        setBusiness(null)
        return
      }
      const { data, error: fetchError } = await supabase
        .from('businesses')
        .select('*')
        .eq('id', accessible.id)
        .single()

      if (fetchError) {
        setError(fetchError.message)
        return
      }
      setBusiness(data as Business)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch business')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchBusiness()
  }, [fetchBusiness])

  return (
    <BusinessContext.Provider value={{ business, isLoading, error, refetch: fetchBusiness }}>
      {children}
    </BusinessContext.Provider>
  )
}
