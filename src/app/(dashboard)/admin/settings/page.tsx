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
} from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import { createClient } from '@/lib/supabase/client'
import { getAccessibleBusiness, canEditBusiness, type BusinessRole } from '@/lib/business/access'
import type { User as SupabaseUser } from '@supabase/supabase-js'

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
      <div className="space-y-6 animate-fade-in">
        <div>
          <h1 className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>Settings</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-3)' }}>Manage your business settings</p>
        </div>
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="card-surface p-5">
              <div className="w-32 h-5 rounded shimmer-bg mb-4" />
              <div className="space-y-3">
                <div className="w-full h-9 rounded shimmer-bg" />
                <div className="w-full h-9 rounded shimmer-bg" />
              </div>
            </div>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>Settings</h1>
        <p className="text-sm mt-0.5" style={{ color: 'var(--text-3)' }}>Manage your business settings</p>
      </div>

      <div className="card-surface p-5">
        <div className="flex items-center gap-2 mb-5">
          <Building2 className="w-4 h-4" style={{ color: 'var(--teal-600)' }} />
          <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>Business Information</h2>
        </div>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
              Business Name
            </label>
            <input {...register('name')} placeholder="Your business name" className="input-field" />
            {errors.name && <p className="text-[12px] text-red-500 mt-1">{errors.name.message}</p>}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                Phone
              </label>
              <input {...register('phone')} placeholder="(555) 123-4567" className="input-field" />
            </div>
            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
                Email
              </label>
              <input {...register('email')} type="email" placeholder="contact@business.com" className="input-field" />
              {errors.email && <p className="text-[12px] text-red-500 mt-1">{errors.email.message}</p>}
            </div>
          </div>
          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
              Website
            </label>
            <input {...register('website')} placeholder="https://yourbusiness.com" className="input-field" />
          </div>
          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>
              Address
            </label>
            <textarea {...register('address')} placeholder="123 Main St, City, State 12345" rows={2} className="input-field resize-none" />
          </div>
          <div className="flex items-center gap-3 pt-2">
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : saved ? <CheckCircle2 className="w-4 h-4" /> : <Save className="w-4 h-4" />}
              {saved ? 'Saved!' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>

      <div className="card-surface p-5">
        <div className="flex items-center gap-2 mb-5">
          <CreditCard className="w-4 h-4" style={{ color: 'var(--teal-600)' }} />
          <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>Subscription Plan</h2>
        </div>
        <div className="flex items-center justify-between p-4 rounded-xl" style={{ background: 'var(--bg-raised)' }}>
          <div>
            <div className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>
              {subscription?.plan_name || 'Free'} Plan
            </div>
            <div className="text-[12px] mt-0.5" style={{ color: 'var(--text-3)' }}>
              Status: {subscription?.status || 'active'}
            </div>
          </div>
          <button className="btn-secondary">
            Upgrade Plan
          </button>
        </div>
      </div>

      <TeamMembersSection />

      <div className="card-surface p-5">
        <div className="flex items-center gap-2 mb-5">
          <User className="w-4 h-4" style={{ color: 'var(--teal-600)' }} />
          <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>Account</h2>
        </div>
        <div className="space-y-3">
          <div className="flex items-center justify-between py-2 border-b" style={{ borderColor: 'var(--border)' }}>
            <span className="text-[13px]" style={{ color: 'var(--text-2)' }}>Email</span>
            <span className="text-[13px] font-medium" style={{ color: 'var(--text-1)' }}>{user?.email}</span>
          </div>
          <div className="flex items-center justify-between py-2 border-b" style={{ borderColor: 'var(--border)' }}>
            <span className="text-[13px]" style={{ color: 'var(--text-2)' }}>User ID</span>
            <span className="text-[12px] font-mono" style={{ color: 'var(--text-4)' }}>{user?.id?.slice(0, 8)}...</span>
          </div>
          <div className="flex items-center justify-between py-2">
            <span className="text-[13px]" style={{ color: 'var(--text-2)' }}>Member Since</span>
            <span className="text-[13px]" style={{ color: 'var(--text-1)' }}>
              {user?.created_at ? new Date(user.created_at).toLocaleDateString() : '—'}
            </span>
          </div>
        </div>
      </div>
    </div>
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

function roleBadgeStyle(role: BusinessRole) {
  if (role === 'owner') return { background: '#fffbeb', color: '#b45309', borderColor: '#fde68a' }
  if (role === 'admin') return { background: 'var(--teal-50)', color: 'var(--teal-700)', borderColor: 'var(--teal-200)' }
  if (role === 'agent') return { background: '#ecfdf5', color: '#047857', borderColor: '#a7f3d0' }
  return { background: 'var(--bg-raised)', color: 'var(--text-3)', borderColor: 'var(--border)' }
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
    <div className="card-surface p-5">
      <div className="flex items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4" style={{ color: 'var(--teal-600)' }} />
          <div>
            <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>Team members</h2>
            <p className="text-[12px]" style={{ color: 'var(--text-3)' }}>Invite teammates with the wacrm-style shared account workflow.</p>
          </div>
        </div>
        {canManage && <button onClick={() => { setInviteOpen(true); setInviteUrl('') }} className="btn-primary"><Plus className="w-4 h-4" /> Invite member</button>}
      </div>

      {loading ? <div className="py-8 flex justify-center"><Loader2 className="w-5 h-5 animate-spin" /></div> : (
        <div className="space-y-3">
          {members.map((member) => (
            <div key={member.user_id} className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl" style={{ background: 'var(--bg-raised)', border: '1px solid var(--border)' }}>
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-full flex items-center justify-center text-[12px] font-bold" style={{ background: 'linear-gradient(135deg, #4f46e5, #6366f1)', color: '#fff' }}>{(member.full_name || member.email || '?').charAt(0).toUpperCase()}</div>
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold truncate" style={{ color: 'var(--text-1)' }}>{member.full_name || member.email || 'Team member'}</div>
                  <div className="text-[11.5px] truncate" style={{ color: 'var(--text-3)' }}>{member.email || member.user_id.slice(0, 8)} · joined {new Date(member.joined_at).toLocaleDateString()}</div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {canManage && member.role !== 'owner' && member.user_id !== currentUserId ? (
                  <select className="input-field !w-auto !py-1.5" value={member.role} onChange={(e) => updateRole(member, e.target.value as Exclude<BusinessRole, 'owner'>)}>
                    <option value="admin">Admin</option><option value="agent">Agent</option><option value="viewer">Viewer</option>
                  </select>
                ) : <span className="badge capitalize" style={roleBadgeStyle(member.role)}><ShieldCheck className="w-3 h-3" /> {member.role}</span>}
                {canManage && member.role !== 'owner' && member.user_id !== currentUserId && <button onClick={() => removeMember(member)} className="btn-secondary !p-2"><Trash2 className="w-4 h-4" style={{ color: '#dc2626' }} /></button>}
              </div>
            </div>
          ))}

          {canManage && invitations.length > 0 && (
            <div className="pt-3">
              <div className="text-[12px] font-semibold mb-2" style={{ color: 'var(--text-1)' }}>Pending invitations</div>
              <div className="space-y-2">{invitations.map((invite) => <div key={invite.id} className="flex items-center justify-between gap-3 p-3 rounded-xl" style={{ border: '1px solid var(--border)' }}><div><div className="text-[13px] font-medium" style={{ color: 'var(--text-1)' }}>{invite.label || 'Invite link'}</div><div className="text-[11.5px]" style={{ color: 'var(--text-3)' }}>{invite.role} · expires {new Date(invite.expires_at).toLocaleDateString()}</div></div><button onClick={() => revoke(invite.id)} className="btn-secondary !p-2"><Trash2 className="w-4 h-4" /></button></div>)}</div>
            </div>
          )}
        </div>
      )}

      {inviteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(15,23,42,0.45)' }}>
          <div className="card-raised w-full max-w-lg animate-slide-up p-5">
            <h3 className="text-[16px] font-semibold" style={{ color: 'var(--text-1)' }}>Invite a teammate</h3>
            <p className="text-[12.5px] mt-1 mb-4" style={{ color: 'var(--text-3)' }}>Create a secure invite link. Share it with your teammate; after signing in they can accept access to this dashboard.</p>
            <div className="space-y-3">
              <div><label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>Label</label><input className="input-field" value={inviteLabel} onChange={(e) => setInviteLabel(e.target.value)} placeholder="e.g. Sales agent invite" /></div>
              <div><label className="block text-[12px] font-medium mb-1.5" style={{ color: 'var(--text-2)' }}>Role</label><select className="input-field" value={inviteRole} onChange={(e) => setInviteRole(e.target.value as Exclude<BusinessRole, 'owner'>)}><option value="admin">Admin</option><option value="agent">Agent</option><option value="viewer">Viewer</option></select></div>
              {inviteUrl && <div className="rounded-xl p-3" style={{ background: 'var(--bg-raised)', border: '1px solid var(--border)' }}><div className="text-[11px] mb-1" style={{ color: 'var(--text-4)' }}>Invite URL</div><div className="flex gap-2"><input readOnly className="input-field" value={inviteUrl} /><button onClick={copyInvite} className="btn-secondary"><Copy className="w-4 h-4" /></button></div></div>}
            </div>
            <div className="flex justify-end gap-2 mt-5"><button onClick={() => setInviteOpen(false)} className="btn-secondary">Close</button><button onClick={createInvite} disabled={creating} className="btn-primary">{creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} Create link</button></div>
          </div>
        </div>
      )}
    </div>
  )
}
