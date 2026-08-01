'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  Copy,
  Crown,
  KeyRound,
  Loader2,
  Mail,
  MessageCircle,
  Plus,
  RefreshCw,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react'
import { PermissionGrid } from '@/components/permission-grid'
import {
  EMPTY_PERMISSIONS,
  FULL_PERMISSIONS,
  normalizePermissions,
  PERMISSION_DEFINITIONS,
  type PermissionSet,
} from '@/lib/permissions'
import { addToast } from '@/lib/toast-store'
import { cn } from '@/lib/utils'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

interface TeamMember {
  user_id: string
  full_name: string
  email: string | null
  role: string
  permissions: PermissionSet
  joined_at: string
  is_active: boolean
  is_self?: boolean
}

interface Invitation {
  id: string
  permissions: PermissionSet
  label: string | null
  created_at: string
  expires_at: string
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
  return (parts.length > 1 ? `${parts[0][0]}${parts[1][0]}` : source[0]).toUpperCase()
}

function permissionSummary(permissions: PermissionSet) {
  const enabled = PERMISSION_DEFINITIONS.filter((item) => permissions[item.key] !== 'none')
  const full = enabled.filter((item) => permissions[item.key] === 'full').length
  return `${enabled.length} page${enabled.length === 1 ? '' : 's'} · ${full} Full Access`
}

export default function TeamMembersSection({ openInvite = false }: { openInvite?: boolean }) {
  const [members, setMembers] = useState<TeamMember[]>([])
  const [invitations, setInvitations] = useState<Invitation[]>([])
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [busyMember, setBusyMember] = useState<string | null>(null)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [permissionTarget, setPermissionTarget] = useState<TeamMember | null>(null)
  const [transferTarget, setTransferTarget] = useState<TeamMember | null>(null)
  const [removeTarget, setRemoveTarget] = useState<TeamMember | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [membersRes, invitesRes] = await Promise.all([
        fetch('/api/account/members', { cache: 'no-store' }),
        fetch('/api/account/invitations', { cache: 'no-store' }),
      ])
      const membersJson = await membersRes.json().catch(() => ({}))
      if (!membersRes.ok) throw new Error(membersJson.error || 'Could not load Sales Agents')
      const inviteJson = invitesRes.ok ? await invitesRes.json().catch(() => ({})) : {}

      setMembers(
        (membersJson.members || []).map((member: TeamMember) => ({
          ...member,
          permissions: member.role === 'owner'
            ? { ...FULL_PERMISSIONS }
            : normalizePermissions(member.permissions),
        }))
      )
      setInvitations(
        (inviteJson.invitations || []).map((invite: Invitation) => ({
          ...invite,
          permissions: normalizePermissions(invite.permissions),
        }))
      )
      setCurrentUserId(membersJson.current_user_id || null)
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : 'Could not load Sales Agents',
        type: 'error',
        variant: 'compact',
      })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])
  useEffect(() => { if (openInvite) setInviteOpen(true) }, [openInvite])

  async function savePermissions(member: TeamMember, permissions: PermissionSet) {
    setBusyMember(member.user_id)
    try {
      const response = await fetch(`/api/account/members/${member.user_id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ permissions }),
      })
      const json = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(json.error || 'Could not save permissions')
      setMembers((current) => current.map((item) =>
        item.user_id === member.user_id ? { ...item, permissions } : item
      ))
      setPermissionTarget(null)
      addToast({ title: `${member.full_name}'s permissions were updated`, type: 'success', variant: 'compact' })
    } catch (error) {
      addToast({ title: error instanceof Error ? error.message : 'Could not save permissions', type: 'error', variant: 'compact' })
    } finally {
      setBusyMember(null)
    }
  }

  async function confirmRemove() {
    if (!removeTarget) return
    const member = removeTarget
    setBusyMember(member.user_id)
    try {
      const response = await fetch(`/api/account/members/${member.user_id}`, { method: 'DELETE' })
      const json = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(json.error || 'Could not remove Sales Agent')
      setMembers((current) => current.filter((item) => item.user_id !== member.user_id))
      setRemoveTarget(null)
      addToast({ title: `${member.full_name} was removed`, type: 'success', variant: 'compact' })
    } catch (error) {
      addToast({ title: error instanceof Error ? error.message : 'Could not remove Sales Agent', type: 'error', variant: 'compact' })
    } finally {
      setBusyMember(null)
    }
  }

  async function confirmTransfer() {
    if (!transferTarget) return
    const member = transferTarget
    setBusyMember(member.user_id)
    try {
      const response = await fetch('/api/account/transfer-ownership', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: member.user_id }),
      })
      const json = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(json.error || 'Could not transfer ownership')
      setTransferTarget(null)
      addToast({ title: `${member.full_name} is now the workspace owner`, type: 'success', variant: 'full' })
      await load()
    } catch (error) {
      addToast({ title: error instanceof Error ? error.message : 'Could not transfer ownership', type: 'error', variant: 'compact' })
    } finally {
      setBusyMember(null)
    }
  }

  async function revokeInvite(invite: Invitation) {
    const response = await fetch(`/api/account/invitations/${invite.id}`, { method: 'DELETE' })
    if (!response.ok) {
      addToast({ title: 'Could not revoke invitation', type: 'error', variant: 'compact' })
      return
    }
    setInvitations((current) => current.filter((item) => item.id !== invite.id))
    addToast({ title: 'Invitation revoked', type: 'success', variant: 'compact' })
  }

  return (
    <section id="members" className="overflow-hidden rounded-xl border bg-card shadow-sm scroll-mt-24">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b bg-muted/30 p-6">
        <div>
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-primary" />
            <h2 className="text-lg font-semibold">Workspace access</h2>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Every invite creates a Sales Agent. Access is controlled page by page, not by a preset role.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <button onClick={() => void load()} className="rounded-md p-2 text-muted-foreground hover:bg-muted">
                <RefreshCw className="h-4 w-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent>Refresh</TooltipContent>
          </Tooltip>
          <button onClick={() => setInviteOpen(true)} className="btn-primary">
            <Plus className="mr-2 h-4 w-4" /> Invite Sales Agent
          </button>
        </div>
      </div>

      <div className="space-y-6 p-6">
        {loading ? (
          <div className="flex justify-center py-12"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /></div>
        ) : (
          <>
            <div className="space-y-3">
              {members.map((member) => {
                const owner = member.role === 'owner'
                const self = member.user_id === currentUserId
                const busy = busyMember === member.user_id
                return (
                  <div key={member.user_id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-muted/20 p-4">
                    <div className="flex min-w-0 items-center gap-4">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">
                        {initials(member)}
                      </div>
                      <div className="min-w-0">
                        <p className="flex items-center gap-2 truncate text-sm font-semibold">
                          {member.full_name}
                          {self ? <span className="rounded border px-1.5 py-0.5 text-[10px] uppercase text-muted-foreground">You</span> : null}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {member.email || 'No email'} · Joined {formatDate(member.joined_at)}
                        </p>
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          {owner ? 'Workspace Owner · Full Access to every page' : permissionSummary(member.permissions)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {owner ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                          <Crown className="h-3 w-3" /> Owner
                        </span>
                      ) : (
                        <button onClick={() => setPermissionTarget(member)} disabled={busy} className="btn-secondary h-9 text-xs">
                          <KeyRound className="mr-1.5 h-3.5 w-3.5" /> Permissions
                        </button>
                      )}
                      {!owner ? (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button onClick={() => setTransferTarget(member)} disabled={busy} className="rounded-md p-2 text-muted-foreground hover:bg-amber-500/10 hover:text-amber-600">
                              <Crown className="h-4 w-4" />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent>Transfer ownership</TooltipContent>
                        </Tooltip>
                      ) : null}
                      {!owner ? (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button onClick={() => setRemoveTarget(member)} disabled={busy} className="rounded-md p-2 text-destructive hover:bg-destructive/10">
                              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                            </button>
                          </TooltipTrigger>
                          <TooltipContent>Remove</TooltipContent>
                        </Tooltip>
                      ) : null}
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="space-y-3">
              <h3 className="flex items-center gap-2 text-sm font-semibold"><Mail className="h-4 w-4 text-muted-foreground" /> Pending invitations</h3>
              {invitations.length === 0 ? (
                <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">No pending invitations.</p>
              ) : invitations.map((invite) => (
                <div key={invite.id} className="flex items-center justify-between gap-4 rounded-lg border border-dashed p-4">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{invite.label || 'Sales Agent invite'}</p>
                    <p className="text-xs text-muted-foreground">{permissionSummary(invite.permissions)} · {formatExpiry(invite.expires_at)}</p>
                  </div>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button onClick={() => void revokeInvite(invite)} className="rounded-md p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>Revoke invitation</TooltipContent>
                  </Tooltip>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {inviteOpen ? (
        <InviteDialog
          onClose={() => setInviteOpen(false)}
          onCreated={(invite) => setInvitations((current) => [invite, ...current])}
        />
      ) : null}
      {permissionTarget ? (
        <PermissionDialog
          member={permissionTarget}
          busy={busyMember === permissionTarget.user_id}
          onClose={() => setPermissionTarget(null)}
          onSave={(permissions) => void savePermissions(permissionTarget, permissions)}
        />
      ) : null}
      {transferTarget ? (
        <ConfirmDialog
          title="Transfer workspace ownership"
          body={<p><strong>{transferTarget.full_name}</strong> will become the sole owner. Your account will become a Sales Agent with Full Access.</p>}
          confirmLabel="Transfer ownership"
          busy={busyMember === transferTarget.user_id}
          tone="warning"
          onCancel={() => setTransferTarget(null)}
          onConfirm={() => void confirmTransfer()}
        />
      ) : null}
      {removeTarget ? (
        <ConfirmDialog
          title="Remove Sales Agent"
          body={<p><strong>{removeTarget.full_name}</strong> will immediately lose dashboard access. Assignment history is retained.</p>}
          confirmLabel="Remove Sales Agent"
          busy={busyMember === removeTarget.user_id}
          tone="danger"
          onCancel={() => setRemoveTarget(null)}
          onConfirm={() => void confirmRemove()}
        />
      ) : null}
    </section>
  )
}

function InviteDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (invite: Invitation) => void }) {
  const [permissions, setPermissions] = useState<PermissionSet>({ ...EMPTY_PERMISSIONS })
  const [label, setLabel] = useState('')
  const [expiresInDays, setExpiresInDays] = useState(7)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [url, setUrl] = useState('')
  const [copied, setCopied] = useState(false)
  const enabledCount = useMemo(() => Object.values(permissions).filter((access) => access !== 'none').length, [permissions])

  async function create() {
    setCreating(true)
    setError(null)
    try {
      const response = await fetch('/api/account/invitations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ permissions, label: label.trim() || null, expiresInDays }),
      })
      const json = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(json.error || 'Could not create invitation')
      setUrl(json.url)
      onCreated({ ...json.invitation, permissions: normalizePermissions(json.invitation.permissions) })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create invitation')
    } finally {
      setCreating(false)
    }
  }

  async function copy() {
    await navigator.clipboard.writeText(url)
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(`You've been invited as a Sales Agent. Accept here: ${url}`)}`

  return (
    <ModalShell onClose={onClose} wide={!url} title={url ? 'Share the invite' : 'Invite Sales Agent'} icon={<UserPlus className="h-5 w-5 text-primary" />}>
      {url ? (
        <div className="space-y-4 p-6">
          <div className="flex gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> This link is shown once. Copy it before closing.
          </div>
          <div className="flex gap-2">
            <input readOnly value={url} onFocus={(event) => event.currentTarget.select()} className="input-field font-mono text-xs" />
            <button onClick={() => void copy()} className="btn-primary px-3">{copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}</button>
          </div>
          <a href={whatsappHref} target="_blank" rel="noreferrer" className="btn-secondary w-full"><MessageCircle className="mr-2 h-4 w-4" /> Share via WhatsApp</a>
          <button onClick={onClose} className="btn-primary w-full">Done</button>
        </div>
      ) : (
        <>
          <div className="max-h-[70vh] space-y-5 overflow-y-auto p-6">
            <div>
              <h4 className="text-sm font-semibold">Page permissions</h4>
              <p className="mt-1 text-xs text-muted-foreground">Toggle a page, click its card, then choose View only or Full Access.</p>
            </div>
            <PermissionGrid value={permissions} onChange={setPermissions} />
            <div className="grid gap-4 border-t pt-5 sm:grid-cols-2">
              <div className="space-y-2">
                <label className="text-sm font-medium">Link expires after</label>
                <div className="flex gap-2">
                  {EXPIRY_OPTIONS.map((option) => (
                    <button key={option.value} type="button" onClick={() => setExpiresInDays(option.value)} className={cn('flex-1 rounded-md border px-3 py-2 text-xs font-medium', expiresInDays === option.value && 'border-primary bg-primary text-primary-foreground')}>{option.label}</button>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Label <span className="font-normal text-muted-foreground">(optional)</span></label>
                <input value={label} onChange={(event) => setLabel(event.target.value)} maxLength={80} className="input-field" placeholder="e.g. John — Sales" />
              </div>
            </div>
            {error ? <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</p> : null}
          </div>
          <div className="flex items-center justify-between gap-3 border-t bg-muted/30 p-5">
            <span className="text-xs text-muted-foreground">{enabledCount} page{enabledCount === 1 ? '' : 's'} enabled</span>
            <div className="flex gap-3">
              <button onClick={onClose} className="btn-secondary">Cancel</button>
              <button onClick={() => void create()} disabled={creating} className="btn-primary min-w-[150px]">
                {creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />} Create invite
              </button>
            </div>
          </div>
        </>
      )}
    </ModalShell>
  )
}

function PermissionDialog({ member, busy, onClose, onSave }: { member: TeamMember; busy: boolean; onClose: () => void; onSave: (permissions: PermissionSet) => void }) {
  const [permissions, setPermissions] = useState<PermissionSet>(() => normalizePermissions(member.permissions))
  return (
    <ModalShell onClose={onClose} wide title={`Permissions · ${member.full_name}`} icon={<KeyRound className="h-5 w-5 text-primary" />}>
      <div className="max-h-[70vh] space-y-4 overflow-y-auto p-6">
        <p className="text-xs text-muted-foreground">Changes apply immediately on the agent’s next request. Untoggled pages disappear from navigation and search.</p>
        <PermissionGrid value={permissions} onChange={setPermissions} />
      </div>
      <div className="flex justify-end gap-3 border-t bg-muted/30 p-5">
        <button onClick={onClose} className="btn-secondary">Cancel</button>
        <button onClick={() => onSave(permissions)} disabled={busy} className="btn-primary min-w-[140px]">
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null} Save permissions
        </button>
      </div>
    </ModalShell>
  )
}

/**
 * Shared shell for the team modals, now backed by the shadcn Dialog so these
 * get focus trapping, Escape-to-close, scroll lock and the standard overlay
 * instead of a hand-rolled backdrop. The dialog supplies its own close button,
 * so the custom one is gone.
 */
function ModalShell({ onClose, wide = false, title, icon, children }: { onClose: () => void; wide?: boolean; title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className={cn('gap-0 overflow-hidden p-0', wide ? 'sm:max-w-5xl' : 'sm:max-w-md')}>
        <DialogHeader className="flex-row items-center gap-2 space-y-0 border-b p-5">
          {icon}
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}

function ConfirmDialog({ title, body, confirmLabel, tone, busy, onCancel, onConfirm }: { title: string; body: React.ReactNode; confirmLabel: string; tone: 'danger' | 'warning'; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  return (
    <Dialog open onOpenChange={(next) => !next && onCancel()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription asChild>
            <div className="leading-relaxed">{body}</div>
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <Button variant="secondary" onClick={onCancel}>Cancel</Button>
          <Button
            onClick={onConfirm}
            disabled={busy}
            variant={tone === 'danger' ? 'destructive' : 'default'}
            className="min-w-[150px] gap-2"
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}{confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
