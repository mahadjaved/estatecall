'use client'

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { User, AuthError } from '@supabase/supabase-js'

interface ClientAuthContextType {
  user: User | null
  loading: boolean
  signIn: (email: string, password: string) => Promise<{ error?: string }>
  signUp: (email: string, password: string, name: string) => Promise<{ error?: string }>
  signOut: () => Promise<void>
}

const ClientAuthContext = createContext<ClientAuthContextType>({
  user: null,
  loading: true,
  signIn: async () => ({}),
  signUp: async () => ({}),
  signOut: async () => {},
})

export function useClientAuth() {
  return useContext(ClientAuthContext)
}

export function ClientAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const supabase = createClient()
    supabase.auth.getUser().then((res: { data: { user: User | null } }) => {
      setUser(res.data.user)
      setLoading(false)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event: string, session: { user: User } | null) => {
      setUser(session?.user ?? null)
      setLoading(false)
    })
    return () => subscription.unsubscribe()
  }, [])

  async function signIn(email: string, password: string) {
    const supabase = createClient()
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) return { error: error.message }
    return {}
  }

  function getSiteBase(): string {
    const envUrl = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL || '').trim()
    if (envUrl) return envUrl.startsWith('http') ? envUrl.replace(/\/+$/, '') : `https://${envUrl.replace(/\/+$/, '')}`
    if (typeof window !== 'undefined' && window.location.origin) {
      const origin = window.location.origin.replace(/\/+$/, '')
      if (origin.includes('localhost') || origin.includes('127.0.0.1')) {
        return 'https://estatecall-six.vercel.app'
      }
      return origin
    }
    return 'https://estatecall-six.vercel.app'
  }

  async function signUp(email: string, password: string, name: string) {
    const supabase = createClient()
    const base = getSiteBase()
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: name, role: 'client' },
        emailRedirectTo: `${base}/auth/callback?next=${encodeURIComponent('/admin')}`,
      },
    })
    if (error) return { error: error.message }
    return {}
  }

  async function signOut() {
    const supabase = createClient()
    await supabase.auth.signOut()
  }

  return (
    <ClientAuthContext.Provider value={{ user, loading, signIn, signUp, signOut }}>
      {children}
    </ClientAuthContext.Provider>
  )
}
