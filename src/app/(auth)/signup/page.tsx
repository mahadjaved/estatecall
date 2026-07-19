'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { createClient } from '@/lib/supabase/client'
import { signupSchema, type SignupFormData } from '@/validations'

export default function SignupPage() {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [success, setSuccess] = useState(false)

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SignupFormData>({
    resolver: zodResolver(signupSchema),
  })

  async function onSubmit(data: SignupFormData) {
    setLoading(true)
    setError(null)

    const supabase = createClient()

    if (!supabase) {
      setError('Authentication is not configured. Please contact support.')
      setLoading(false)
      return
    }

    const { data: authData, error: authError } = await supabase.auth.signUp({
      email: data.email,
      password: data.password,
      options: {
        data: { business_name: data.businessName },
      },
    })

    if (authError) {
      setError(authError.message)
      setLoading(false)
      return
    }

    if (authData.user) {
      const slug = data.businessName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')

      const { error: bizError } = await supabase.from('businesses').insert({
        user_id: authData.user.id,
        name: data.businessName,
        slug,
      })

      if (bizError) {
        console.error('Failed to create business:', bizError)
      }
    }

    setSuccess(true)
    setLoading(false)
  }

  if (success) {
    return (
      <div className="animate-fade-in text-center">
        <div className="w-12 h-12 rounded-full mx-auto mb-4 flex items-center justify-center" style={{ background: 'var(--teal-100)' }}>
          <svg className="w-6 h-6" style={{ color: 'var(--teal-600)' }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
          </svg>
        </div>
        <h2 className="text-lg font-semibold mb-2" style={{ color: 'var(--text-1)' }}>Check your email</h2>
        <p className="text-[13px] mb-6" style={{ color: 'var(--text-3)' }}>
          We&apos;ve sent a confirmation link to your email address.
        </p>
        <Link href="/login" className="btn-primary inline-flex">
          Go to Sign In
        </Link>
      </div>
    )
  }

  return (
    <div className="animate-fade-in">
      <h2 className="text-lg font-semibold mb-6" style={{ color: 'var(--text-1)' }}>
        Create your account
      </h2>

      {error && (
        <div className="mb-4 p-3 rounded-lg text-sm bg-red-50 text-red-700 border border-red-200">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div>
          <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
            Business Name
          </label>
          <input
            type="text"
            className="input-field"
            placeholder="Your Real Estate Business"
            {...register('businessName')}
          />
          {errors.businessName && (
            <p className="text-[12px] mt-1 text-red-500">{errors.businessName.message}</p>
          )}
        </div>

        <div>
          <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
            Email
          </label>
          <input
            type="email"
            className="input-field"
            placeholder="you@example.com"
            {...register('email')}
          />
          {errors.email && (
            <p className="text-[12px] mt-1 text-red-500">{errors.email.message}</p>
          )}
        </div>

        <div>
          <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
            Password
          </label>
          <input
            type="password"
            className="input-field"
            placeholder="••••••••"
            {...register('password')}
          />
          {errors.password && (
            <p className="text-[12px] mt-1 text-red-500">{errors.password.message}</p>
          )}
        </div>

        <div>
          <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
            Confirm Password
          </label>
          <input
            type="password"
            className="input-field"
            placeholder="••••••••"
            {...register('confirmPassword')}
          />
          {errors.confirmPassword && (
            <p className="text-[12px] mt-1 text-red-500">{errors.confirmPassword.message}</p>
          )}
        </div>

        <button type="submit" disabled={loading} className="btn-primary w-full">
          {loading ? 'Creating account...' : 'Create Account'}
        </button>
      </form>

      <p className="text-center text-[13px] mt-6" style={{ color: 'var(--text-3)' }}>
        Already have an account?{' '}
        <Link href="/login" className="font-medium" style={{ color: 'var(--teal-600)' }}>
          Sign in
        </Link>
      </p>
    </div>
  )
}
