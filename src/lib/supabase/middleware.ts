import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function updateSession(request: NextRequest) {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL === 'supabase_url'
  ) {
    return NextResponse.next()
  }

  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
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
        },
      },
    }
  )

  const {
    data: { user },
  } = await supabase.auth.getUser()

  const pathname = request.nextUrl.pathname
  const isUnverified = user && !user.email_confirmed_at
  const isAdminRoute = pathname.startsWith('/admin')

  // ── Disabled-website: block /listings public routes ─────────────────
  // When the custom website is off, the public listings pages are disabled.
  // Chat, portal, widget, and all other routes remain functional.
  if (
    !isAdminRoute &&
    (pathname === '/listings' || pathname.startsWith('/listings/'))
  ) {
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
        return NextResponse.rewrite(url)
      }
    } catch {
      // Fail open — allow the request through on error
    }
  }

  if (isUnverified && isAdminRoute) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    url.searchParams.set('unverified', 'true')
    return NextResponse.redirect(url)
  }

  if (
    !user &&
    !pathname.startsWith('/login') &&
    !pathname.startsWith('/auth') &&
    !pathname.startsWith('/join') &&
    !pathname.startsWith('/sites') &&
    !pathname.startsWith('/widget-demo') &&
    pathname.startsWith('/admin')
  ) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return NextResponse.redirect(url)
  }

  if (
    user &&
    pathname.startsWith('/login')
  ) {
    const url = request.nextUrl.clone()
    url.pathname = '/admin'
    return NextResponse.redirect(url)
  }

  return supabaseResponse
}
