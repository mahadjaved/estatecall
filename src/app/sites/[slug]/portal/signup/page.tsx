'use client'

import { useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { useClientAuth } from '@/lib/client-auth'
import { Loader2, Eye, EyeOff, ArrowRight, CheckCircle2 } from 'lucide-react'
import PortalShell from '@/components/site/PortalShell'
import { buttonStyle, buttonHoverHandlers } from '@/components/site/primitives'

export default function PortalSignupPage() {
  const params = useParams()
  const router = useRouter()
  const slug = params.slug as string
  const { signUp, user, loading: authLoading } = useClientAuth()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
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

  async function handleSignup() {
    if (!name.trim() || !email.trim() || !password.trim()) return
    if (password.length < 6) {
      setError('Password must be at least 6 characters')
      return
    }
    setLoading(true)
    setError('')
    setSuccess('')
    const result = await signUp(email, password, name)
    if (result.error) {
      setError(result.error)
      setLoading(false)
    } else {
      setSuccess('Account created. Check your email for a confirmation link, then sign in.')
      setLoading(false)
    }
  }

  return (
    <PortalShell slug={slug}>
      {({ theme }) => (
        <div className="mx-auto max-w-[400px] py-10">
          <p className="text-[11px] font-medium uppercase tracking-[0.28em]" style={{ color: theme.accent }}>Client Portal</p>
          <h1 className="mt-4 text-[36px] font-medium leading-[1.15]" style={{ fontFamily: theme.serifStack, color: theme.text }}>
            Create your account
          </h1>
          <p className="mt-3 text-[14px]" style={{ color: theme.muted }}>
            One account for viewings, appointments, and support.
          </p>

          {error && (
            <div className="mt-8 px-4 py-3 text-[13px]" style={{ border: '1px solid #C98B8B', color: '#B0655F', borderRadius: '2px' }}>
              {error}
            </div>
          )}
          {success && (
            <div className="mt-8 flex items-start gap-2.5 px-4 py-3 text-[13px]" style={{ border: `1px solid ${theme.accent}55`, color: theme.text, borderRadius: '2px' }}>
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} style={{ color: theme.accent }} />
              {success}{' '}
              <Link href={`/sites/${slug}/portal/login`} className="site-link font-medium" style={{ color: theme.accent }}>Sign in →</Link>
            </div>
          )}

          <div className="mt-8 space-y-6">
            <div>
              <label className="mb-2 block text-[10px] font-medium uppercase tracking-[0.22em]" style={{ color: theme.faint }} htmlFor="signup-name">
                Full name
              </label>
              <input
                id="signup-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Alexandra Whitmore"
                className="w-full bg-transparent px-1 py-3 text-[14px] outline-none transition-colors duration-300"
                style={{ borderBottom: `1px solid ${theme.hairline}`, color: theme.text }}
                onFocus={(e) => (e.currentTarget.style.borderBottomColor = theme.accent)}
                onBlur={(e) => (e.currentTarget.style.borderBottomColor = theme.hairline)}
              />
            </div>
            <div>
              <label className="mb-2 block text-[10px] font-medium uppercase tracking-[0.22em]" style={{ color: theme.faint }} htmlFor="signup-email">
                Email
              </label>
              <input
                id="signup-email"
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
              <label className="mb-2 block text-[10px] font-medium uppercase tracking-[0.22em]" style={{ color: theme.faint }} htmlFor="signup-password">
                Password
              </label>
              <div className="relative">
                <input
                  id="signup-password"
                  type={showPw ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSignup()}
                  placeholder="Minimum 6 characters"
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
            onClick={handleSignup}
            disabled={loading}
            className="mt-10 w-full disabled:opacity-50"
            style={buttonStyle(theme, 'solid')}
            {...buttonHoverHandlers('solid', theme)}
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} /> : <>Create Account <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} /></>}
          </button>

          <p className="mt-8 text-center text-[13px]" style={{ color: theme.muted }}>
            Already registered?{' '}
            <Link href={`/sites/${slug}/portal/login`} className="site-link font-medium" style={{ color: theme.accent }}>
              Sign in
            </Link>
          </p>
        </div>
      )}
    </PortalShell>
  )
}
