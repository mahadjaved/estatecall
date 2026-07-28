'use client'

/**
 * Settings → WhatsApp — connection credentials + auto-reply toggle.
 *
 * Registers itself under `CATEGORY.whatsapp` purely by exporting `setting`
 * below; nothing else had to be touched for this to show up in the
 * Settings page. The underlying `whatsapp_config` row and
 * `/api/whatsapp/config` GET/PATCH route already existed and are fully
 * wired (including live Meta verification on credential change) — this
 * file is the missing "reachable from Settings" surface for it. The
 * original entry point (WhatsApp inbox → Settings button) is untouched
 * and keeps working; both call the same API.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, MessageCircle, ShieldCheck, ShieldAlert, ShieldQuestion } from 'lucide-react'

import { addToast } from '@/lib/toast-store'
import { useBusinessRole } from '@/hooks/use-business-role'
import { hasMinRole } from '@/lib/business/access'
import { CATEGORY } from '@/lib/settings-registry'
import type { SettingRegistration } from '@/lib/settings-registry'

export const setting: SettingRegistration = {
  category: CATEGORY.whatsapp,
  key: 'whatsapp-connection',
  order: 1,
}

interface PublicConfig {
  id: string | null
  business_id: string
  phone_number_id: string | null
  waba_id: string | null
  display_phone_number: string | null
  verified_name: string | null
  is_active: boolean
  auto_reply: boolean
  connection_status: 'disconnected' | 'connected' | 'error'
  last_error: string | null
  last_verified_at: string | null
  has_access_token: boolean
  webhook_url: string
  source: 'database' | 'environment' | 'none'
}

const STATUS_META: Record<PublicConfig['connection_status'], { icon: typeof ShieldCheck; label: string; className: string }> = {
  connected: { icon: ShieldCheck, label: 'Connected', className: 'text-emerald-600 dark:text-emerald-400' },
  error: { icon: ShieldAlert, label: 'Connection error', className: 'text-destructive' },
  disconnected: { icon: ShieldQuestion, label: 'Not connected', className: 'text-muted-foreground' },
}

export default function WhatsAppSetting() {
  const { role } = useBusinessRole()
  const canEdit = hasMinRole(role, 'admin')

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [config, setConfig] = useState<PublicConfig | null>(null)

  const [phoneNumberId, setPhoneNumberId] = useState('')
  const [wabaId, setWabaId] = useState('')
  const [accessToken, setAccessToken] = useState('')
  const [autoReply, setAutoReply] = useState(true)

  const loadedRef = useRef(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/whatsapp/config', { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.config) {
        const cfg = data.config as PublicConfig
        setConfig(cfg)
        setPhoneNumberId(cfg.phone_number_id || '')
        setWabaId(cfg.waba_id || '')
        setAutoReply(cfg.auto_reply)
        setAccessToken('')
      }
    } catch {
      addToast({ title: 'Could not load WhatsApp settings', type: 'error', variant: 'compact' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (loadedRef.current) return
    loadedRef.current = true
    void load()
  }, [load])

  const save = async () => {
    setSaving(true)
    try {
      const body: Record<string, unknown> = {
        phone_number_id: phoneNumberId.trim(),
        waba_id: wabaId.trim(),
        auto_reply: autoReply,
      }
      if (accessToken.trim()) body.access_token = accessToken.trim()

      const res = await fetch('/api/whatsapp/config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        addToast({ title: data.error || 'Could not save WhatsApp settings', type: 'error', variant: 'compact' })
        return
      }
      setConfig(data.config)
      setAccessToken('')
      addToast({ title: 'WhatsApp settings saved', type: 'success', variant: 'compact' })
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

  const statusMeta = STATUS_META[config?.connection_status || 'disconnected']
  const StatusIcon = statusMeta.icon
  const disabled = !canEdit || saving

  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="mb-4 flex items-center gap-2">
        <MessageCircle className="size-4 text-primary" />
        <h3 className="text-base font-semibold text-foreground">WhatsApp connection</h3>
        <span className={`ml-auto inline-flex items-center gap-1.5 text-xs font-medium ${statusMeta.className}`}>
          <StatusIcon className="size-3.5" /> {statusMeta.label}
        </span>
      </div>

      {!canEdit && (
        <p className="mb-4 rounded-md border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          Only owners and admins can edit the WhatsApp connection.
        </p>
      )}

      {config?.display_phone_number && (
        <p className="mb-4 text-sm text-muted-foreground">
          {config.verified_name || 'WhatsApp Business number'} — {config.display_phone_number}
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-foreground">Phone number ID</label>
          <input
            className="input-field"
            value={phoneNumberId}
            onChange={(e) => setPhoneNumberId(e.target.value)}
            disabled={disabled}
            placeholder="e.g. 109876543210"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-foreground">WhatsApp Business Account ID</label>
          <input
            className="input-field"
            value={wabaId}
            onChange={(e) => setWabaId(e.target.value)}
            disabled={disabled}
            placeholder="e.g. 123456789012345"
          />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <label className="text-sm font-medium text-foreground">Access token</label>
          <input
            className="input-field"
            type="password"
            value={accessToken}
            onChange={(e) => setAccessToken(e.target.value)}
            disabled={disabled}
            placeholder={config?.has_access_token ? '•••••••••••••••• (stored — leave blank to keep)' : 'Paste a permanent access token'}
            autoComplete="off"
          />
        </div>
      </div>

      <label className="mt-4 flex items-center gap-2.5 text-sm text-foreground">
        <input
          type="checkbox"
          checked={autoReply}
          onChange={(e) => setAutoReply(e.target.checked)}
          disabled={disabled}
          className="size-4 rounded border-input"
        />
        Auto-reply with the AI assistant
      </label>

      <div className="mt-4 flex items-center justify-between gap-4">
        <p className="max-w-md text-xs text-muted-foreground">
          Webhook URL: <code className="rounded bg-muted px-1.5 py-0.5">{config?.webhook_url}</code>
        </p>
        {canEdit && (
          <button type="button" className="btn-primary shrink-0" onClick={save} disabled={saving}>
            {saving ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            Save
          </button>
        )}
      </div>
    </div>
  )
}
