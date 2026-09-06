'use client'

import * as React from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Slider } from '@/components/ui/slider'
import { cn } from '@/lib/utils'
import { hexToRgb, normalizeHex } from '@/lib/themes'

type Channel = 'r' | 'g' | 'b'

export interface ColorPickerProps {
  value: string
  onChange: (hex: string) => void
  className?: string
  disabled?: boolean
  'aria-label'?: string
}

function rgbToHex({ r, g, b }: { r: number; g: number; b: number }): string {
  return `#${[r, g, b]
    .map((channel) => Math.round(channel).toString(16).padStart(2, '0'))
    .join('')}`
}

function clampChannel(value: number): number {
  return Math.min(255, Math.max(0, Math.round(value)))
}

/**
 * A small, dependency-free picker assembled from the app's shadcn controls.
 * It offers keyboard-accessible RGB sliders and a precise hex field rather
 * than delegating the interaction to an inconsistent native colour input.
 */
export function ColorPicker({
  value,
  onChange,
  className,
  disabled,
  'aria-label': ariaLabel = 'Choose color',
}: ColorPickerProps) {
  const normalized = normalizeHex(value) || '#0d7377'
  const rgb = hexToRgb(normalized)
  const [hexDraft, setHexDraft] = React.useState(normalized)

  React.useEffect(() => setHexDraft(normalized), [normalized])

  const updateChannel = (channel: Channel, nextValue: number) => {
    onChange(rgbToHex({ ...rgb, [channel]: clampChannel(nextValue) }))
  }

  const commitHex = () => {
    const next = normalizeHex(hexDraft)
    if (next) onChange(next)
    else setHexDraft(normalized)
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          className={cn('h-9 gap-2 px-2 font-mono text-xs uppercase', className)}
          aria-label={ariaLabel}
        >
          <span
            aria-hidden
            className="size-5 rounded-full border border-black/15 shadow-inner dark:border-white/20"
            style={{ backgroundColor: normalized }}
          />
          {normalized}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 space-y-4">
        <div className="space-y-1">
          <p className="text-sm font-semibold">Custom accent</p>
          <p className="text-xs text-muted-foreground">Fine-tune a color with RGB or a hex value.</p>
        </div>

        <div
          aria-hidden
          className="h-10 rounded-md border shadow-inner"
          style={{ backgroundColor: normalized }}
        />

        <div className="space-y-2">
          <Label htmlFor="accent-hex" className="text-xs font-medium">Hex</Label>
          <Input
            id="accent-hex"
            value={hexDraft.toUpperCase()}
            onChange={(event) => setHexDraft(event.target.value)}
            onBlur={commitHex}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                commitHex()
              }
            }}
            spellCheck={false}
            className="h-9 font-mono text-xs uppercase"
            placeholder="#0D7377"
            aria-label="Accent hex value"
          />
        </div>

        <div className="space-y-3">
          {(['r', 'g', 'b'] as const).map((channel) => (
            <div key={channel} className="grid grid-cols-[16px_1fr_46px] items-center gap-3">
              <Label htmlFor={`accent-${channel}`} className="font-mono text-xs uppercase text-muted-foreground">
                {channel}
              </Label>
              <Slider
                id={`accent-${channel}`}
                min={0}
                max={255}
                step={1}
                value={[rgb[channel]]}
                onValueChange={([next]) => updateChannel(channel, next)}
                aria-label={`${channel.toUpperCase()} value`}
              />
              <Input
                type="number"
                min={0}
                max={255}
                value={rgb[channel]}
                onChange={(event) => {
                  const next = Number(event.target.value)
                  if (Number.isFinite(next)) updateChannel(channel, next)
                }}
                className="h-8 px-2 text-center font-mono text-xs"
                aria-label={`${channel.toUpperCase()} value`}
              />
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
