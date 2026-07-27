'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { AlertTriangle, CheckCircle2, Loader2, MailX, ShieldCheck, UsersRound } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { addToast } from '@/lib/toast-store'

type Peek =
  | { ok: true; business_name: string; role: 'admin' | 'agent' | 'viewer'; expires_at: string }
  | { ok: false; reason: 'not_found' | 'used' | 'expired' | 'server_error' }

const roleLabel = { admin: 'Admin', agent: 'Agent', viewer: 'Viewer' }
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

  const load = useCallback(async () => {
    setPeek(null)
    setUserId(undefined)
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
      window.location.href = '/admin'
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Could not accept invitation', type: 'error', variant: 'compact' })
      setAccepting(false)
    }
  }

  if (!peek || userId === undefined) {
    return <Shell><div className="card-surface p-10 text-center"><Loader2 className="w-6 h-6 animate-spin mx-auto" style={{ color: 'var(--teal-600)' }} /><p className="text-[13px] mt-3" style={{ color: 'var(--text-3)' }}>Verifying invitation…</p></div></Shell>
  }

  if (!peek.ok) {
    const [title, body] = failCopy[peek.reason]
    return <Shell><div className="card-surface p-8 text-center"><div className="w-12 h-12 rounded-xl mx-auto flex items-center justify-center bg-red-50"><MailX className="w-6 h-6 text-red-500" /></div><h1 className="text-lg font-semibold mt-4" style={{ color: 'var(--text-1)' }}>{title}</h1><p className="text-[13px] mt-2" style={{ color: 'var(--text-3)', lineHeight: 1.6 }}>{body}</p><div className="flex gap-2 justify-center mt-6"><button onClick={load} className="btn-secondary">Try again</button><Link href="/login" className="btn-primary">Sign in</Link></div></div></Shell>
  }

  return <Shell><div className="card-surface p-8"><div className="text-center"><div className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center" style={{ background: 'var(--teal-50)' }}><UsersRound className="w-7 h-7" style={{ color: 'var(--teal-600)' }} /></div><h1 className="text-xl font-bold mt-4" style={{ color: 'var(--text-1)' }}>Join {peek.business_name}</h1><p className="text-[13px] mt-2" style={{ color: 'var(--text-3)' }}>You have been invited to collaborate in this EstateCall dashboard.</p></div><div className="rounded-xl p-4 my-6" style={{ background: 'var(--bg-raised)', border: '1px solid hsl(var(--divider))' }}><div className="flex items-center justify-between py-2"><span className="text-[13px]" style={{ color: 'var(--text-2)' }}>Workspace</span><span className="text-[13px] font-semibold" style={{ color: 'var(--text-1)' }}>{peek.business_name}</span></div><div className="flex items-center justify-between py-2"><span className="text-[13px]" style={{ color: 'var(--text-2)' }}>Role</span><span className="badge" style={{ background: 'var(--teal-50)', color: 'var(--teal-700)', borderColor: 'var(--teal-200)' }}><ShieldCheck className="w-3 h-3" /> {roleLabel[peek.role]}</span></div><div className="flex items-center justify-between py-2"><span className="text-[13px]" style={{ color: 'var(--text-2)' }}>Expires</span><span className="text-[13px]" style={{ color: 'var(--text-1)' }}>{new Date(peek.expires_at).toLocaleDateString()}</span></div></div>{userId ? <button onClick={accept} disabled={accepting} className="btn-primary w-full">{accepting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Accept invitation</button> : <div className="space-y-2"><Link href="/signup" className="btn-primary w-full">Create an account to join</Link><Link href="/login" className="btn-secondary w-full">I already have an account</Link><div className="flex gap-2 text-[12px] p-3 rounded-lg bg-amber-50 text-amber-700"><AlertTriangle className="w-4 h-4 shrink-0" /> After signing in, return to this invite link to accept.</div></div>}</div></Shell>
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen gradient-mesh flex items-center justify-center p-4"><div className="w-full max-w-md"><div className="text-center mb-8"><h1 className="text-2xl font-bold text-gradient-teal">EstateCall</h1><p className="text-sm mt-2" style={{ color: 'var(--text-3)' }}>Team invitation</p></div>{children}</div></div>
}
