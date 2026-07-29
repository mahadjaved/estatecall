import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { getSiteUrl } from '@/lib/site-url'

export async function POST() {
  const supabase = await createClient()
  if (supabase) {
    await supabase.auth.signOut()
  }
  return NextResponse.redirect(new URL('/login', getSiteUrl()))
}
