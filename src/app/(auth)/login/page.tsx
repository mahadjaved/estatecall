'use client'

import { Suspense, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowRight, LockKeyhole, Mail } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { authCallbackUrl } from '@/lib/auth-redirect'
import { loginSchema, type LoginFormData } from '@/validations'

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  )
}

function LoginForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [unverified, setUnverified] = useState(false)
  const [resending, setResending] = useState(false)
  const [resent, setResent] = useState(false)
  const { register, handleSubmit, getValues, formState: { errors } } = useForm<LoginFormData>({ resolver: zodResolver(loginSchema) })

  // Surface failures bounced back from /auth/callback (expired or already-used
  // verification links) instead of dropping the user on a silent login form.
  useEffect(() => {
    if (searchParams.get('unverified') === 'true') {
      setUnverified(true)
    }
    const callbackError = searchParams.get('error')
    if (callbackError) setError(decodeURIComponent(callbackError))
  }, [searchParams])

  async function onSubmit(data: LoginFormData) {
    setLoading(true); setError(null); setUnverified(false); setResent(false)
    const supabase = createClient()
    if (!supabase) { setError('Authentication is not configured. Please contact support.'); setLoading(false); return }
    const { data: { user }, error: authError } = await supabase.auth.signInWithPassword({ email: data.email, password: data.password })
    
    if (authError) {
      setError(authError.message)
      setLoading(false)
      return
    }

    if (user && !user.email_confirmed_at) {
      setUnverified(true)
      setLoading(false)
      // Sign out so they don't have a partial session that lets them past
      // middleware but shows empty dashboards.
      await supabase.auth.signOut()
      return
    }

    router.push('/admin'); router.refresh()
  }

  async function onResend() {
    setResending(true); setError(null)
    const supabase = createClient()
    if (!supabase) return
    const email = getValues('email')
    const { error: resendError } = await supabase.auth.resend({
      type: 'signup',
      email,
      options: {
        emailRedirectTo: authCallbackUrl('/admin'),
      },
    })
    if (resendError) {
      setError(resendError.message)
    } else {
      setResent(true)
    }
    setResending(false)
  }

  return (
    <div className="animate-fade-in">
      <p className="text-sm font-medium text-teal-700">Welcome back</p>
      <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">Sign in to your dashboard</h2>
      <p className="mt-3 text-sm leading-6 text-slate-500">Manage the day-to-day details that keep your business running smoothly.</p>
      
      {error && <div role="alert" className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      
      {unverified && (
        <div role="alert" className="mt-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <p className="font-semibold">Verify your email</p>
          <p className="mt-1">You need to confirm your email address before you can sign in.</p>
          <button
            type="button"
            onClick={onResend}
            disabled={resending || resent}
            className="mt-3 font-semibold text-amber-900 underline underline-offset-2 hover:no-underline disabled:opacity-50"
          >
            {resending ? 'Sending…' : resent ? 'Verification email sent!' : 'Resend verification email'}
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="mt-8 space-y-5">
        <div>
          <label className="mb-2 block text-sm font-medium text-slate-700">Email address</label>
          <div className="relative"><Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input type="email" autoComplete="email" className="h-12 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-teal-600 focus:ring-4 focus:ring-teal-600/10" placeholder="you@company.com" {...register('email')} /></div>
          {errors.email && <p className="mt-1.5 text-xs text-red-600">{errors.email.message}</p>}
        </div>
        <div>
          <label className="mb-2 block text-sm font-medium text-slate-700">Password</label>
          <div className="relative"><LockKeyhole className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input type="password" autoComplete="current-password" className="h-12 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-teal-600 focus:ring-4 focus:ring-teal-600/10" placeholder="Enter your password" {...register('password')} /></div>
          {errors.password && <p className="mt-1.5 text-xs text-red-600">{errors.password.message}</p>}
        </div>
        <button type="submit" disabled={loading} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#102b2d] text-sm font-semibold text-white shadow-lg shadow-teal-950/10 transition hover:bg-[#174247] disabled:cursor-not-allowed disabled:opacity-60">
          {loading ? 'Signing you in…' : <>Sign in <ArrowRight className="h-4 w-4" /></>}
        </button>
      </form>
      <p className="mt-7 text-center text-xs text-slate-400">Dashboard access is provided by invitation.</p>
    </div>
  )
}
