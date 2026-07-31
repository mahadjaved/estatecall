'use client'

/**
 * Settings → Created accounts (Owner only).
 *
 * Displays all created user accounts in the application (both verified and
 * unverified email addresses) with an option to delete accounts.
 * After pressing the delete button, a confirmation dialog asks the user to
 * type DELETE to confirm and displays the deleting account's email.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Crown,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react'

import { addToast } from '@/lib/toast-store'
import { cn } from '@/lib/utils'
import { CATEGORY } from '@/lib/settings-registry'
import type { SettingRegistration } from '@/lib/settings-registry'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

export const setting: SettingRegistration = {
  category: CATEGORY.accounts,
  key: 'created-accounts-panel',
  order: 1,
  minRole: 'owner',
}

interface AccountItem {
  id: string
  email: string
  full_name: string | null
  created_at: string
  email_confirmed_at: string | null
  is_verified: boolean
  last_sign_in_at: string | null
  is_self?: boolean
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

function initials(account: AccountItem) {
  const source = account.full_name || account.email || '?'
  const parts = source.trim().split(/\s+/).filter(Boolean)
  return (parts.length > 1 ? `${parts[0][0]}${parts[1][0]}` : source[0]).toUpperCase()
}

export default function CreatedAccountsSetting() {
  const [accounts, setAccounts] = useState<AccountItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | 'verified' | 'unverified'>('all')
  const [search, setSearch] = useState('')

  const [deleteTarget, setDeleteTarget] = useState<AccountItem | null>(null)
  const [confirmText, setConfirmText] = useState('')
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/account/created-accounts', { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.error || 'Could not load created accounts')
      }
      setAccounts(data.accounts || [])
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not load created accounts'
      setError(message)
      addToast({ title: message, type: 'error', variant: 'compact' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const verifiedCount = useMemo(() => accounts.filter((a) => a.is_verified).length, [accounts])
  const unverifiedCount = useMemo(() => accounts.filter((a) => !a.is_verified).length, [accounts])

  const filtered = useMemo(() => {
    return accounts.filter((acc) => {
      if (filter === 'verified' && !acc.is_verified) return false
      if (filter === 'unverified' && acc.is_verified) return false
      if (search.trim()) {
        const q = search.trim().toLowerCase()
        const emailMatch = acc.email.toLowerCase().includes(q)
        const nameMatch = (acc.full_name || '').toLowerCase().includes(q)
        const idMatch = acc.id.toLowerCase().includes(q)
        if (!emailMatch && !nameMatch && !idMatch) return false
      }
      return true
    })
  }, [accounts, filter, search])

  function openDeleteModal(account: AccountItem) {
    setDeleteTarget(account)
    setConfirmText('')
  }

  function closeDeleteModal() {
    setDeleteTarget(null)
    setConfirmText('')
  }

  async function confirmDelete(e?: React.FormEvent) {
    if (e) e.preventDefault()
    if (!deleteTarget || confirmText !== 'DELETE') return
    const target = deleteTarget

    setDeleting(true)
    try {
      const res = await fetch(`/api/account/created-accounts?id=${encodeURIComponent(target.id)}`, {
        method: 'DELETE',
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.error || 'Could not delete account')
      }
      setAccounts((prev) => prev.filter((a) => a.id !== target.id))
      closeDeleteModal()
      addToast({
        title: 'Account deleted',
        description: `Successfully deleted account ${target.email}`,
        type: 'success',
        variant: 'compact',
      })
    } catch (err) {
      addToast({
        title: err instanceof Error ? err.message : 'Could not delete account',
        type: 'error',
        variant: 'compact',
      })
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="rounded-xl border bg-card p-6 shadow-sm">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b pb-5">
        <div>
          <div className="flex items-center gap-2">
            <Users className="size-5 text-primary" />
            <h3 className="text-lg font-semibold text-foreground">Created accounts</h3>
            <span className="inline-flex items-center rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
              Owner only
            </span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            View all accounts created in this application (both verified and unverified email addresses) and delete accounts when needed.
          </p>
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => void load()}
              className="rounded-md p-2 text-muted-foreground hover:bg-muted"
            >
              <RefreshCw className={cn('size-4', loading && 'animate-spin')} />
            </button>
          </TooltipTrigger>
          <TooltipContent>Refresh account list</TooltipContent>
        </Tooltip>
      </div>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={cn(
              'rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
              filter === 'all'
                ? 'bg-primary text-primary-foreground'
                : 'bg-muted text-muted-foreground hover:text-foreground'
            )}
          >
            All ({accounts.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('verified')}
            className={cn(
              'rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
              filter === 'verified'
                ? 'bg-primary text-primary-foreground'
                : 'bg-muted text-muted-foreground hover:text-foreground'
            )}
          >
            Verified ({verifiedCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter('unverified')}
            className={cn(
              'rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
              filter === 'unverified'
                ? 'bg-primary text-primary-foreground'
                : 'bg-muted text-muted-foreground hover:text-foreground'
            )}
          >
            Unverified ({unverifiedCount})
          </button>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
          <input
            type="text"
            className="input-field pl-9 text-xs"
            placeholder="Search by email or name..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16 text-sm text-muted-foreground">
          <Loader2 className="mr-2 size-5 animate-spin text-primary" /> Loading created accounts…
        </div>
      ) : error ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-center text-sm text-destructive">
          {error}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          No created accounts match your filter.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((account) => {
            const self = account.is_self
            return (
              <div
                key={account.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-muted/20 p-4"
              >
                <div className="flex min-w-0 items-center gap-4">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">
                    {initials(account)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-foreground">
                        {account.email}
                      </span>
                      {self ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                          <Crown className="size-3" /> You (Owner)
                        </span>
                      ) : null}
                      {account.is_verified ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 className="size-3" /> Verified email
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">
                          <AlertTriangle className="size-3" /> Unverified email
                        </span>
                      )}
                    </div>
                    {account.full_name ? (
                      <p className="truncate text-xs text-muted-foreground">{account.full_name}</p>
                    ) : null}
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      Created on {formatDate(account.created_at)}
                      {account.last_sign_in_at
                        ? ` · Last sign in ${formatDate(account.last_sign_in_at)}`
                        : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openDeleteModal(account)}
                    disabled={self}
                    className={cn(
                      'rounded-md p-2 transition-colors',
                      self
                        ? 'cursor-not-allowed opacity-40 text-muted-foreground'
                        : 'text-destructive hover:bg-destructive/10'
                    )}
                    title={
                      self
                        ? 'You cannot delete your own active owner account'
                        : 'Delete account'
                    }
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {deleteTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
          onClick={closeDeleteModal}
        >
          <div
            className="popover-surface w-full max-w-md overflow-hidden rounded-xl border bg-card shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b p-5">
              <div className="flex items-center gap-2 text-destructive">
                <AlertTriangle className="size-5" />
                <h3 className="text-lg font-semibold text-foreground">Delete account</h3>
              </div>
              <button
                type="button"
                onClick={closeDeleteModal}
                className="rounded-full p-1 hover:bg-muted"
              >
                <X className="size-5" />
              </button>
            </div>

            <form onSubmit={confirmDelete}>
              <div className="space-y-4 p-6">
                <p className="text-sm text-foreground">
                  You are about to permanently delete the account for:
                </p>

                <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3.5">
                  <span className="block text-xs font-medium text-muted-foreground">
                    Deleting account&apos;s email:
                  </span>
                  <span className="mt-1 block font-mono text-base font-bold text-destructive select-all">
                    {deleteTarget.email}
                  </span>
                </div>

                <p className="text-xs text-muted-foreground leading-relaxed">
                  This will immediately revoke access and delete all data associated with this account.
                  This action cannot be undone.
                </p>

                <div className="space-y-1.5 pt-2">
                  <label htmlFor="confirm-delete-input" className="block text-sm font-medium text-foreground">
                    Please type <span className="font-mono font-bold text-destructive">DELETE</span> to confirm
                  </label>
                  <input
                    id="confirm-delete-input"
                    type="text"
                    className="input-field font-mono uppercase"
                    placeholder="DELETE"
                    value={confirmText}
                    onChange={(e) => setConfirmText(e.target.value)}
                    autoFocus
                    disabled={deleting}
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 border-t bg-muted/30 p-4">
                <button
                  type="button"
                  onClick={closeDeleteModal}
                  className="btn-secondary"
                  disabled={deleting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={confirmText !== 'DELETE' || deleting}
                  className="btn-primary min-w-[150px] bg-destructive text-destructive-foreground hover:bg-destructive/90 disabled:opacity-50"
                >
                  {deleting ? (
                    <Loader2 className="mr-2 size-4 animate-spin" />
                  ) : (
                    <Trash2 className="mr-2 size-4" />
                  )}
                  Delete account
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  )
}
