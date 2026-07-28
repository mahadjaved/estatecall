'use client'

/**
 * Settings → Login & security — password change + sign out everywhere.
 *
 * The password-change logic is ported unchanged from the old
 * `admin/settings/page.tsx` (`PasswordSection`) — re-authenticate with
 * the current password first (Supabase has no "verify password without
 * minting a session" endpoint), then `updateUser({password})`.
 *
 * "Sign out everywhere" is a real gap closed here:
 * `supabase.auth.signOut({ scope: 'global' })` revokes every refresh
 * token for the user across every device.
 */

import { useState } from 'react'
import { KeyRound, Loader2, LogOut, ShieldCheck } from 'lucide-react'

import { addToast } from '@/lib/toast-store'
import { createClient } from '@/lib/supabase/client'
import { CATEGORY } from '@/lib/settings-registry'
import type { SettingRegistration } from '@/lib/settings-registry'

export const setting: SettingRegistration = {
  category: CATEGORY.security,
  key: 'security-panel',
  order: 1,
}

const MIN_PASSWORD = 8

export default function SecuritySetting() {
  return (
    <div className="space-y-4">
      <PasswordCard />
      <SignOutCard />
    </div>
  )
}

function PasswordCard() {
  const supabase = createClient()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [saving, setSaving] = useState(false)
  const [show, setShow] = useState(false)

  const canSubmit = Boolean(current && next && confirm) && !saving

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (!supabase) return

    const {
      data: { user },
    } = await supabase.auth.getUser()
    const email = user?.email
    if (!email) {
      addToast({ title: 'This account has no email address, so the password cannot be changed here.', type: 'error', variant: 'compact' })
      return
    }
    if (next.length < MIN_PASSWORD) {
      addToast({ title: `New password must be at least ${MIN_PASSWORD} characters.`, type: 'error', variant: 'compact' })
      return
    }
    if (next !== confirm) {
      addToast({ title: 'New password and confirmation do not match.', type: 'error', variant: 'compact' })
      return
    }
    if (next === current) {
      addToast({ title: 'New password must be different from the current one.', type: 'error', variant: 'compact' })
      return
    }

    setSaving(true)
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password: current })
      if (signInError) {
        addToast({ title: 'Current password is incorrect.', type: 'error', variant: 'compact' })
        return
      }
      const { error: updateError } = await supabase.auth.updateUser({ password: next })
      if (updateError) {
        addToast({ title: updateError.message, type: 'error', variant: 'compact' })
        return
      }
      setCurrent('')
      setNext('')
      setConfirm('')
      addToast({ title: 'Password updated', description: 'Use your new password next time you sign in.', type: 'success', variant: 'compact' })
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Could not update password.', type: 'error', variant: 'compact' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="mb-4 flex items-center gap-2">
        <KeyRound className="size-4 text-primary" />
        <h3 className="text-base font-semibold text-foreground">Password</h3>
      </div>

      <form onSubmit={onSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-foreground" htmlFor="current-password">
            Current password
          </label>
          <input
            id="current-password"
            className="input-field"
            type={show ? 'text' : 'password'}
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            autoComplete="current-password"
            disabled={saving}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-foreground" htmlFor="new-password">
              New password
            </label>
            <input
              id="new-password"
              className="input-field"
              type={show ? 'text' : 'password'}
              value={next}
              onChange={(e) => setNext(e.target.value)}
              autoComplete="new-password"
              minLength={MIN_PASSWORD}
              disabled={saving}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-foreground" htmlFor="confirm-password">
              Confirm new password
            </label>
            <input
              id="confirm-password"
              className="input-field"
              type={show ? 'text' : 'password'}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="new-password"
              minLength={MIN_PASSWORD}
              disabled={saving}
            />
          </div>
        </div>

        <label className="flex select-none items-center gap-2 text-xs text-muted-foreground">
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className="rounded border-input" />
          Show passwords
        </label>

        <div className="flex items-center justify-between gap-4 pt-1">
          <p className="text-xs text-muted-foreground">Minimum {MIN_PASSWORD} characters.</p>
          <button type="submit" disabled={!canSubmit} className="btn-primary min-w-[160px]">
            {saving ? <Loader2 className="mr-2 size-4 animate-spin" /> : <ShieldCheck className="mr-2 size-4" />}
            Update password
          </button>
        </div>
      </form>
    </div>
  )
}

function SignOutCard() {
  const supabase = createClient()
  const [signingOut, setSigningOut] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)

  const onConfirm = async () => {
    if (!supabase) return
    setSigningOut(true)
    try {
      const { error } = await supabase.auth.signOut({ scope: 'global' })
      if (error) {
        addToast({ title: `Could not sign out everywhere: ${error.message}`, type: 'error', variant: 'compact' })
        return
      }
      window.location.href = '/login'
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="mb-4 flex items-center gap-2">
        <LogOut className="size-4 text-primary" />
        <h3 className="text-base font-semibold text-foreground">Active sessions</h3>
      </div>
      <p className="mb-4 text-sm text-muted-foreground">
        Sign out of this account on every device where you're currently signed in.
      </p>

      {!confirmOpen ? (
        <button type="button" className="btn-secondary" onClick={() => setConfirmOpen(true)}>
          <LogOut className="mr-1.5 size-4" /> Sign out everywhere
        </button>
      ) : (
        <div className="flex flex-col gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
          <p className="text-sm text-foreground">
            This immediately signs you out on every device, including this one. Continue?
          </p>
          <div className="flex gap-2">
            <button type="button" className="btn-secondary" onClick={() => setConfirmOpen(false)} disabled={signingOut}>
              Cancel
            </button>
            <button type="button" className="btn-primary bg-destructive hover:bg-destructive/90" onClick={onConfirm} disabled={signingOut}>
              {signingOut ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
              Sign out everywhere
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
