'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { AlertTriangle, CheckCircle2, Loader2, MailX, ShieldCheck, UsersRound, ArrowLeft } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { authCallbackUrl } from '@/lib/auth-redirect'
import { addToast } from '@/lib/toast-store'
import { firstAccessibleHref, normalizePermissions, PERMISSION_DEFINITIONS, type PermissionSet } from '@/lib/permissions'

type Peek =
  | { ok: true; business_name: string; permissions: PermissionSet; expires_at: string }
  | { ok: false; reason: 'not_found' | 'used' | 'expired' | 'server_error' }
const failCopy = {
  not_found: ['Invite not found', 'This link does not match a valid invitation. Ask the workspace admin for a new one.'],
  used: ['Invite already used', 'This invitation has already been accepted. Ask for a fresh link if you still need access.'],
  expired: ['Invite expired', 'This invitation is no longer active. Ask the workspace admin to create a new link.'],
  server_error: ['Something went wrong', 'We could not verify this invitation right now. Try refreshing the page.'],
}

export default function JoinPage() {
  const params = useParams<{ token: string }>()
  const token = params.token
  const [peek, setPeek] = useState<Peek | null>(null)
  const [userId, setUserId] = useState<string | null | undefined>(undefined)
  const [accepting, setAccepting] = useState(false)
  const [showSignup, setShowSignup] = useState(false)

  // Signup form state
  const [signupEmail, setSignupEmail] = useState('')
  const [signupPassword, setSignupPassword] = useState('')
  const [signupConfirm, setSignupConfirm] = useState('')
  const [signupName, setSignupName] = useState('')
  const [signupLoading, setSignupLoading] = useState(false)
  const [signupError, setSignupError] = useState<string | null>(null)
  const [signupSuccess, setSignupSuccess] = useState(false)
  const [resendLoading, setResendLoading] = useState(false)
  const [resendSuccess, setResendSuccess] = useState(false)

  const load = useCallback(async () => {
    setPeek(null)
    setUserId(undefined)
    setResendSuccess(false)
    try {
      const [peekRes, authRes] = await Promise.all([
        fetch(`/api/invitations/${encodeURIComponent(token)}/peek`, { cache: 'no-store' }),
        createClient().auth.getUser(),
      ])
      setPeek(await peekRes.json())
      setUserId(authRes.data.user?.id || null)
    } catch {
      setPeek({ ok: false, reason: 'server_error' })
      setUserId(null)
    }
  }, [token])

  useEffect(() => { load() }, [load])

  async function accept() {
    setAccepting(true)
    try {
      const res = await fetch(`/api/invitations/${encodeURIComponent(token)}/redeem`, { method: 'POST' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Could not accept invitation')
      addToast({ title: 'Welcome to the team', type: 'success', variant: 'compact' })
      window.location.href = firstAccessibleHref(normalizePermissions(json.permissions)) || '/admin'
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Could not accept invitation', type: 'error', variant: 'compact' })
      setAccepting(false)
    }
  }

  async function handleSignup(e: React.FormEvent) {
    e.preventDefault()
    setSignupError(null)

    const name = signupName.trim()
    const email = signupEmail.trim()
    const password = signupPassword
    const confirm = signupConfirm

    if (!name) { setSignupError('Full name is required'); return }
    if (!email) { setSignupError('Email is required'); return }
    if (password.length < 6) { setSignupError('Password must be at least 6 characters'); return }
    if (password !== confirm) { setSignupError('Passwords do not match'); return }

    setSignupLoading(true)
    const supabase = createClient()

    if (!supabase) {
      setSignupError('Authentication is not configured. Please contact support.')
      setSignupLoading(false)
      return
    }

    const { error: authError } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: name },
        // Send the confirmation link back to the invite page (via the auth
        // callback, which turns the emailed code into a real session) so the
        // new member lands exactly where they can accept the invitation.
        emailRedirectTo: authCallbackUrl(`/join/${encodeURIComponent(token)}`),
      },
    })

    if (authError) {
      setSignupError(authError.message)
      setSignupLoading(false)
      return
    }

    setSignupSuccess(true)
    setSignupLoading(false)
  }

  async function handleResend() {
    setResendLoading(true)
    setSignupError(null)
    const supabase = createClient()
    if (!supabase) {
      setSignupError('Authentication is not configured.')
      setResendLoading(false)
      return
    }
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: signupEmail,
      options: {
        emailRedirectTo: authCallbackUrl(`/join/${encodeURIComponent(token)}`),
      },
    })
    if (error) {
      setSignupError(error.message)
    } else {
      setResendSuccess(true)
    }
    setResendLoading(false)
  }

  if (!peek || userId === undefined) {
    return (
      <Shell>
        <div className="card-surface p-10 text-center">
          <Loader2 className="w-6 h-6 animate-spin mx-auto" style={{ color: 'var(--teal-600)' }} />
          <p className="text-[13px] mt-3" style={{ color: 'var(--text-3)' }}>Verifying invitation…</p>
        </div>
      </Shell>
    )
  }

  if (!peek.ok) {
    const [title, body] = failCopy[peek.reason]
    return (
      <Shell>
        <div className="card-surface p-8 text-center">
          <div className="w-12 h-12 rounded-xl mx-auto flex items-center justify-center bg-red-50">
            <MailX className="w-6 h-6 text-red-500" />
          </div>
          <h1 className="text-lg font-semibold mt-4" style={{ color: 'var(--text-1)' }}>{title}</h1>
          <p className="text-[13px] mt-2" style={{ color: 'var(--text-3)', lineHeight: 1.6 }}>{body}</p>
          <div className="flex gap-2 justify-center mt-6">
            <button onClick={load} className="btn-secondary">Try again</button>
            <Link href="/login" className="btn-primary">Sign in</Link>
          </div>
        </div>
      </Shell>
    )
  }

  // Inline signup form
  if (!userId && showSignup) {
    if (signupSuccess) {
      return (
        <Shell>
          <div className="card-surface p-8 text-center">
            <div className="w-12 h-12 rounded-full mx-auto mb-4 flex items-center justify-center" style={{ background: 'var(--teal-50)' }}>
              <CheckCircle2 className="w-6 h-6" style={{ color: 'var(--teal-600)' }} />
            </div>
            <h2 className="text-lg font-semibold mb-2" style={{ color: 'var(--text-1)' }}>Check your email</h2>
            <p className="text-[13px] mb-4" style={{ color: 'var(--text-3)' }}>
              We&apos;ve sent a confirmation link to your email address. After confirming, return to this invite link to accept.
            </p>
            
            {signupError && (
              <div className="mb-4 p-3 rounded-lg text-[13px] bg-red-50 text-red-700 border border-red-200">
                {signupError}
              </div>
            )}

            <div className="flex flex-col gap-2">
              <button
                onClick={handleResend}
                disabled={resendLoading || resendSuccess}
                className="text-[13px] font-medium transition-colors hover:text-teal-700 disabled:opacity-50"
                style={{ color: 'var(--teal-600)' }}
              >
                {resendLoading ? 'Sending…' : resendSuccess ? 'New link sent!' : 'Didn\'t get an email? Resend'}
              </button>
              <Link href={`/join/${token}`} className="btn-primary inline-flex justify-center" onClick={() => { setSignupSuccess(false); setShowSignup(false) }}>
                Back to invitation
              </Link>
            </div>
          </div>
        </Shell>
      )
    }

    return (
      <Shell>
        <div className="card-surface p-8">
          <button
            onClick={() => setShowSignup(false)}
            className="flex items-center gap-1.5 text-[13px] font-medium mb-6"
            style={{ color: 'var(--text-3)' }}
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to invitation
          </button>

          <h2 className="text-lg font-semibold mb-1" style={{ color: 'var(--text-1)' }}>
            Create your account
          </h2>
          <p className="text-[13px] mb-6" style={{ color: 'var(--text-3)' }}>
            Sign up to join <strong>{peek.business_name}</strong> as a Sales Agent.
          </p>

          {signupError && (
            <div className="mb-4 p-3 rounded-lg text-[13px] bg-red-50 text-red-700 border border-red-200">
              {signupError}
            </div>
          )}

          <form onSubmit={handleSignup} className="space-y-4">
            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>Full name</label>
              <input
                type="text"
                className="input-field"
                placeholder="Jane Smith"
                value={signupName}
                onChange={(e) => setSignupName(e.target.value)}
                disabled={signupLoading}
              />
            </div>
            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>Email</label>
              <input
                type="email"
                className="input-field"
                placeholder="you@example.com"
                value={signupEmail}
                onChange={(e) => setSignupEmail(e.target.value)}
                disabled={signupLoading}
              />
            </div>
            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>Password</label>
              <input
                type="password"
                className="input-field"
                placeholder="••••••••"
                value={signupPassword}
                onChange={(e) => setSignupPassword(e.target.value)}
                disabled={signupLoading}
              />
            </div>
            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>Confirm password</label>
              <input
                type="password"
                className="input-field"
                placeholder="••••••••"
                value={signupConfirm}
                onChange={(e) => setSignupConfirm(e.target.value)}
                disabled={signupLoading}
              />
            </div>
            <button type="submit" disabled={signupLoading} className="btn-primary w-full">
              {signupLoading ? 'Creating account…' : 'Create account'}
            </button>
          </form>

          <p className="text-center text-[13px] mt-6" style={{ color: 'var(--text-3)' }}>
            Already have an account?{' '}
            <button onClick={() => setShowSignup(false)} className="font-medium" style={{ color: 'var(--teal-600)' }}>
              Go back
            </button>
          </p>
        </div>
      </Shell>
    )
  }

  // Main invite view
  return (
    <Shell>
      <div className="card-surface p-8">
        <div className="text-center">
          <div className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center" style={{ background: 'var(--teal-50)' }}>
            <UsersRound className="w-7 h-7" style={{ color: 'var(--teal-600)' }} />
          </div>
          <h1 className="text-xl font-bold mt-4" style={{ color: 'var(--text-1)' }}>
            Join {peek.business_name}
          </h1>
          <p className="text-[13px] mt-2" style={{ color: 'var(--text-3)' }}>
            You have been invited to collaborate in this dashboard.
          </p>
        </div>

        <div className="rounded-xl p-4 my-6" style={{ background: 'var(--bg-raised)', border: '1px solid hsl(var(--divider))' }}>
          <div className="flex items-center justify-between py-2">
            <span className="text-[13px]" style={{ color: 'var(--text-2)' }}>Workspace</span>
            <span className="text-[13px] font-semibold" style={{ color: 'var(--text-1)' }}>{peek.business_name}</span>
          </div>
          <div className="flex items-center justify-between py-2">
            <span className="text-[13px]" style={{ color: 'var(--text-2)' }}>Access</span>
            <span className="badge" style={{ background: 'var(--teal-50)', color: 'var(--teal-700)', borderColor: 'var(--teal-200)' }}>
              <ShieldCheck className="w-3 h-3" /> Sales Agent
            </span>
          </div>
          <div className="border-t py-3" style={{ borderColor: 'hsl(var(--divider))' }}>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>
              Included pages
            </p>
            <div className="flex flex-wrap gap-1.5">
              {PERMISSION_DEFINITIONS.filter((definition) => normalizePermissions(peek.permissions)[definition.key] !== 'none').map((definition) => {
                const access = normalizePermissions(peek.permissions)[definition.key]
                return (
                  <span key={definition.key} className="badge" style={{ background: 'var(--bg-surface)', color: 'var(--text-2)' }}>
                    {definition.label} · {access === 'full' ? 'Full' : 'View'}
                  </span>
                )
              })}
            </div>
          </div>
          <div className="flex items-center justify-between py-2">
            <span className="text-[13px]" style={{ color: 'var(--text-2)' }}>Expires</span>
            <span className="text-[13px]" style={{ color: 'var(--text-1)' }}>{new Date(peek.expires_at).toLocaleDateString()}</span>
          </div>
        </div>

        {userId ? (
          <button onClick={accept} disabled={accepting} className="btn-primary w-full">
            {accepting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            {' '}Accept invitation
          </button>
        ) : (
          <div className="space-y-2">
            <button onClick={() => setShowSignup(true)} className="btn-primary w-full">
              Create an account to join
            </button>
            <Link href="/login" className="btn-secondary w-full block text-center">
              I already have an account
            </Link>
            <div className="flex gap-2 text-[12px] p-3 rounded-lg bg-amber-50 text-amber-700">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              After signing in, return to this invite link to accept.
            </div>
          </div>
        )}
      </div>
    </Shell>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen gradient-mesh flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <p className="text-sm mt-2" style={{ color: 'var(--text-3)' }}>Team invitation</p>
        </div>
        {children}
      </div>
    </div>
  )
}
