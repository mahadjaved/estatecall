'use client'

/**
 * Settings → Your profile — full name, email, avatar.
 *
 * EstateCall has no `profiles` table (unlike wacrm): identity lives on
 * `auth.users` — `user_metadata.full_name` / `user_metadata.avatar_url` —
 * which is also exactly what `/api/account/members` already reads to
 * build the team roster (`src/app/api/account/members/route.ts`), so
 * writing through the same fields keeps both surfaces in sync with zero
 * extra schema.
 *
 * Avatar upload is a real gap closed here: new `avatars` Storage bucket
 * (migration `add_avatars_bucket.sql`, public-read/authenticated-write),
 * uploaded client-side via the anon/browser Supabase client (same pattern
 * `listing-photos`/`chat-media` already use elsewhere in this app).
 */

import { useEffect, useRef, useState } from 'react'
import { Loader2, Trash2, Upload, User } from 'lucide-react'

import { addToast } from '@/lib/toast-store'
import { createClient } from '@/lib/supabase/client'
import { CATEGORY } from '@/lib/settings-registry'
import type { SettingRegistration } from '@/lib/settings-registry'

export const setting: SettingRegistration = {
  category: CATEGORY.profile,
  key: 'profile-form',
  order: 1,
}

const MAX_AVATAR_BYTES = 2 * 1024 * 1024
const ALLOWED_MIME = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function ProfileSetting() {
  const supabase = createClient()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const [originalName, setOriginalName] = useState('')
  const [originalEmail, setOriginalEmail] = useState('')
  const [pendingAvatar, setPendingAvatar] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [removeAvatar, setRemoveAvatar] = useState(false)
  const [emailChangePending, setEmailChangePending] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!supabase) {
        setLoading(false)
        return
      }
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (cancelled || !user) {
        setLoading(false)
        return
      }
      const meta = (user.user_metadata || {}) as Record<string, unknown>
      const name = (typeof meta.full_name === 'string' && meta.full_name) || ''
      const avatar = (typeof meta.avatar_url === 'string' && meta.avatar_url) || null
      setUserId(user.id)
      setFullName(name)
      setOriginalName(name)
      setEmail(user.email || '')
      setOriginalEmail(user.email || '')
      setAvatarUrl(avatar)
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [supabase])

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    }
  }, [previewUrl])

  const currentAvatar = previewUrl ?? (!removeAvatar ? avatarUrl : null)
  const initial = (fullName || email || 'U').charAt(0).toUpperCase()

  const onPickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!ALLOWED_MIME.has(file.type)) {
      addToast({ title: 'Unsupported image type', description: 'Use PNG, JPEG, WEBP, or GIF.', type: 'error', variant: 'compact' })
      return
    }
    if (file.size > MAX_AVATAR_BYTES) {
      addToast({ title: 'Image too large', description: 'Max size is 2MB.', type: 'error', variant: 'compact' })
      return
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setPendingAvatar(file)
    setPreviewUrl(URL.createObjectURL(file))
    setRemoveAvatar(false)
  }

  const onRemoveAvatar = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setPendingAvatar(null)
    setPreviewUrl(null)
    setRemoveAvatar(true)
  }

  const dirty =
    fullName.trim() !== originalName ||
    email.trim().toLowerCase() !== originalEmail.toLowerCase() ||
    pendingAvatar !== null ||
    removeAvatar

  const onSave = async () => {
    if (!supabase || !userId) return
    const trimmedName = fullName.trim()
    if (!trimmedName) {
      addToast({ title: 'Name is required', type: 'error', variant: 'compact' })
      return
    }
    const trimmedEmail = email.trim()
    if (!EMAIL_RE.test(trimmedEmail)) {
      addToast({ title: 'Enter a valid email address', type: 'error', variant: 'compact' })
      return
    }

    setSaving(true)
    try {
      let nextAvatarUrl: string | null = avatarUrl
      if (pendingAvatar) {
        const ext = pendingAvatar.name.split('.').pop()?.toLowerCase() || 'png'
        const path = `${userId}/avatar-${Date.now()}.${ext}`
        const { error: uploadError } = await supabase.storage
          .from('avatars')
          .upload(path, pendingAvatar, { cacheControl: '3600', upsert: true, contentType: pendingAvatar.type })
        if (uploadError) throw new Error(`Could not upload avatar: ${uploadError.message}`)
        const {
          data: { publicUrl },
        } = supabase.storage.from('avatars').getPublicUrl(path)
        nextAvatarUrl = publicUrl
      } else if (removeAvatar) {
        nextAvatarUrl = null
      }

      const { error: updateError } = await supabase.auth.updateUser({
        data: { full_name: trimmedName, avatar_url: nextAvatarUrl },
      })
      if (updateError) throw new Error(`Could not save profile: ${updateError.message}`)

      let emailSent = false
      if (trimmedEmail.toLowerCase() !== originalEmail.toLowerCase()) {
        const { error: emailError } = await supabase.auth.updateUser({ email: trimmedEmail })
        if (emailError) {
          addToast({ title: 'Profile saved', type: 'success', variant: 'compact' })
          addToast({ title: `Email change failed: ${emailError.message}`, type: 'error', variant: 'compact' })
          setSaving(false)
          return
        }
        emailSent = true
      }

      setAvatarUrl(nextAvatarUrl)
      setOriginalName(trimmedName)
      if (!emailSent) setOriginalEmail(trimmedEmail)
      setPendingAvatar(null)
      setPreviewUrl(null)
      setRemoveAvatar(false)
      setEmailChangePending(emailSent)
      addToast({
        title: emailSent ? 'Profile saved — check your inbox to confirm the new email' : 'Profile saved',
        type: 'success',
        variant: 'compact',
      })
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Could not save profile', type: 'error', variant: 'compact' })
    } finally {
      setSaving(false)
    }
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
        <User className="size-4 text-primary" />
        <h3 className="text-base font-semibold text-foreground">Profile</h3>
      </div>

      <div className="mb-5 flex items-center gap-4">
        <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-xl font-semibold text-primary">
          {currentAvatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={currentAvatar} alt={fullName || 'Avatar'} className="size-full object-cover" />
          ) : (
            initial
          )}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={onPickFile} />
          <button type="button" className="btn-secondary" onClick={() => fileInputRef.current?.click()} disabled={saving}>
            <Upload className="mr-1.5 size-4" /> Upload photo
          </button>
          {currentAvatar && (
            <button type="button" className="btn-secondary" onClick={onRemoveAvatar} disabled={saving}>
              <Trash2 className="mr-1.5 size-4" /> Remove
            </button>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-foreground">Full name</label>
          <input className="input-field" value={fullName} onChange={(e) => setFullName(e.target.value)} disabled={saving} />
        </div>
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-foreground">Email</label>
          <input className="input-field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={saving} />
        </div>
      </div>

      {emailChangePending && (
        <p className="mt-3 text-xs text-muted-foreground">
          Confirm the email change from the link we sent to both your old and new address.
        </p>
      )}

      <div className="mt-4 flex justify-end">
        <button type="button" className="btn-primary" onClick={onSave} disabled={saving || !dirty}>
          {saving ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
          Save
        </button>
      </div>
    </div>
  )
}
