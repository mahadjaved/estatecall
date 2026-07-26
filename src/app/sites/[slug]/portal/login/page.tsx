'use client'

import { useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { useClientAuth } from '@/lib/client-auth'
import { Loader2, Eye, EyeOff, ArrowRight } from 'lucide-react'
import PortalShell from '@/components/site/PortalShell'
import { buttonStyle, buttonHoverHandlers } from '@/components/site/primitives'

export default function PortalLoginPage() {
  const params = useParams()
  const router = useRouter()
  const slug = params.slug as string
  const { signIn, user, loading: authLoading } = useClientAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center" style={{ background: '#FAFAF8' }}>
        <Loader2 className="h-6 w-6 animate-spin" style={{ color: '#9A7B4F' }} strokeWidth={1.5} />
      </div>
    )
  }

  if (user) {
    router.replace(`/sites/${slug}/portal`)
    return null
  }

  async function handleLogin() {
    if (!email.trim() || !password.trim()) return
    setLoading(true)
    setError('')
    const result = await signIn(email, password)
    if (result.error) {
      setError(result.error)
      setLoading(false)
    } else {
      router.push(`/sites/${slug}/portal`)
    }
  }

  return (
    <PortalShell slug={slug}>
      {({ theme }) => (
        <div className="mx-auto max-w-[400px] py-10">
          <p className="text-[11px] font-medium uppercase tracking-[0.28em]" style={{ color: theme.accent }}>Client Portal</p>
          <h1 className="mt-4 text-[36px] font-medium leading-[1.15]" style={{ fontFamily: theme.serifStack, color: theme.text }}>
            Welcome back
          </h1>
          <p className="mt-3 text-[14px]" style={{ color: theme.muted }}>
            Sign in to manage your viewings and appointments.
          </p>

          {error && (
            <div className="mt-8 px-4 py-3 text-[13px]" style={{ border: '1px solid #C98B8B', color: '#B0655F', borderRadius: '2px' }}>
              {error}
            </div>
          )}

          <div className="mt-8 space-y-6">
            <div>
              <label className="mb-2 block text-[10px] font-medium uppercase tracking-[0.22em]" style={{ color: theme.faint }} htmlFor="login-email">
                Email
              </label>
              <input
                id="login-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="your@email.com"
                className="w-full bg-transparent px-1 py-3 text-[14px] outline-none transition-colors duration-300"
                style={{ borderBottom: `1px solid ${theme.hairline}`, color: theme.text }}
                onFocus={(e) => (e.currentTarget.style.borderBottomColor = theme.accent)}
                onBlur={(e) => (e.currentTarget.style.borderBottomColor = theme.hairline)}
              />
            </div>
            <div>
              <label className="mb-2 block text-[10px] font-medium uppercase tracking-[0.22em]" style={{ color: theme.faint }} htmlFor="login-password">
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPw ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
                  placeholder="••••••••"
                  className="w-full bg-transparent px-1 py-3 pr-10 text-[14px] outline-none transition-colors duration-300"
                  style={{ borderBottom: `1px solid ${theme.hairline}`, color: theme.text }}
                  onFocus={(e) => (e.currentTarget.style.borderBottomColor = theme.accent)}
                  onBlur={(e) => (e.currentTarget.style.borderBottomColor = theme.hairline)}
                />
                <button
                  type="button"
                  onClick={() => setShowPw(!showPw)}
                  aria-label={showPw ? 'Hide password' : 'Show password'}
                  className="absolute right-1 top-1/2 -translate-y-1/2"
                  style={{ color: theme.faint }}
                >
                  {showPw ? <EyeOff className="h-4 w-4" strokeWidth={1.5} /> : <Eye className="h-4 w-4" strokeWidth={1.5} />}
                </button>
              </div>
            </div>
          </div>

          <button
            onClick={handleLogin}
            disabled={loading}
            className="mt-10 w-full disabled:opacity-50"
            style={buttonStyle(theme, 'solid')}
            {...buttonHoverHandlers('solid', theme)}
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} /> : <>Sign In <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} /></>}
          </button>

          <p className="mt-8 text-center text-[13px]" style={{ color: theme.muted }}>
            No account yet?{' '}
            <Link href={`/sites/${slug}/portal/signup`} className="site-link font-medium" style={{ color: theme.accent }}>
              Create one
            </Link>
          </p>
        </div>
      )}
    </PortalShell>
  )
}
