import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { getSiteUrl, PRODUCTION_URL } from '@/lib/site-url'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function getOriginFromRequest(request: NextRequest): string {
  // Use the same centralized logic but also consider the request origin
  // to avoid open redirects while still allowing production domain.
  const envUrl = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL || '').trim()
  if (envUrl) {
    return envUrl.startsWith('http') ? envUrl.replace(/\/+$/, '') : `https://${envUrl.replace(/\/+$/, '')}`
  }
  const origin = request.nextUrl.origin
  if (origin.includes('localhost') || origin.includes('127.0.0.1')) {
    // In production deployment the request origin will be the vercel domain, not localhost.
    // If somehow we are on localhost, fall back to production helper which checks VERCEL envs.
    return getSiteUrl()
  }
  return origin
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl
  const code = searchParams.get('code')
  const tokenHash = searchParams.get('token_hash') || searchParams.get('token')
  const type = searchParams.get('type') as any
  const nextParam = searchParams.get('next') ?? '/admin'

  // Prevent open redirect: only allow relative paths
  const next = nextParam.startsWith('/') ? nextParam : '/admin'

  const origin = getOriginFromRequest(request)

  // Create a response that we will mutate with cookies
  let supabaseResponse = NextResponse.redirect(`${origin}${next}`)

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.redirect(`${origin}${next}`)
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options as any)
          )
        },
      },
    }
  )

  try {
    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code)
      if (error) {
        console.error('[auth/callback] exchangeCodeForSession failed:', error.message)
        return NextResponse.redirect(`${origin}/login?error=${encodeURIComponent(error.message)}`)
      }
    } else if (tokenHash && type) {
      const { error } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: type,
      })
      if (error) {
        console.error('[auth/callback] verifyOtp failed:', error.message)
        return NextResponse.redirect(`${origin}/login?error=${encodeURIComponent(error.message)}`)
      }
    } else {
      // No code/token present - maybe user landed here directly via supabase magic link that already set session via cookie?
      // Try to get user; if no user, redirect to login with message.
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) {
        return NextResponse.redirect(`${origin}/login`)
      }
    }
  } catch (err) {
    console.error('[auth/callback] unexpected error:', err)
    return NextResponse.redirect(`${origin}/login?error=verification_failed`)
  }

  return supabaseResponse
}
