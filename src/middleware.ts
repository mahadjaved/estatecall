import { updateSession } from '@/lib/supabase/middleware'
import { type NextRequest } from 'next/server'

export async function middleware(request: NextRequest) {
  return await updateSession(request)
}

export const config = {
  // The WhatsApp webhook is called by Meta with no session — it must never be
  // touched by the auth middleware.
  matcher: ['/((?!api/whatsapp/webhook|_next/static|_next/image|favicon.ico|widget.js).*)'],
}
