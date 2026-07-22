import { updateSession } from '@/lib/supabase/middleware'
import { type NextRequest, NextResponse } from 'next/server'

export async function middleware(request: NextRequest) {
  if (request.nextUrl.pathname === '/api/whatsapp/') {
    const url = request.nextUrl.clone()
    url.pathname = '/api/whatsapp'
    return NextResponse.rewrite(url)
  }
  return await updateSession(request)
}

export const config = {
  matcher: ['/((?!api/whatsapp(?!/)|_next/static|_next/image|favicon.ico|widget.js).*)'],
}
