'use client'

import { useState, useEffect, useCallback } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import {
  Building2,
  CreditCard,
  User,
  Loader2,
  CheckCircle2,
  Save,
  Users,
  Plus,
  Copy,
  Trash2,
  ShieldCheck,
  X,
} from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import { createClient } from '@/lib/supabase/client'
import { getAccessibleBusiness, canEditBusiness, type BusinessRole } from '@/lib/business/access'
import type { User as SupabaseUser } from '@supabase/supabase-js'
import { cn } from '@/lib/utils'

const businessSchema = z.object({
  name: z.string().min(1, 'Business name is required'),
  phone: z.string().optional(),
  email: z.string().email('Invalid email').optional().or(z.literal('')),
  website: z.string().optional(),
  address: z.string().optional(),
})

type BusinessForm = z.infer<typeof businessSchema>

interface Business {
  id: string
  name: string
  phone: string | null
  email: string | null
  website: string | null
  address: string | null
}

interface Subscription {
  plan_name: string
  status: string
}

export default function SettingsPage() {
  const [user, setUser] = useState<SupabaseUser | null>(null)
  const [business, setBusiness] = useState<Business | null>(null)
  const [subscription, setSubscription] = useState<Subscription | null>(null)
  const [businessRole, setBusinessRole] = useState<BusinessRole | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<BusinessForm>({
    resolver: zodResolver(businessSchema),
  })

  const fetchData = useCallback(async () => {
    const supabase = createClient()
    const { data: { user: authUser } } = await supabase.auth.getUser()
    if (!authUser) return

    setUser(authUser)

    const accessible = await getAccessibleBusiness(supabase, authUser, 'id, name, slug, phone, email, website, address')

    if (accessible) {
      const biz = accessible as Business & { role?: BusinessRole }
      setBusiness(biz)
      setBusinessRole(accessible.role)
      reset({
        name: biz.name,
        phone: biz.phone ?? '',
        email: biz.email ?? '',
        website: biz.website ?? '',
        address: biz.address ?? '',
      })
    }

    const { data: sub } = await supabase
      .from('subscriptions')
      .select('plan_name, status')
      .eq('user_id', authUser.id)
      .single()

    setSubscription(sub)
    setLoading(false)
  }, [reset])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  const onSubmit = async (data: BusinessForm) => {
    if (business && !canEditBusiness(businessRole)) {
      addToast({ title: 'Only owners and admins can edit business settings', type: 'error', variant: 'compact' })
      return
    }
    setSaving(true)

    const supabase = createClient()
    const { data: { user: authUser } } = await supabase.auth.getUser()
    if (!authUser) { setSaving(false); return }

    if (business) {
      const slug = data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
      await supabase
        .from('businesses')
        .update({
          name: data.name,
          slug,
          phone: data.phone || null,
          email: data.email || null,
          website: data.website || null,
          address: data.address || null,
        })
        .eq('id', business.id)
    } else {
      const slug = data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
      const { data: newBiz } = await supabase
        .from('businesses')
        .insert({
          user_id: authUser.id,
          name: data.name,
          slug,
          phone: data.phone || null,
          email: data.email || null,
          website: data.website || null,
          address: data.address || null,
        })
        .select()
        .single()

      if (newBiz) setBusiness(newBiz)
    }

    setSaved(true)
    setSaving(false)
    addToast({ title: 'Settings saved', description: 'Your business information has been updated.', type: 'success', variant: 'full' })
    setTimeout(() => setSaved(false), 2000)
    fetchData()
  }

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in duration-500">
        <div className="space-y-1">
          <div className="h-8 w-48 bg-muted animate-pulse rounded" />
          <div className="h-4 w-64 bg-muted animate-pulse rounded" />
        </div>
        <div className="space-y-6">
          <div className="h-64 bg-muted animate-pulse rounded-xl" />
          <div className="h-48 bg-muted animate-pulse rounded-xl" />
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in duration-500 pb-20">
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
        <p className="text-muted-foreground">Manage your organization and account preferences.</p>
      </div>

      {/* Business Information */}
      <section className="bg-card border rounded-xl shadow-sm overflow-hidden">
        <div className="p-6 border-b bg-muted/30">
          <div className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-primary" />
            <h2 className="font-semibold text-lg">Organization Profile</h2>
          </div>
          <p className="text-sm text-muted-foreground mt-1">General information about your business.</p>
        </div>
        <div className="p-6">
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2 space-y-2">
                <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
                  Business Name
                </label>
                <input {...register('name')} placeholder="Acme Realty" className="input-field" />
                {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium leading-none">Phone</label>
                <input {...register('phone')} placeholder="+1 (555) 000-0000" className="input-field" />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium leading-none">Business Email</label>
                <input {...register('email')} type="email" placeholder="hello@acme.com" className="input-field" />
                {errors.email && <p className="text-xs text-destructive">{errors.email.message}</p>}
              </div>
              <div className="sm:col-span-2 space-y-2">
                <label className="text-sm font-medium leading-none">Website</label>
                <input {...register('website')} placeholder="https://acmerealty.com" className="input-field" />
              </div>
              <div className="sm:col-span-2 space-y-2">
                <label className="text-sm font-medium leading-none">Address</label>
                <textarea {...register('address')} placeholder="123 Real Estate Way, Suite 100" rows={3} className="input-field resize-none h-auto" />
              </div>
            </div>
            <div className="flex items-center justify-end">
              <button type="submit" disabled={saving} className="btn-primary min-w-[140px]">
                {saving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : saved ? <CheckCircle2 className="w-4 h-4 mr-2" /> : <Save className="w-4 h-4 mr-2" />}
                {saved ? 'Saved' : 'Save changes'}
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* Subscription */}
      <section className="bg-card border rounded-xl shadow-sm overflow-hidden">
        <div className="p-6 border-b bg-muted/30">
          <div className="flex items-center gap-2">
            <CreditCard className="w-5 h-5 text-primary" />
            <h2 className="font-semibold text-lg">Billing & Plan</h2>
          </div>
          <p className="text-sm text-muted-foreground mt-1">Manage your current subscription and billing methods.</p>
        </div>
        <div className="p-6 flex items-center justify-between bg-muted/10">
          <div>
            <p className="text-sm font-medium">Current Plan</p>
            <h3 className="text-2xl font-bold text-primary capitalize">{subscription?.plan_name || 'Free'}</h3>
            <p className="text-xs text-muted-foreground mt-1">Status: <span className="text-emerald-500 font-medium uppercase tracking-wider">{subscription?.status || 'Active'}</span></p>
          </div>
          <button className="btn-secondary">
            Manage Subscription
          </button>
        </div>
      </section>

      {/* Team Management */}
      <TeamMembersSection />

      {/* Account Info */}
      <section className="bg-card border rounded-xl shadow-sm overflow-hidden">
        <div className="p-6 border-b bg-muted/30">
          <div className="flex items-center gap-2">
            <User className="w-5 h-5 text-primary" />
            <h2 className="font-semibold text-lg">Personal Account</h2>
          </div>
          <p className="text-sm text-muted-foreground mt-1">Your private account details.</p>
        </div>
        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between text-sm py-2 border-b">
            <span className="text-muted-foreground font-medium">Login Email</span>
            <span className="font-semibold">{user?.email}</span>
          </div>
          <div className="flex items-center justify-between text-sm py-2 border-b">
            <span className="text-muted-foreground font-medium">Unique Identifier</span>
            <span className="font-mono text-xs text-muted-foreground">{user?.id}</span>
          </div>
          <div className="flex items-center justify-between text-sm py-2">
            <span className="text-muted-foreground font-medium">Member since</span>
            <span>{user?.created_at ? new Date(user.created_at).toLocaleDateString(undefined, { dateStyle: 'long' }) : '—'}</span>
          </div>
        </div>
      </section>
    </div>
  )
}

function TeamMembersSection() {
  const [members, setMembers] = useState<TeamMember[]>([])
  const [invitations, setInvitations] = useState<Invitation[]>([])
  const [canManage, setCanManage] = useState(false)
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteRole, setInviteRole] = useState<Exclude<BusinessRole, 'owner'>>('agent')
  const [inviteLabel, setInviteLabel] = useState('')
  const [inviteUrl, setInviteUrl] = useState('')
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [membersRes, invitesRes] = await Promise.all([
        fetch('/api/account/members', { cache: 'no-store' }),
        fetch('/api/account/invitations', { cache: 'no-store' }),
      ])
      const membersJson = await membersRes.json().catch(() => ({}))
      if (membersRes.ok) {
        setMembers(membersJson.members || [])
        setCanManage(!!membersJson.can_manage)
        setCurrentUserId(membersJson.current_user_id || null)
      }
      if (invitesRes.ok) setInvitations(((await invitesRes.json()).invitations || []) as Invitation[])
    } catch {
      addToast({ title: 'Could not load team members', type: 'error', variant: 'compact' })
    }
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  async function createInvite() {
    setCreating(true)
    setInviteUrl('')
    try {
      const res = await fetch('/api/account/invitations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: inviteRole, label: inviteLabel || null, expiresInDays: 7 }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Could not create invitation')
      setInviteUrl(json.url)
      setInvitations((prev) => [json.invitation, ...prev])
      addToast({ title: 'Invite link created', type: 'success', variant: 'compact' })
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Could not create invitation', type: 'error', variant: 'compact' })
    }
    setCreating(false)
  }

  async function copyInvite() {
    if (!inviteUrl) return
    await navigator.clipboard.writeText(inviteUrl)
    addToast({ title: 'Invite link copied', type: 'success', variant: 'compact' })
  }

  async function revoke(id: string) {
    setInvitations((prev) => prev.filter((invite) => invite.id !== id))
    await fetch(`/api/account/invitations/${id}`, { method: 'DELETE' })
  }

  async function updateRole(member: TeamMember, role: Exclude<BusinessRole, 'owner'>) {
    const previous = members
    setMembers((prev) => prev.map((item) => item.user_id === member.user_id ? { ...item, role } : item))
    const res = await fetch(`/api/account/members/${member.user_id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role }) })
    if (!res.ok) {
      setMembers(previous)
      addToast({ title: 'Could not update role', type: 'error', variant: 'compact' })
    }
  }

  async function removeMember(member: TeamMember) {
    if (!window.confirm(`Remove ${member.full_name || member.email || 'this member'}?`)) return
    setMembers((prev) => prev.filter((item) => item.user_id !== member.user_id))
    const res = await fetch(`/api/account/members/${member.user_id}`, { method: 'DELETE' })
    if (!res.ok) {
      addToast({ title: 'Could not remove member', type: 'error', variant: 'compact' })
      load()
    }
  }

  return (
    <section className="bg-card border rounded-xl shadow-sm overflow-hidden">
      <div className="p-6 border-b bg-muted/30 flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-primary" />
            <h2 className="font-semibold text-lg">Team Members</h2>
          </div>
          <p className="text-sm text-muted-foreground mt-1">Manage access for your organization.</p>
        </div>
        {canManage && (
          <button onClick={() => { setInviteOpen(true); setInviteUrl('') }} className="btn-primary">
            <Plus className="w-4 h-4 mr-2" /> Invite Member
          </button>
        )}
      </div>

      <div className="p-6">
        {loading ? (
          <div className="py-12 flex justify-center">
            <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="space-y-4">
            {members.map((member) => (
              <div key={member.user_id} className="flex items-center justify-between gap-4 p-4 rounded-lg border bg-muted/20">
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold">
                    {(member.full_name || member.email || '?').charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{member.full_name || member.email || 'Team member'}</p>
                    <p className="text-xs text-muted-foreground truncate">{member.email || 'No email'}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div className="hidden sm:block">
                     {canManage && member.role !== 'owner' && member.user_id !== currentUserId ? (
                        <select 
                          className="text-xs bg-background border rounded px-2 py-1 outline-none" 
                          value={member.role} 
                          onChange={(e) => updateRole(member, e.target.value as Exclude<BusinessRole, 'owner'>)}
                        >
                          <option value="admin">Admin</option>
                          <option value="agent">Agent</option>
                          <option value="viewer">Viewer</option>
                        </select>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-1 text-xs font-medium text-primary capitalize">
                          {member.role}
                        </span>
                      )}
                  </div>
                  {canManage && member.role !== 'owner' && member.user_id !== currentUserId && (
                    <button onClick={() => removeMember(member)} className="p-2 text-destructive hover:bg-destructive/10 rounded-md transition-colors">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}

            {canManage && invitations.length > 0 && (
              <div className="mt-8 space-y-3">
                <h3 className="text-sm font-semibold">Pending Invitations</h3>
                <div className="grid gap-3">
                  {invitations.map((invite) => (
                    <div key={invite.id} className="flex items-center justify-between p-4 rounded-lg border border-dashed bg-muted/5">
                      <div>
                        <p className="text-sm font-medium">{invite.label || 'Invite Link'}</p>
                        <p className="text-xs text-muted-foreground capitalize">{invite.role} · Expires {new Date(invite.expires_at).toLocaleDateString()}</p>
                      </div>
                      <button onClick={() => revoke(invite.id)} className="p-2 text-muted-foreground hover:text-destructive transition-colors">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {inviteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm">
          <div className="bg-card border rounded-xl shadow-2xl w-full max-w-md animate-in zoom-in-95 duration-200">
            <div className="p-6 border-b flex items-center justify-between">
              <h3 className="font-semibold text-lg">Invite Teammate</h3>
              <button onClick={() => setInviteOpen(false)} className="p-1 hover:bg-muted rounded-full">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Invitation Label</label>
                <input className="input-field" value={inviteLabel} onChange={(e) => setInviteLabel(e.target.value)} placeholder="e.g. Sales Team" />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Role Access</label>
                <select className="input-field" value={inviteRole} onChange={(e) => setInviteRole(e.target.value as Exclude<BusinessRole, 'owner'>)}>
                  <option value="admin">Admin (Full Access)</option>
                  <option value="agent">Agent (Limited Access)</option>
                  <option value="viewer">Viewer (Read Only)</option>
                </select>
              </div>
              {inviteUrl && (
                <div className="p-4 rounded-lg bg-muted space-y-2">
                   <p className="text-xs font-medium text-muted-foreground uppercase">Invite URL</p>
                   <div className="flex gap-2">
                      <input readOnly className="input-field bg-background text-xs" value={inviteUrl} />
                      <button onClick={copyInvite} className="p-2 bg-primary text-primary-foreground rounded-md">
                        <Copy className="w-4 h-4" />
                      </button>
                   </div>
                </div>
              )}
            </div>
            <div className="p-6 border-t flex justify-end gap-3 bg-muted/30">
              <button onClick={() => setInviteOpen(false)} className="btn-secondary">Cancel</button>
              <button onClick={createInvite} disabled={creating} className="btn-primary">
                {creating ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Plus className="w-4 h-4 mr-2" />}
                Create Invite
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

interface TeamMember {
  user_id: string
  full_name: string
  email: string | null
  role: BusinessRole
  joined_at: string
}

interface Invitation {
  id: string
  role: Exclude<BusinessRole, 'owner'>
  label: string | null
  created_at: string
  expires_at: string
}
