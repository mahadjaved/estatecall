'use client'

/**
 * Settings → Appearance — light/dark mode + accent color picker.
 *
 * Mode toggle already existed (`next-themes`, header's `ModeToggle`); the
 * accent-color picker did not exist at all (Step 2 audit gap) — this adds
 * the full picker (`src/lib/themes.ts` catalogue,
 * `src/hooks/use-accent-theme.tsx`, `data-accent` CSS blocks in
 * globals.css, no-flash boot script) plus surfaces the existing mode
 * toggle here too so both appearance controls live in one place, as they
 * do in wacrm.
 */

import { Check, Moon, Palette, Sun, SunMoon } from 'lucide-react'
import { useTheme } from 'next-themes'
import { useEffect, useState } from 'react'

import { useAccentTheme } from '@/hooks/use-accent-theme'
import { ACCENTS } from '@/lib/themes'
import { cn } from '@/lib/utils'
import { CATEGORY } from '@/lib/settings-registry'
import type { SettingRegistration } from '@/lib/settings-registry'

export const setting: SettingRegistration = {
  category: CATEGORY.appearance,
  key: 'appearance-panel',
  order: 1,
}

export default function AppearanceSetting() {
  const { theme, setTheme, resolvedTheme } = useTheme()
  const { accent, setAccent } = useAccentTheme()
  // `next-themes` renders "system" server-side before mount; avoid
  // flashing an incorrect active state for one frame.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  const activeMode = mounted ? resolvedTheme : undefined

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
                onClick={() => setTheme(m)}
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

      <div className="space-y-3 border-t pt-5">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Palette className="size-4 text-muted-foreground" /> Accent color
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {ACCENTS.map((a) => {
            const isActive = a.id === accent
            return (
              <button
                key={a.id}
                type="button"
                onClick={() => setAccent(a.id)}
                aria-pressed={isActive}
                className={cn(
                  'flex flex-col gap-3 rounded-lg border bg-card p-4 text-left transition-colors',
                  isActive ? 'border-primary/60 ring-2 ring-primary/30' : 'hover:bg-muted/40'
                )}
              >
                <div className="flex items-center justify-between">
                  <span aria-hidden className="size-8 shrink-0 rounded-full" style={{ background: a.swatch }} />
                  {isActive && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary">
                      <Check className="size-3" /> Active
                    </span>
                  )}
                </div>
                <div>
                  <div className="text-sm font-semibold text-foreground">{a.name}</div>
                  <div className="mt-1 text-xs leading-relaxed text-muted-foreground">{a.tagline}</div>
                </div>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
