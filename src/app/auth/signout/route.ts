import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { resolveRequestOrigin } from '@/lib/public-url'

export async function POST(request: Request) {
  const supabase = await createClient()
  if (supabase) {
    await supabase.auth.signOut()
  }
  return NextResponse.redirect(new URL('/login', resolveRequestOrigin(request)))
}
