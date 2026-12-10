import { updateSession } from '@/lib/supabase/middleware'
import { type NextRequest } from 'next/server'

export async function middleware(request: NextRequest) {
  return await updateSession(request)
}

export const config = {
  // Route handlers verify their own callers and can persist refreshed cookies.
  matcher: ['/((?!api/|_next/static|_next/image|favicon.ico|widget.js).*)'],
}
