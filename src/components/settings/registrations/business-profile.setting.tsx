'use client'

/**
 * Settings → Business profile.
 *
 * Not a wacrm category — wacrm's tenant (`accounts`) has only a `name`,
 * no phone/email/website/address. EstateCall's tenant (`businesses`) is a
 * real-estate business with its own public-facing profile fields, so this
 * doesn't map onto any of wacrm's Account/Workspace categories (Step 2
 * audit: "flagged, not forced"). Per the task's registry rules, a setting
 * is free to declare a brand-new category inline — this is the one
 * example of that in the app: `category` below isn't one of the
 * `CATEGORY.*` constants (which mirror wacrm 1:1), it's a fresh object
 * literal, and the rail renders it in its own group with zero edits
 * anywhere else.
 *
 * This is the same data the old, now-removed `admin/settings/page.tsx`
 * managed directly against `businesses` — logic carried over unchanged,
 * just moved into the registry.
 */

import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Building2, Loader2 } from 'lucide-react'

import { addToast } from '@/lib/toast-store'
import { createClient } from '@/lib/supabase/client'
import { getAccessibleBusiness, canEditBusiness, type BusinessRole } from '@/lib/business/access'
import type { SettingCategory, SettingRegistration } from '@/lib/settings-registry'

const BUSINESS_CATEGORY: SettingCategory = {
  id: 'business-profile',
  label: 'Business profile',
  icon: Building2,
  group: 'workspace',
  order: 0,
}

export const setting: SettingRegistration = {
  category: BUSINESS_CATEGORY,
  key: 'business-profile-form',
  order: 1,
}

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

export default function BusinessProfileSetting() {
  const [business, setBusiness] = useState<Business | null>(null)
  const [businessRole, setBusinessRole] = useState<BusinessRole | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<BusinessForm>({ resolver: zodResolver(businessSchema) })

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const supabase = createClient()
      if (!supabase) {
        setLoading(false)
        return
      }
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user || cancelled) {
        setLoading(false)
        return
      }
      const accessible = await getAccessibleBusiness(supabase, user, 'id, name, slug, phone, email, website, address')
      if (accessible && !cancelled) {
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
    })()
    return () => {
      cancelled = true
    }
  }, [reset])

  const onSubmit = async (data: BusinessForm) => {
    if (business && !canEditBusiness(businessRole)) {
      addToast({ title: 'Only owners and admins can edit business settings', type: 'error', variant: 'compact' })
      return
    }
    const supabase = createClient()
    if (!supabase || !business) return

    setSaving(true)
    const slug = data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    const { error } = await supabase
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

    setSaving(false)
    if (error) {
      addToast({ title: error.message, type: 'error', variant: 'compact' })
      return
    }
    addToast({ title: 'Business profile saved', type: 'success', variant: 'compact' })
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" /> Loading…
      </div>
    )
  }

  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="mb-4 flex items-center gap-2">
        <Building2 className="size-4 text-primary" />
        <h3 className="text-base font-semibold text-foreground">Organization profile</h3>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <label className="text-sm font-medium text-foreground">Business name</label>
            <input {...register('name')} placeholder="Acme Realty" className="input-field" />
            {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-foreground">Phone</label>
            <input {...register('phone')} placeholder="+1 (555) 000-0000" className="input-field" />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-foreground">Business email</label>
            <input {...register('email')} type="email" placeholder="hello@acme.com" className="input-field" />
            {errors.email && <p className="text-xs text-destructive">{errors.email.message}</p>}
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <label className="text-sm font-medium text-foreground">Website</label>
            <input {...register('website')} placeholder="https://acmerealty.com" className="input-field" />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <label className="text-sm font-medium text-foreground">Address</label>
            <textarea {...register('address')} placeholder="123 Real Estate Way, Suite 100" rows={3} className="input-field h-auto resize-none" />
          </div>
        </div>
        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="btn-primary min-w-[140px]">
            {saving ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            Save changes
          </button>
        </div>
      </form>
    </div>
  )
}
