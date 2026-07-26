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
} from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import { createClient } from '@/lib/supabase/client'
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

    const { data: biz } = await supabase
      .from('businesses')
      .select('*')
      .eq('user_id', authUser.id)
      .single()

    if (biz) {
      setBusiness(biz)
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
