'use client'

/**
 * Settings → Login & security → Delete account
 *
 * Permanent account deletion:
 *  - Requires password re-entry for confirmation (security)
 *  - Calls POST /api/account/delete which:
 *    * Verifies password via anon signIn
 *    * Deletes all owned businesses (cascades to listings, leads, appointments, contacts, messages, tickets, etc.)
 *    * Wipes storage (avatars, chat-media, listing photos, website assets)
 *    * Deletes auth user via service_role -> DB cascades clean everything
 *  - After success, signs out locally and redirects to /login
 */

import { useState } from 'react'
import { AlertTriangle, Loader2, Trash2, Eye, EyeOff } from 'lucide-react'

import { addToast } from '@/lib/toast-store'
import { createClient } from '@/lib/supabase/client'
import { CATEGORY } from '@/lib/settings-registry'
import type { SettingRegistration } from '@/lib/settings-registry'

export const setting: SettingRegistration = {
  category: CATEGORY.security,
  key: 'delete-account',
  order: 99,
}

export default function DeleteAccountSetting() {
  const [isOpen, setIsOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [confirmText, setConfirmText] = useState('')
  const [deleting, setDeleting] = useState(false)

  const supabase = createClient()

  const canDelete = password.length > 0 && confirmText.trim().toUpperCase() === 'DELETE' && !deleting

  const openModal = () => {
    setPassword('')
    setConfirmText('')
    setShowPassword(false)
    setIsOpen(true)
  }

  const closeModal = () => {
    if (deleting) return
    setIsOpen(false)
    setPassword('')
    setConfirmText('')
  }

  const handleDelete = async () => {
    if (!canDelete) return
    setDeleting(true)
    try {
      const res = await fetch('/api/account/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      })

      const data = await res.json().catch(() => ({}))

      if (!res.ok) {
        const msg = data?.error || 'Could not delete account. Please try again.'
        addToast({ title: msg, type: 'error', variant: 'compact' })
        setDeleting(false)
        return
      }

      addToast({
        title: 'Account deleted',
        description: 'Your account and all associated data have been permanently removed.',
        type: 'success',
        variant: 'compact',
      })

      // Clear local session – best effort. Server already deleted user + signed out.
      try {
        if (supabase) {
          await supabase.auth.signOut({ scope: 'global' })
        }
      } catch {}

      // Give toast a moment to show, then redirect
      setTimeout(() => {
        window.location.href = '/login'
      }, 800)
    } catch (err) {
      addToast({
        title: err instanceof Error ? err.message : 'Unexpected error while deleting account.',
        type: 'error',
        variant: 'compact',
      })
      setDeleting(false)
    }
  }

  return (
    <>
      <div className="rounded-xl border border-destructive/30 bg-card p-5">
        <div className="mb-3 flex items-center gap-2">
          <div className="flex size-7 items-center justify-center rounded-full bg-destructive/10">
            <AlertTriangle className="size-4 text-destructive" />
          </div>
          <h3 className="text-base font-semibold text-foreground">Danger zone</h3>
        </div>

        <div className="space-y-3">
          <div>
            <h4 className="text-sm font-semibold text-foreground">Delete account</h4>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              Permanently delete your account and all associated data — including your businesses, listings,
              leads, appointments, contacts, messages, tickets, AI knowledge base, WhatsApp configuration and
              website. This action is <span className="font-semibold text-foreground">irreversible</span>.
            </p>
          </div>

          <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
            <li>All businesses you own will be deleted with everything inside them.</li>
            <li>Memberships in other workspaces will be removed.</li>
            <li>Uploaded files (avatars, chat media, listing photos) will be wiped where possible.</li>
            <li>You will be signed out everywhere immediately.</li>
          </ul>

          <div className="pt-2">
            <button type="button" onClick={openModal} className="btn-primary bg-destructive hover:bg-destructive/90">
              <Trash2 className="mr-2 size-4" />
              Delete my account
            </button>
          </div>
        </div>
      </div>

      {isOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          {/* backdrop */}
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={closeModal} />

          {/* modal */}
          <div className="relative z-10 w-full max-w-md rounded-xl border bg-background p-6 shadow-xl animate-in fade-in zoom-in-95">
            <div className="mb-4 flex items-start gap-3">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-destructive/10">
                <AlertTriangle className="size-5 text-destructive" />
              </div>
              <div className="flex-1">
                <h3 className="text-base font-semibold text-foreground">Delete account permanently?</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                  This will immediately wipe your account from the database. You will lose access to all your
                  data. This cannot be undone.
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                disabled={deleting}
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-foreground" htmlFor="delete-confirm-password">
                  Confirm your password
                </label>
                <div className="relative">
                  <input
                    id="delete-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your current password"
                    autoComplete="current-password"
                    disabled={deleting}
                    className="input-field pr-10"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    tabIndex={-1}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
                <p className="text-xs text-muted-foreground">For security, we need to verify it&apos;s really you.</p>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium text-foreground" htmlFor="delete-confirm-text">
                  Type <span className="font-mono font-semibold">DELETE</span> to confirm
                </label>
                <input
                  id="delete-confirm-text"
                  type="text"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="DELETE"
                  disabled={deleting}
                  className="input-field font-mono"
                />
              </div>

              <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-xs leading-relaxed text-muted-foreground">
                <strong className="font-semibold text-foreground">Warning:</strong> All business data, listings,
                CRM contacts, messages, AI configs, and files will be permanently deleted from the database.
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button type="button" className="btn-secondary" onClick={closeModal} disabled={deleting}>
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={!canDelete}
                  className="btn-primary min-w-[150px] bg-destructive hover:bg-destructive/90 disabled:opacity-50"
                >
                  {deleting ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Trash2 className="mr-2 size-4" />}
                  {deleting ? 'Deleting…' : 'Delete account'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
