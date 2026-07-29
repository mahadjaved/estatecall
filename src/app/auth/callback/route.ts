import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { resolveAuthBaseUrl } from '@/lib/auth-redirect'

/**
 * Supabase email-confirmation / magic-link landing route.
 *
 * Supabase sends the user here after they click "Confirm your email". Two
 * shapes have to be supported because it depends on which email template /
 * flow the project is configured with:
 *
 *   1. PKCE          → `?code=<uuid>`            → exchangeCodeForSession
 *   2. Token hash    → `?token_hash=..&type=..`  → verifyOtp
 *
 * Previously neither was handled: there was no /auth/callback at all, so the
 * verification link dropped the user on a page with no session, the auth
 * middleware bounced them to /login, and the account looked unverified.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const code = searchParams.get('code')
  const tokenHash = searchParams.get('token_hash')
  const type = searchParams.get('type')
  const next = sanitizeNext(searchParams.get('next'))
  const base = resolveAuthBaseUrl(request)

  // Supabase can also redirect here with an error (expired/used link).
  const errorDescription = searchParams.get('error_description') || searchParams.get('error')
  if (errorDescription) {
    return NextResponse.redirect(
      new URL(`/login?error=${encodeURIComponent(errorDescription)}`, base)
    )
  }

  const supabase = await createClient()
  if (!supabase) {
    return NextResponse.redirect(new URL('/login?error=auth_not_configured', base))
  }

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) return NextResponse.redirect(new URL(next, base))
    return NextResponse.redirect(
      new URL(`/login?error=${encodeURIComponent(error.message)}`, base)
    )
  }

  if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({
      type: type as 'signup' | 'email' | 'recovery' | 'invite' | 'magiclink' | 'email_change',
      token_hash: tokenHash,
    })
    if (!error) return NextResponse.redirect(new URL(next, base))
    return NextResponse.redirect(
      new URL(`/login?error=${encodeURIComponent(error.message)}`, base)
    )
  }

  return NextResponse.redirect(new URL('/login?error=invalid_verification_link', base))
}

/** Only allow same-origin relative paths so the link can't be used as an open redirect. */
function sanitizeNext(value: string | null): string {
  if (!value) return '/admin'
  if (!value.startsWith('/') || value.startsWith('//')) return '/admin'
  return value
}
