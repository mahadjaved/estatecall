'use client'

/**
 * Settings → Appearance — light/dark/monochrome mode + accent color picker.
 * Now built on shadcn/ui primitives (Card, Button, Input, Badge) and
 * exposes monochrome as third theme mode.
 */

import { Check, Moon, Palette, Pipette, Sun, SunMoon, Contrast } from 'lucide-react'
import { useTheme } from 'next-themes'
import { useEffect, useState } from 'react'

import { useAccentTheme } from '@/hooks/use-accent-theme'
import { ACCENT_PRESETS, normalizeHex } from '@/lib/themes'
import { cn } from '@/lib/utils'
import { saveDashboardPreference } from '@/components/dashboard-preferences-sync'
import { CATEGORY } from '@/lib/settings-registry'
import type { SettingRegistration } from '@/lib/settings-registry'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'

export const setting: SettingRegistration = {
  category: CATEGORY.appearance,
  key: 'appearance-panel',
  order: 1,
}

type ThemeOption = { id: string; label: string; icon: any; description: string }

const THEMES: ThemeOption[] = [
  { id: 'light', label: 'Light', icon: Sun, description: 'Bright, clean interface' },
  { id: 'dark', label: 'Dark', icon: Moon, description: 'Easy on eyes in low light' },
  { id: 'monochrome', label: 'Monochrome', icon: Contrast, description: 'Grayscale only — no accent' },
]

export default function AppearanceSetting() {
  const { theme, setTheme, resolvedTheme } = useTheme()
  const { accent, hex, setPreset, setCustomHex } = useAccentTheme()
  const [mounted, setMounted] = useState(false)
  const [draftHex, setDraftHex] = useState(hex)

  useEffect(() => setMounted(true), [])
  useEffect(() => setDraftHex(hex), [hex])

  const currentTheme = mounted ? (theme || resolvedTheme || 'light') : 'light'
  const isMonochromeActive = currentTheme === 'monochrome' || currentTheme === 'monochrome-dark'
  const activeDisplay = isMonochromeActive ? 'monochrome' : currentTheme
  const isCustom = accent.kind === 'custom'
  const isMono = currentTheme === 'monochrome' || currentTheme === 'monochrome-dark'

  const commitHex = (value: string) => {
    const clean = normalizeHex(value)
    if (!clean) return
    setDraftHex(clean)
    setCustomHex(clean)
  }

  const handleThemeSelect = (id: string) => {
    if (id === 'monochrome') {
      const isDarkBase = currentTheme === 'dark' || currentTheme === 'monochrome-dark'
      const next = isDarkBase ? 'monochrome-dark' : 'monochrome'
      setTheme(next)
      saveDashboardPreference({ theme: next } as any)
    } else {
      setTheme(id)
      saveDashboardPreference({ theme: id } as any)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <SunMoon className="size-4 text-muted-foreground" /> Appearance
        </CardTitle>
        <CardDescription>
          Choose theme and accent. Monochrome uses only black/white/gray — no accent color.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-3">
          <Label className="text-sm font-semibold">Mode</Label>
          <div role="radiogroup" aria-label="Color mode" className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {THEMES.map((t) => {
              const isActive = activeDisplay === t.id
              const Icon = t.icon
              return (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={isActive}
                  onClick={() => handleThemeSelect(t.id)}
                  className={cn(
                    'flex flex-col gap-2 rounded-lg border bg-card p-4 text-left transition-all',
                    isActive ? 'border-primary/60 ring-2 ring-primary/30' : 'hover:bg-muted/40'
                  )}
                >
                  <span className="flex items-center gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-foreground">
                      <Icon className="size-4" />
                    </span>
                    <span className="flex-1 text-sm font-semibold">{t.label}</span>
                    {isActive && <Check className="size-4 text-primary" />}
                  </span>
                  <span className="text-xs text-muted-foreground">{t.description}</span>
                  {isActive && t.id === 'monochrome' && (
                    <Badge variant="secondary" className="w-fit text-[10px]">
                      {currentTheme === 'monochrome-dark' ? 'Dark base' : 'Light base'} — click again to toggle base
                    </Badge>
                  )}
                </button>
              )
            })}
          </div>
          {isMono && (
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const next = currentTheme === 'monochrome' ? 'monochrome-dark' : 'monochrome'
                  setTheme(next)
                  saveDashboardPreference({ theme: next } as any)
                }}
              >
                Switch to {currentTheme === 'monochrome' ? 'Dark' : 'Light'} base
              </Button>
              <span className="text-xs text-muted-foreground self-center">
                Monochrome {currentTheme === 'monochrome-dark' ? 'dark' : 'light'} variant active
              </span>
            </div>
          )}
        </div>

        <div className="space-y-4 border-t pt-5">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Palette className="size-4 text-muted-foreground" /> Accent color
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Used for buttons, highlights, and charts. Automatically adjusted for light and dark mode contrast.
              {isMono && <span className="font-medium text-foreground"> Disabled in monochrome — grayscale is forced.</span>}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {ACCENT_PRESETS.map((preset) => {
              const actuallyActive = accent.kind === 'preset' && accent.id === preset.id && !isMono
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={isMono}
                  onClick={() => !isMono && setPreset(preset.id, preset.hex)}
                  aria-pressed={actuallyActive}
                  className={cn(
                    'flex items-center gap-3 rounded-lg border bg-card p-4 text-left transition-colors',
                    actuallyActive ? 'border-primary/60 ring-2 ring-primary/30' : 'hover:bg-muted/40',
                    isMono && 'opacity-50 cursor-not-allowed'
                  )}
                >
                  <span
                    aria-hidden
                    className="size-9 shrink-0 rounded-full shadow-inner ring-1 ring-black/10"
                    style={{ background: preset.hex }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{preset.name}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{preset.tagline}</span>
                  </span>
                  {actuallyActive && (
                    <Badge className="gap-1">
                      <Check className="size-3" /> Active
                    </Badge>
                  )}
                </button>
              )
            })}

            <div
              className={cn(
                'flex flex-col gap-3 rounded-lg border bg-card p-4 transition-colors sm:col-span-1',
                isCustom && !isMono ? 'border-primary/60 ring-2 ring-primary/30' : '',
                isMono && 'opacity-60'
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
                    onChange={(e) => !isMono && commitHex(e.target.value)}
                    disabled={isMono}
                    className="absolute inset-0 cursor-pointer opacity-0"
                    aria-label="Custom accent color"
                  />
                </label>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">Custom</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">Any color — adapted for both modes</div>
                </div>
                {isCustom && !isMono && (
                  <Badge className="gap-1">
                    <Check className="size-3" /> Active
                  </Badge>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Input
                  type="text"
                  value={draftHex.toUpperCase()}
                  onChange={(e) => setDraftHex(e.target.value)}
                  onBlur={() => !isMono && commitHex(draftHex)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !isMono) commitHex(draftHex)
                  }}
                  disabled={isMono}
                  spellCheck={false}
                  className="h-9 font-mono text-xs uppercase"
                  placeholder="#0D7377"
                  aria-label="Accent hex value"
                />
                <Button
                  type="button"
                  variant="secondary"
                  disabled={isMono}
                  onClick={() => !isMono && commitHex(draftHex)}
                  className="h-9 shrink-0 px-3 text-xs"
                >
                  Apply
                </Button>
              </div>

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
      </CardContent>
    </Card>
  )
}
