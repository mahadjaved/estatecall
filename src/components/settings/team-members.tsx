'use client'

/**
 * Team management (Settings → Team Members).
 *
 * Modelled on wacrm's members tab, adapted to EstateCall's business/role
 * model:
 *   - Roster with inline role editing, removal, and ownership transfer.
 *   - Pending invite links with copy / revoke and live expiry countdown.
 *   - A two-step invite dialog: configure → one-time share link.
 *
 * The plaintext invite token exists only in the create response, so the
 * result step makes it explicit that dismissing loses the link.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  Copy,
  Crown,
  Eye,
  Loader2,
  Mail,
  MessageCircle,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCog,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import type { BusinessRole } from '@/lib/business/access'
import { cn } from '@/lib/utils'

type InviteRole = 'admin' | 'agent' | 'viewer'

interface TeamMember {
  user_id: string
  full_name: string
  email: string | null
  role: BusinessRole
  joined_at: string
  last_sign_in_at?: string | null
  is_self?: boolean
}

interface Invitation {
  id: string
  role: InviteRole
  label: string | null
  created_at: string
  expires_at: string
}

const ROLE_META: Record<BusinessRole, { label: string; blurb: string; icon: typeof Crown; tone: string }> = {
  owner: {
    label: 'Owner',
    blurb: 'Full control of the workspace, including ownership transfer.',
    icon: Crown,
    tone: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30',
  },
  admin: {
    label: 'Admin',
    blurb: 'Manage the workspace, team, and every module.',
    icon: ShieldCheck,
    tone: 'bg-primary/10 text-primary border-primary/30',
  },
  agent: {
    label: 'Agent',
    blurb: 'Work listings, clients, viewings, and the shared inbox.',
    icon: UserCog,
    tone: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
  },
  viewer: {
    label: 'Viewer',
    blurb: 'Read-only access across the dashboard.',
    icon: Eye,
    tone: 'bg-muted text-muted-foreground border-border',
  },
}

const EXPIRY_OPTIONS = [
  { value: 1, label: '1 day' },
  { value: 7, label: '7 days' },
  { value: 30, label: '30 days' },
]

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

function formatExpiry(iso: string) {
  const ms = new Date(iso).getTime() - Date.now()
  if (ms <= 0) return 'Expired'
  const days = Math.floor(ms / 86_400_000)
  if (days >= 1) return `Expires in ${days} day${days === 1 ? '' : 's'}`
  const hours = Math.max(1, Math.floor(ms / 3_600_000))
  return `Expires in ${hours} hour${hours === 1 ? '' : 's'}`
}

function initials(member: TeamMember) {
  const source = member.full_name || member.email || '?'
  const parts = source.trim().split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase()
  return source.charAt(0).toUpperCase()
}

export default function TeamMembersSection({ openInvite = false }: { openInvite?: boolean }) {
  const [members, setMembers] = useState<TeamMember[]>([])
  const [invitations, setInvitations] = useState<Invitation[]>([])
  const [canManage, setCanManage] = useState(false)
  const [isOwner, setIsOwner] = useState(false)
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [busyMember, setBusyMember] = useState<string | null>(null)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [transferTarget, setTransferTarget] = useState<TeamMember | null>(null)
  const [removeTarget, setRemoveTarget] = useState<TeamMember | null>(null)

  const load = useCallback(async () => {
    try {
      const membersRes = await fetch('/api/account/members', { cache: 'no-store' })
      const membersJson = await membersRes.json().catch(() => ({}))
      if (!membersRes.ok) throw new Error(membersJson.error || 'Could not load team members')

      setMembers(membersJson.members || [])
      setCanManage(!!membersJson.can_manage)
      setIsOwner(!!membersJson.is_owner)
      setCurrentUserId(membersJson.current_user_id || null)

      if (membersJson.can_manage) {
        const invitesRes = await fetch('/api/account/invitations', { cache: 'no-store' })
        if (invitesRes.ok) {
          const invitesJson = await invitesRes.json().catch(() => ({}))
          setInvitations(invitesJson.invitations || [])
        }
      } else {
        setInvitations([])
      }
    } catch (err) {
      addToast({
        title: err instanceof Error ? err.message : 'Could not load team members',
        type: 'error',
        variant: 'compact',
      })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  // Global search / deep link can request the invite dialog on arrival.
  useEffect(() => {
    if (openInvite) setInviteOpen(true)
  }, [openInvite])

  async function updateRole(member: TeamMember, role: InviteRole) {
    if (member.role === role) return
    const previous = members
    setBusyMember(member.user_id)
    setMembers((prev) => prev.map((m) => (m.user_id === member.user_id ? { ...m, role } : m)))

    try {
      const res = await fetch(`/api/account/members/${member.user_id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Could not update role')
      addToast({ title: `${member.full_name} is now ${ROLE_META[role].label}`, type: 'success', variant: 'compact' })
    } catch (err) {
      setMembers(previous)
      addToast({
        title: err instanceof Error ? err.message : 'Could not update role',
        type: 'error',
        variant: 'compact',
      })
    } finally {
      setBusyMember(null)
    }
  }

  async function confirmRemove() {
    const member = removeTarget
    if (!member) return
    setBusyMember(member.user_id)
    try {
      const res = await fetch(`/api/account/members/${member.user_id}`, { method: 'DELETE' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Could not remove member')

      setMembers((prev) => prev.filter((m) => m.user_id !== member.user_id))
      addToast({ title: `${member.full_name} removed from the workspace`, type: 'success', variant: 'compact' })
      setRemoveTarget(null)

      // Removing yourself means losing access — bounce to the dashboard root.
      if (json.left) window.location.href = '/admin'
    } catch (err) {
      addToast({
        title: err instanceof Error ? err.message : 'Could not remove member',
        type: 'error',
        variant: 'compact',
      })
    } finally {
      setBusyMember(null)
    }
  }

  async function confirmTransfer() {
    const member = transferTarget
    if (!member) return
    setBusyMember(member.user_id)
    try {
      const res = await fetch('/api/account/transfer-ownership', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: member.user_id }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Could not transfer ownership')

      addToast({ title: `${member.full_name} is now the owner`, type: 'success', variant: 'full' })
      setTransferTarget(null)
      await load()
    } catch (err) {
      addToast({
        title: err instanceof Error ? err.message : 'Could not transfer ownership',
        type: 'error',
        variant: 'compact',
      })
    } finally {
      setBusyMember(null)
    }
  }

  async function revokeInvite(invite: Invitation) {
    const previous = invitations
    setInvitations((prev) => prev.filter((i) => i.id !== invite.id))
    const res = await fetch(`/api/account/invitations/${invite.id}`, { method: 'DELETE' })
    if (!res.ok) {
      setInvitations(previous)
      addToast({ title: 'Could not revoke invitation', type: 'error', variant: 'compact' })
    } else {
      addToast({ title: 'Invitation revoked', type: 'success', variant: 'compact' })
    }
  }

  return (
    <section id="members" className="bg-card border rounded-xl shadow-sm overflow-hidden scroll-mt-24">
      <div className="p-6 border-b bg-muted/30 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-primary" />
            <h2 className="font-semibold text-lg">Team Members</h2>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Invite teammates and control what each of them can do.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={load}
            className="p-2 rounded-md text-muted-foreground hover:bg-muted transition-colors"
            title="Refresh"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          {canManage && (
            <button onClick={() => setInviteOpen(true)} className="btn-primary">
              <Plus className="w-4 h-4 mr-2" /> Invite Member
            </button>
          )}
        </div>
      </div>

      <div className="p-6 space-y-6">
        {loading ? (
          <div className="py-12 flex justify-center">
            <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            <div className="space-y-3">
              {members.map((member) => {
                const meta = ROLE_META[member.role]
                const RoleIcon = meta.icon
                const isSelf = member.user_id === currentUserId
                const editable = canManage && member.role !== 'owner' && !isSelf
                const busy = busyMember === member.user_id

                return (
                  <div
                    key={member.user_id}
                    className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-lg border bg-muted/20"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-sm shrink-0">
                        {initials(member)}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate flex items-center gap-2">
                          {member.full_name}
                          {isSelf && (
                            <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground border rounded px-1.5 py-0.5">
                              You
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-muted-foreground truncate">
                          {member.email || 'Email hidden'} · Joined {formatDate(member.joined_at)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {editable ? (
                        <select
                          className="text-xs bg-background border rounded-md px-2 py-1.5 outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
                          value={member.role}
                          disabled={busy}
                          onChange={(e) => updateRole(member, e.target.value as InviteRole)}
                        >
                          <option value="admin">Admin</option>
                          <option value="agent">Agent</option>
                          <option value="viewer">Viewer</option>
                        </select>
                      ) : (
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium',
                            meta.tone
                          )}
                          title={meta.blurb}
                        >
                          <RoleIcon className="w-3 h-3" />
                          {meta.label}
                        </span>
                      )}

                      {isOwner && member.role !== 'owner' && (
                        <button
                          onClick={() => setTransferTarget(member)}
                          disabled={busy}
                          className="p-2 text-muted-foreground hover:text-amber-600 hover:bg-amber-500/10 rounded-md transition-colors disabled:opacity-50"
                          title="Transfer ownership"
                        >
                          <Crown className="w-4 h-4" />
                        </button>
                      )}

                      {(editable || (isSelf && member.role !== 'owner')) && (
                        <button
                          onClick={() => setRemoveTarget(member)}
                          disabled={busy}
                          className="p-2 text-destructive hover:bg-destructive/10 rounded-md transition-colors disabled:opacity-50"
                          title={isSelf ? 'Leave workspace' : 'Remove member'}
                        >
                          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            {canManage && (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Mail className="w-4 h-4 text-muted-foreground" />
                  Pending Invitations
                  {invitations.length > 0 && (
                    <span className="text-xs font-normal text-muted-foreground">({invitations.length})</span>
                  )}
                </h3>

                {invitations.length === 0 ? (
                  <p className="text-xs text-muted-foreground border border-dashed rounded-lg p-4 text-center">
                    No pending invitations. Create one to add a teammate.
                  </p>
                ) : (
                  <div className="grid gap-3">
                    {invitations.map((invite) => (
                      <div
                        key={invite.id}
                        className="flex items-center justify-between gap-4 p-4 rounded-lg border border-dashed bg-muted/10"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">{invite.label || 'Invite link'}</p>
                          <p className="text-xs text-muted-foreground">
                            {ROLE_META[invite.role].label} · {formatExpiry(invite.expires_at)}
                          </p>
                        </div>
                        <button
                          onClick={() => revokeInvite(invite)}
                          className="p-2 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-md transition-colors"
                          title="Revoke invitation"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {inviteOpen && (
        <InviteDialog
          onClose={() => setInviteOpen(false)}
          onCreated={(invitation) => setInvitations((prev) => [invitation, ...prev])}
        />
      )}

      {transferTarget && (
        <ConfirmDialog
          title="Transfer ownership"
          tone="warning"
          confirmLabel="Transfer ownership"
          busy={busyMember === transferTarget.user_id}
          onCancel={() => setTransferTarget(null)}
          onConfirm={confirmTransfer}
          body={
            <>
              <p>
                <strong>{transferTarget.full_name}</strong> will become the workspace owner, and you will be
                demoted to <strong>Admin</strong>.
              </p>
              <p className="mt-2">Only the new owner can transfer ownership back.</p>
            </>
          }
        />
      )}

      {removeTarget && (
        <ConfirmDialog
          title={removeTarget.user_id === currentUserId ? 'Leave workspace' : 'Remove member'}
          tone="danger"
          confirmLabel={removeTarget.user_id === currentUserId ? 'Leave workspace' : 'Remove member'}
          busy={busyMember === removeTarget.user_id}
          onCancel={() => setRemoveTarget(null)}
          onConfirm={confirmRemove}
          body={
            removeTarget.user_id === currentUserId ? (
              <p>You will immediately lose access to this workspace. An admin will have to invite you back.</p>
            ) : (
              <p>
                <strong>{removeTarget.full_name}</strong> will immediately lose access. Their past activity is
                kept.
              </p>
            )
          }
        />
      )}
    </section>
  )
}

/** Two-step invite dialog: configure the link, then share it exactly once. */
function InviteDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (invitation: Invitation) => void
}) {
  const [role, setRole] = useState<InviteRole>('agent')
  const [label, setLabel] = useState('')
  const [expiresInDays, setExpiresInDays] = useState(7)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [inviteUrl, setInviteUrl] = useState('')
  const [copied, setCopied] = useState(false)

  const roleBlurb = useMemo(() => ROLE_META[role].blurb, [role])

  async function create() {
    setCreating(true)
    setError(null)
    try {
      const res = await fetch('/api/account/invitations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role, label: label.trim() || null, expiresInDays }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Could not create invitation')

      setInviteUrl(json.url)
      onCreated(json.invitation)
      addToast({ title: 'Invite link created', type: 'success', variant: 'compact' })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create invitation')
    } finally {
      setCreating(false)
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(inviteUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      addToast({ title: 'Copy failed — select the link manually', type: 'error', variant: 'compact' })
    }
  }

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(
    `You've been invited to join our EstateCall workspace as ${ROLE_META[role].label}. Accept here: ${inviteUrl}`
  )}`

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <div
        className="popover-surface w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-6 border-b flex items-center justify-between">
          <div className="flex items-center gap-2">
            <UserPlus className="w-5 h-5 text-primary" />
            <h3 className="font-semibold text-lg">{inviteUrl ? 'Share the invite' : 'Invite teammate'}</h3>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-muted rounded-full">
            <X className="w-5 h-5" />
          </button>
        </div>

        {inviteUrl ? (
          <div className="p-6 space-y-4">
            <div className="flex gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-400">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <p>
                This link is shown once. Only its hash is stored, so if you close this dialog without copying it
                you will need to revoke and issue a new one.
              </p>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Invite URL
              </label>
              <div className="flex gap-2">
                <input
                  readOnly
                  value={inviteUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="input-field text-xs font-mono"
                />
                <button onClick={copy} className="btn-primary px-3 shrink-0" title="Copy link">
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className="btn-secondary w-full">
              <MessageCircle className="w-4 h-4 mr-2" />
              Share via WhatsApp
            </a>

            <button onClick={onClose} className="btn-primary w-full">
              Done
            </button>
          </div>
        ) : (
          <>
            <div className="p-6 space-y-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Role</label>
                <select
                  className="input-field"
                  value={role}
                  onChange={(e) => setRole(e.target.value as InviteRole)}
                >
                  <option value="admin">Admin</option>
                  <option value="agent">Agent</option>
                  <option value="viewer">Viewer</option>
                </select>
                <p className="text-xs text-muted-foreground">{roleBlurb}</p>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Link expires after</label>
                <div className="flex gap-2">
                  {EXPIRY_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setExpiresInDays(option.value)}
                      className={cn(
                        'flex-1 rounded-md border px-3 py-2 text-xs font-medium transition-colors',
                        expiresInDays === option.value
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'hover:bg-muted'
                      )}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">
                  Label <span className="text-muted-foreground font-normal">(optional)</span>
                </label>
                <input
                  className="input-field"
                  value={label}
                  maxLength={80}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. Sales team — Q3 hires"
                />
                <p className="text-xs text-muted-foreground">
                  Only you see this. It helps identify the link in the pending list.
                </p>
              </div>

              {error && (
                <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  {error}
                </p>
              )}
            </div>

            <div className="p-6 border-t flex justify-end gap-3 bg-muted/30">
              <button onClick={onClose} className="btn-secondary">
                Cancel
              </button>
              <button onClick={create} disabled={creating} className="btn-primary min-w-[150px]">
                {creating ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Plus className="w-4 h-4 mr-2" />}
                Create invite
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function ConfirmDialog({
  title,
  body,
  confirmLabel,
  tone,
  busy,
  onCancel,
  onConfirm,
}: {
  title: string
  body: React.ReactNode
  confirmLabel: string
  tone: 'danger' | 'warning'
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={onCancel}>
      <div
        className="popover-surface w-full max-w-sm overflow-hidden animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-6 space-y-3">
          <div
            className={cn(
              'w-10 h-10 rounded-lg flex items-center justify-center',
              tone === 'danger' ? 'bg-destructive/10 text-destructive' : 'bg-amber-500/10 text-amber-600'
            )}
          >
            {tone === 'danger' ? <Trash2 className="w-5 h-5" /> : <Crown className="w-5 h-5" />}
          </div>
          <h3 className="font-semibold text-lg">{title}</h3>
          <div className="text-sm text-muted-foreground leading-relaxed">{body}</div>
        </div>
        <div className="p-4 border-t flex justify-end gap-3 bg-muted/30">
          <button onClick={onCancel} className="btn-secondary">
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={busy}
            className={cn(
              'btn-primary min-w-[140px]',
              tone === 'danger' && 'bg-destructive hover:bg-destructive/90 text-destructive-foreground'
            )}
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
