import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function updateSession(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || url === 'supabase_url' || !key || key === 'supabase_anon_key') {
    return NextResponse.next()
  }

  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    url,
    key,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(
          cookiesToSet: {
            name: string
            value: string
            options?: Record<string, unknown>
          }[]
        ) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(
              name,
              value,
              options as Parameters<typeof supabaseResponse.cookies.set>[2]
            )
          )
          if (cookiesToSet.length) supabaseResponse.headers.set('Cache-Control', 'private, no-store')
        },
      },
    }
  )

  function withUpdatedCookies(response: NextResponse) {
    const updated = supabaseResponse.cookies.getAll()
    for (const cookie of updated) response.cookies.set(cookie)
    if (updated.length) response.headers.set('Cache-Control', 'private, no-store')
    return response
  }

  const pathname = request.nextUrl.pathname
  const redirectTo = (path: string) => {
    const destination = request.nextUrl.clone()
    destination.pathname = path
    return withUpdatedCookies(NextResponse.redirect(destination))
  }

  if (pathname === '/login') {
    const { data: { user } } = await supabase.auth.getUser()
    if (user?.email_confirmed_at) return redirectTo('/admin')
    return supabaseResponse
  }

  // Verify the token and refresh expired cookies. The dashboard layout checks
  // the current Auth user once before loading its workspace.
  const { data, error } = await supabase.auth.getClaims()
  if ((pathname === '/admin' || pathname.startsWith('/admin/')) && (error || !data?.claims.sub)) {
    return redirectTo('/login')
  }

  // ── Disabled-website: block /listings public routes ─────────────────
  // When the custom website is off, the public listings pages are disabled.
  // Chat, portal, widget, and all other routes remain functional.
  if (pathname === '/listings' || pathname.startsWith('/listings/')) {
    try {
      const { data: site } = await supabase
        .from('websites')
        .select('is_published')
        .eq('is_primary', true)
        .limit(1)
        .maybeSingle()
      if (site && (site as { is_published?: boolean }).is_published === false) {
        const url = request.nextUrl.clone()
        url.pathname = '/__not_found__'
        return withUpdatedCookies(NextResponse.rewrite(url, { request }))
      }
    } catch {
      // Fail open — allow the request through on error
    }
  }

  return supabaseResponse
}
