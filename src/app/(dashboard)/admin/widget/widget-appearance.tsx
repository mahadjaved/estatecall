'use client'

/**
 * Settings → Widget → Appearance.
 *
 * These deliberately do not reuse the dashboard's own theme or accent. The
 * widget is embedded on the realtor's site, so it needs its own light/dark and
 * its own colour — an admin working in dark mode should still be able to ship
 * a light widget.
 *
 * Saving is explicit rather than per-field: appearance changes are usually made
 * as a set, and a live-saving colour picker would write on every drag frame.
 */

import { useCallback, useEffect, useState } from 'react'
import { Loader2, Palette, Pipette, Save } from 'lucide-react'

import { addToast } from '@/lib/toast-store'
import { useModuleAccess } from '@/hooks/use-business-access'
import {
  DEFAULT_WIDGET_SETTINGS,
  WIDGET_CORNERS,
  WIDGET_PLACEMENTS,
  WIDGET_THEMES,
  foregroundFor,
  normalizeHex,
  type WidgetSettings,
} from '@/lib/widget/settings'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
import { SelectMenu } from '@/components/ui/select-menu'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

export function WidgetAppearance({ businessName }: { businessName: string }) {
  const { canEdit } = useModuleAccess('widget')
  const [settings, setSettings] = useState<WidgetSettings>(DEFAULT_WIDGET_SETTINGS)
  const [saved, setSaved] = useState<WidgetSettings>(DEFAULT_WIDGET_SETTINGS)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [draftHex, setDraftHex] = useState(DEFAULT_WIDGET_SETTINGS.accent_color)

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/widget/settings', { cache: 'no-store' })
      if (!response.ok) return
      const json = await response.json()
      setSettings(json.settings)
      setSaved(json.settings)
      setDraftHex(json.settings.accent_color)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const update = <K extends keyof WidgetSettings>(key: K, value: WidgetSettings[K]) =>
    setSettings((current) => ({ ...current, [key]: value }))

  const commitHex = (value: string) => {
    const clean = normalizeHex(value)
    if (!clean) {
      setDraftHex(settings.accent_color)
      return
    }
    setDraftHex(clean)
    update('accent_color', clean)
  }

  // Compared field-by-field so the Save button only lights up on a real edit.
  const dirty = (Object.keys(settings) as (keyof WidgetSettings)[]).some(
    (key) => settings[key] !== saved[key]
  )

  const save = async () => {
    setSaving(true)
    try {
      const response = await fetch('/api/widget/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      })
      const json = await response.json().catch(() => ({}))
      if (!response.ok) {
        addToast({
          title: json.error || 'Could not save the widget settings',
          type: 'error',
          variant: 'compact',
        })
        return
      }
      setSaved(json.settings)
      setSettings(json.settings)
      addToast({ title: 'Widget settings saved', type: 'success', variant: 'compact' })
    } catch {
      addToast({ title: 'Network error. Please try again.', type: 'error', variant: 'compact' })
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-72" />
        </CardHeader>
        <CardContent className="space-y-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Palette className="size-4 text-muted-foreground" /> Widget appearance
        </CardTitle>
        <CardDescription>
          How the chat widget looks on your site. Independent of your dashboard theme.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="widget-name">Widget name</Label>
            <Input
              id="widget-name"
              value={settings.display_name ?? ''}
              onChange={(e) => update('display_name', e.target.value || null)}
              placeholder={businessName}
              disabled={!canEdit}
              maxLength={60}
            />
            <p className="text-sm text-muted-foreground">
              Shown in the header. Defaults to your business name.
            </p>
          </div>

          <div className="space-y-2">
            <Label>Theme</Label>
            <SelectMenu
              aria-label="Widget theme"
              value={settings.theme}
              options={WIDGET_THEMES}
              onChange={(v) => update('theme', v as WidgetSettings['theme'])}
              disabled={!canEdit}
            />
            <p className="text-sm text-muted-foreground">
              Set for visitors, not for you.
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="widget-welcome">Opening message</Label>
          <Textarea
            id="widget-welcome"
            value={settings.welcome_message}
            onChange={(e) => update('welcome_message', e.target.value)}
            placeholder={DEFAULT_WIDGET_SETTINGS.welcome_message}
            disabled={!canEdit}
            maxLength={300}
            className="min-h-[72px]"
          />
          <p className="text-sm text-muted-foreground">
            The first thing a visitor sees, before they type anything.
          </p>
        </div>

        <div className="space-y-3 border-t pt-5">
          <Label>Accent colour</Label>
          <div className="flex items-center gap-2">
            <label
              className="relative flex size-9 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-md ring-1 ring-black/10"
              style={{ background: draftHex }}
              title="Pick an accent colour"
            >
              <Pipette
                className="size-3.5"
                style={{ color: foregroundFor(draftHex) }}
              />
              <input
                type="color"
                value={draftHex}
                onChange={(e) => commitHex(e.target.value)}
                disabled={!canEdit}
                className="absolute inset-0 cursor-pointer opacity-0"
                aria-label="Widget accent colour"
              />
            </label>
            <Input
              value={draftHex.toUpperCase()}
              onChange={(e) => setDraftHex(e.target.value)}
              onBlur={() => commitHex(draftHex)}
              onKeyDown={(e) => e.key === 'Enter' && commitHex(draftHex)}
              disabled={!canEdit}
              spellCheck={false}
              className="h-9 max-w-[140px] font-mono text-xs uppercase"
              aria-label="Accent hex value"
            />
          </div>

          <div className="flex items-start justify-between gap-4 rounded-md border p-3">
            <div className="space-y-0.5">
              <Label htmlFor="widget-tinted">Colour the header bar</Label>
              <p className="text-sm text-muted-foreground">
                Fills the title bar with the accent instead of the panel surface.
              </p>
            </div>
            <Switch
              id="widget-tinted"
              checked={settings.tinted_header}
              onCheckedChange={(checked) => update('tinted_header', checked)}
              disabled={!canEdit}
            />
          </div>
        </div>

        <div className="grid gap-4 border-t pt-5 sm:grid-cols-2">
          <div className="space-y-2">
            <Label>Corners</Label>
            <SelectMenu
              aria-label="Corner style"
              value={settings.corner_style}
              options={WIDGET_CORNERS}
              onChange={(v) => update('corner_style', v as WidgetSettings['corner_style'])}
              disabled={!canEdit}
            />
          </div>
          <div className="space-y-2">
            <Label>Placement</Label>
            <SelectMenu
              aria-label="Widget placement"
              value={settings.placement}
              options={WIDGET_PLACEMENTS}
              onChange={(v) => update('placement', v as WidgetSettings['placement'])}
              disabled={!canEdit}
            />
          </div>
        </div>

        {canEdit && (
          <div className="flex items-center justify-end gap-3 border-t pt-5">
            {dirty && <span className="text-sm text-muted-foreground">Unsaved changes</span>}
            <Button onClick={save} disabled={!dirty || saving} className="gap-2">
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              Save changes
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
