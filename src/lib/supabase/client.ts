import { createBrowserClient } from '@supabase/ssr'

export function createClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || ''
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''

  if (!url || url === 'supabase_url' || !key || key === 'supabase_anon_key') {
    return null as any
  }

  return createBrowserClient(url, key)
}
