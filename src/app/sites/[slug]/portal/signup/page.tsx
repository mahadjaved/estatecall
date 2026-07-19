'use client'

import { useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { useClientAuth } from '@/lib/client-auth'
import { Loader2, Eye, EyeOff } from 'lucide-react'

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
      <div className="min-h-screen flex items-center justify-center" style={{ background: '#f5f3ef' }}>
        <Loader2 className="w-6 h-6 animate-spin" style={{ color: '#1a3a2a' }} />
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
      setSuccess('Account created! Check your email for a confirmation link, then sign in.')
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex" style={{ background: '#f5f3ef', fontFamily: 'Inter' }}>
      <div className="hidden lg:flex lg:w-1/2 items-center justify-center p-12" style={{ background: 'linear-gradient(135deg, #1a3a2a 0%, #2d5a3d 50%, #1a3a2a 100%)' }}>
        <div className="max-w-md text-center">
          <div className="w-16 h-16 rounded-2xl mx-auto mb-8 flex items-center justify-center" style={{ background: 'rgba(255,255,255,0.15)' }}>
            <span className="text-white text-[28px] font-bold">E</span>
          </div>
          <h1 className="text-[32px] font-bold text-white mb-4 leading-tight">Create Your<br />Client Account</h1>
          <p className="text-[15px] text-white/70 leading-relaxed">Sign up to view your property appointments, reschedule viewings, and connect with our support team.</p>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center p-8">
        <div className="w-full max-w-[380px]">
          <div className="lg:hidden flex items-center gap-2 mb-8">
            <div className="w-9 h-9 rounded-lg flex items-center justify-center" style={{ background: '#1a3a2a' }}>
              <span className="text-white text-[15px] font-bold">E</span>
            </div>
            <span className="text-[17px] font-bold" style={{ color: '#1a1a1a' }}>EstateCall</span>
          </div>

          <h2 className="text-[24px] font-bold mb-1" style={{ color: '#1a1a1a' }}>Sign Up</h2>
          <p className="text-[14px] mb-8" style={{ color: '#888' }}>Create an account to manage your appointments</p>

          {error && (
            <div className="mb-4 p-3 rounded-xl text-[13px] font-medium" style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b' }}>
              {error}
            </div>
          )}

          {success && (
            <div className="mb-4 p-3 rounded-xl text-[13px] font-medium" style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', color: '#166534' }}>
              {success}
            </div>
          )}

          <div className="space-y-4 mb-6">
            <div>
              <label className="text-[12px] font-semibold mb-1.5 block" style={{ color: '#555' }}>Full Name</label>
              <input
                type="text"
                placeholder="John Doe"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-4 py-3 rounded-xl border text-[14px] outline-none focus:ring-2"
                style={{ borderColor: '#ddd', background: '#fff', color: '#1a1a1a' }}
              />
            </div>
            <div>
              <label className="text-[12px] font-semibold mb-1.5 block" style={{ color: '#555' }}>Email</label>
              <input
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-4 py-3 rounded-xl border text-[14px] outline-none focus:ring-2"
                style={{ borderColor: '#ddd', background: '#fff', color: '#1a1a1a' }}
              />
            </div>
            <div>
              <label className="text-[12px] font-semibold mb-1.5 block" style={{ color: '#555' }}>Password</label>
              <div className="relative">
                <input
                  type={showPw ? 'text' : 'password'}
                  placeholder="Min. 6 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSignup()}
                  className="w-full px-4 py-3 pr-10 rounded-xl border text-[14px] outline-none focus:ring-2"
                  style={{ borderColor: '#ddd', background: '#fff', color: '#1a1a1a' }}
                />
                <button type="button" onClick={() => setShowPw(!showPw)} className="absolute right-3 top-1/2 -translate-y-1/2" style={{ color: '#aaa' }}>
                  {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          <button
            onClick={handleSignup}
            disabled={loading || !name.trim() || !email.trim() || !password.trim()}
            className="w-full py-3 rounded-xl text-[14px] font-semibold text-white disabled:opacity-50 flex items-center justify-center gap-2"
            style={{ background: '#1a3a2a' }}
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Create Account'}
          </button>

          <p className="text-center text-[13px] mt-6" style={{ color: '#888' }}>
            Already have an account?{' '}
            <Link href={`/sites/${slug}/portal/login`} className="font-semibold" style={{ color: '#1a3a2a' }}>Sign In</Link>
          </p>

          <div className="mt-8 pt-6 border-t text-center" style={{ borderColor: '#eee' }}>
            <Link href={`/sites/${slug}`} className="text-[12px] font-medium hover:opacity-70" style={{ color: '#888' }}>
              ← Back to {slug}
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
