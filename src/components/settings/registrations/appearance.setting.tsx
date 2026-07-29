'use client'

/**
 * Settings → Appearance — light/dark mode + accent color picker.
 *
 * Hard-coded accent chips have been replaced by a single Teal preset plus a
 * modern color picker. The picker writes a custom hex which is converted to
 * HSL and applied with luminance-aware light/dark variants so contrast holds
 * in both modes.
 */

import { Check, Moon, Palette, Pipette, Sun, SunMoon } from 'lucide-react'
import { useTheme } from 'next-themes'
import { useEffect, useState } from 'react'

import { useAccentTheme } from '@/hooks/use-accent-theme'
import { ACCENT_PRESETS, normalizeHex } from '@/lib/themes'
import { cn } from '@/lib/utils'
import { saveDashboardPreference } from '@/components/dashboard-preferences-sync'
import { CATEGORY } from '@/lib/settings-registry'
import type { SettingRegistration } from '@/lib/settings-registry'

export const setting: SettingRegistration = {
  category: CATEGORY.appearance,
  key: 'appearance-panel',
  order: 1,
}

export default function AppearanceSetting() {
  const { setTheme, resolvedTheme } = useTheme()
  const { accent, hex, setPreset, setCustomHex } = useAccentTheme()
  const [mounted, setMounted] = useState(false)
  const [draftHex, setDraftHex] = useState(hex)

  useEffect(() => setMounted(true), [])
  useEffect(() => setDraftHex(hex), [hex])

  const activeMode = mounted ? resolvedTheme : undefined
  const isCustom = accent.kind === 'custom'

  const commitHex = (value: string) => {
    const clean = normalizeHex(value)
    if (!clean) return
    setDraftHex(clean)
    setCustomHex(clean)
  }

  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="mb-5 space-y-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <SunMoon className="size-4 text-muted-foreground" /> Mode
        </h3>
        <div role="radiogroup" aria-label="Color mode" className="grid max-w-md grid-cols-2 gap-3">
          {(['light', 'dark'] as const).map((m) => {
            const isActive = activeMode === m
            const Icon = m === 'light' ? Sun : Moon
            return (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={isActive}
                onClick={() => {
                  setTheme(m)
                  saveDashboardPreference({ theme: m })
                }}
                className={cn(
                  'flex items-center gap-3 rounded-lg border bg-card p-4 text-left transition-colors',
                  isActive ? 'border-primary/60 ring-2 ring-primary/30' : 'hover:bg-muted/40'
                )}
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-foreground">
                  <Icon className="size-4" />
                </span>
                <span className="flex-1 text-sm font-semibold capitalize text-foreground">{m}</span>
                {isActive && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary">
                    <Check className="size-3" /> Active
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      <div className="space-y-4 border-t pt-5">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Palette className="size-4 text-muted-foreground" /> Accent color
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Used for buttons, highlights, and charts. Automatically adjusted for light and dark mode contrast.
          </p>
        </div>

        {/* Teal preset */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {ACCENT_PRESETS.map((preset) => {
            const isActive = accent.kind === 'preset' && accent.id === preset.id
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => setPreset(preset.id, preset.hex)}
                aria-pressed={isActive}
                className={cn(
                  'flex items-center gap-3 rounded-lg border bg-card p-4 text-left transition-colors',
                  isActive ? 'border-primary/60 ring-2 ring-primary/30' : 'hover:bg-muted/40'
                )}
              >
                <span
                  aria-hidden
                  className="size-9 shrink-0 rounded-full shadow-inner ring-1 ring-black/10"
                  style={{ background: preset.hex }}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-foreground">{preset.name}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{preset.tagline}</span>
                </span>
                {isActive && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary">
                    <Check className="size-3" /> Active
                  </span>
                )}
              </button>
            )
          })}

          {/* Custom color picker card */}
          <div
            className={cn(
              'flex flex-col gap-3 rounded-lg border bg-card p-4 transition-colors sm:col-span-1',
              isCustom ? 'border-primary/60 ring-2 ring-primary/30' : ''
            )}
          >
            <div className="flex items-center gap-3">
              <label
                className="relative flex size-9 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full shadow-inner ring-1 ring-black/10"
                style={{ background: draftHex }}
                title="Pick a custom color"
              >
                <Pipette className="size-3.5 text-white drop-shadow" style={{ mixBlendMode: 'difference' }} />
                <input
                  type="color"
                  value={draftHex}
                  onChange={(e) => commitHex(e.target.value)}
                  className="absolute inset-0 cursor-pointer opacity-0"
                  aria-label="Custom accent color"
                />
              </label>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-foreground">Custom</div>
                <div className="mt-0.5 text-xs text-muted-foreground">Any color — adapted for both modes</div>
              </div>
              {isCustom && (
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary">
                  <Check className="size-3" /> Active
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={draftHex.toUpperCase()}
                onChange={(e) => setDraftHex(e.target.value)}
                onBlur={() => commitHex(draftHex)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitHex(draftHex)
                }}
                spellCheck={false}
                className="input-field h-9 font-mono text-xs uppercase"
                placeholder="#0D7377"
                aria-label="Accent hex value"
              />
              <button
                type="button"
                onClick={() => commitHex(draftHex)}
                className="btn-secondary h-9 shrink-0 px-3 text-xs"
              >
                Apply
              </button>
            </div>

            {/* Live preview strip */}
            <div className="flex items-center gap-2 rounded-md border bg-muted/30 p-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Preview</span>
              <span className="h-6 flex-1 rounded-md" style={{ background: 'hsl(var(--primary))' }} />
              <span
                className="inline-flex h-6 items-center rounded-md px-2 text-[10px] font-semibold"
                style={{ background: 'hsl(var(--primary))', color: 'hsl(var(--primary-foreground))' }}
              >
                Button
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
