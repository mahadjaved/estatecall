'use client'

import { useState, useEffect, useCallback } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import {
  Building2,
  User,
  Loader2,
  CheckCircle2,
  Save,
  Users,
  Plus,
  Copy,
  Trash2,
  ShieldCheck,
  KeyRound,
  X,
} from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import { createClient } from '@/lib/supabase/client'
import { getAccessibleBusiness, canEditBusiness, type BusinessRole } from '@/lib/business/access'
import type { User as SupabaseUser } from '@supabase/supabase-js'
import TeamMembersSection from '@/components/settings/team-members'
import { useDeepLinkAction } from '@/hooks/use-deep-link-action'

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

export default function SettingsPage() {
  const [user, setUser] = useState<SupabaseUser | null>(null)
  const [business, setBusiness] = useState<Business | null>(null)
  const [businessRole, setBusinessRole] = useState<BusinessRole | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [inviteRequested, setInviteRequested] = useState(0)

  // Deep links from global search: open the invite dialog, or scroll to a
  // specific section of this page.
  useDeepLinkAction({
    invite: () => {
      setInviteRequested((n) => n + 1)
      document.getElementById('members')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    },
    members: () => document.getElementById('members')?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    password: () => document.getElementById('password')?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
  })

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

      {/* Team Management */}
      <TeamMembersSection openInvite={inviteRequested > 0} key={`team-${inviteRequested}`} />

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

      {/* Password */}
      <PasswordSection email={user?.email ?? null} />
    </div>
  )
}

const MIN_PASSWORD = 8

/**
 * Change the signed-in admin's password.
 *
 * Supabase has no "verify password without minting a session" endpoint, so we
 * re-authenticate with the current password first. That both proves ownership
 * of the account and refreshes the session, which `updateUser` needs anyway.
 */
function PasswordSection({ email }: { email: string | null }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [show, setShow] = useState(false)

  const canSubmit = Boolean(current && next && confirm) && !saving

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault()
    setError(null)

    if (!email) {
      setError('This account has no email address, so the password cannot be changed here.')
      return
    }
    if (next.length < MIN_PASSWORD) {
      setError(`New password must be at least ${MIN_PASSWORD} characters.`)
      return
    }
    if (next !== confirm) {
      setError('New password and confirmation do not match.')
      return
    }
    if (next === current) {
      setError('New password must be different from the current one.')
      return
    }

    setSaving(true)
    try {
      const supabase = createClient()

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password: current,
      })
      if (signInError) {
        setError('Current password is incorrect.')
        return
      }

      const { error: updateError } = await supabase.auth.updateUser({ password: next })
      if (updateError) {
        setError(updateError.message)
        return
      }

      setCurrent('')
      setNext('')
      setConfirm('')
      addToast({ title: 'Password updated', description: 'Use your new password next time you sign in.', type: 'success', variant: 'full' })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update password.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section id="password" className="bg-card border rounded-xl shadow-sm overflow-hidden scroll-mt-24">
      <div className="p-6 border-b bg-muted/30">
        <div className="flex items-center gap-2">
          <KeyRound className="w-5 h-5 text-primary" />
          <h2 className="font-semibold text-lg">Password</h2>
        </div>
        <p className="text-sm text-muted-foreground mt-1">
          Change the password used to sign in to this admin account.
        </p>
      </div>

      <form onSubmit={onSubmit} className="p-6 space-y-4">
        <div className="space-y-2">
          <label className="text-sm font-medium leading-none" htmlFor="current-password">Current password</label>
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
          <div className="space-y-2">
            <label className="text-sm font-medium leading-none" htmlFor="new-password">New password</label>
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
          <div className="space-y-2">
            <label className="text-sm font-medium leading-none" htmlFor="confirm-password">Confirm new password</label>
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

        <label className="flex items-center gap-2 text-xs text-muted-foreground select-none">
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className="rounded border-input" />
          Show passwords
        </label>

        {error && (
          <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {error}
          </p>
        )}

        <div className="flex items-center justify-between gap-4 pt-2">
          <p className="text-xs text-muted-foreground">Minimum {MIN_PASSWORD} characters.</p>
          <button type="submit" disabled={!canSubmit} className="btn-primary min-w-[160px]">
            {saving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <ShieldCheck className="w-4 h-4 mr-2" />}
            Update password
          </button>
        </div>
      </form>
    </section>
  )
}
