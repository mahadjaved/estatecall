'use client'

/**
 * Dashboard-native select / action menu.
 *
 * Replaces bare `<select>` elements that rendered as OS defaults (and broke
 * in dark mode with hard-coded white backgrounds). Matches the dashboard's
 * card / popover language: soft border, popover-surface elevation, accent
 * highlight on the active row.
 */

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface SelectOption {
  value: string
  label: string
  description?: string
  disabled?: boolean
  /** Soft danger styling for destructive choices. */
  tone?: 'default' | 'danger'
}

interface SelectMenuProps {
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
  placeholder?: string
  disabled?: boolean
  className?: string
  /** Compact trigger used inside table Action columns. */
  size?: 'sm' | 'md'
  align?: 'left' | 'right'
  'aria-label'?: string
}

export function SelectMenu({
  value,
  options,
  onChange,
  placeholder = 'Select…',
  disabled,
  className,
  size = 'md',
  align = 'left',
  'aria-label': ariaLabel,
}: SelectMenuProps) {
  const [open, setOpen] = useState(false)
  const [highlighted, setHighlighted] = useState(-1)
  const rootRef = useRef<HTMLDivElement>(null)
  const listId = useId()

  const selected = options.find((o) => o.value === value)
  const enabled = options.filter((o) => !o.disabled)

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  useEffect(() => {
    if (open) {
      const idx = enabled.findIndex((o) => o.value === value)
      setHighlighted(idx >= 0 ? idx : 0)
    }
  }, [open, value, enabled])

  const pick = useCallback(
    (next: string) => {
      onChange(next)
      setOpen(false)
    },
    [onChange]
  )

  const onTriggerKey = (e: React.KeyboardEvent) => {
    if (disabled) return
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      setOpen(true)
    }
  }

  const onListKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setHighlighted((h) => (h + 1) % enabled.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHighlighted((h) => (h - 1 + enabled.length) % enabled.length)
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      const opt = enabled[highlighted]
      if (opt) pick(opt.value)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
    }
  }

  return (
    <div ref={rootRef} className={cn('relative inline-block text-left', className)}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel}
        onClick={() => !disabled && setOpen((v) => !v)}
        onKeyDown={onTriggerKey}
        className={cn(
          'inline-flex w-full items-center justify-between gap-2 rounded-lg border bg-card text-foreground shadow-sm transition-colors',
          'hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
          'disabled:cursor-not-allowed disabled:opacity-50',
          size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-sm'
        )}
      >
        <span className={cn('truncate', !selected && 'text-muted-foreground')}>
          {selected?.label ?? placeholder}
        </span>
        <ChevronDown
          className={cn(
            'shrink-0 text-muted-foreground transition-transform',
            size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4',
            open && 'rotate-180'
          )}
        />
      </button>

      {open && (
        <div
          id={listId}
          role="listbox"
          tabIndex={-1}
          onKeyDown={onListKey}
          className={cn(
            'popover-surface absolute z-50 mt-1.5 min-w-full overflow-hidden py-1 focus:outline-none',
            'animate-in fade-in zoom-in-95 duration-100',
            align === 'right' ? 'right-0' : 'left-0',
            size === 'sm' ? 'w-44' : 'w-52'
          )}
        >
          {options.map((opt) => {
            const isSelected = opt.value === value
            const enabledIdx = enabled.findIndex((o) => o.value === opt.value)
            const isHi = enabledIdx === highlighted && !opt.disabled
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={opt.disabled}
                onMouseEnter={() => {
                  if (!opt.disabled && enabledIdx >= 0) setHighlighted(enabledIdx)
                }}
                onClick={() => !opt.disabled && pick(opt.value)}
                className={cn(
                  'flex w-full items-center gap-2 px-2.5 py-2 text-left transition-colors',
                  size === 'sm' ? 'text-xs' : 'text-sm',
                  opt.disabled && 'cursor-not-allowed opacity-40',
                  isHi && !opt.disabled && 'bg-primary/10 text-primary',
                  !isHi && !opt.disabled && 'text-foreground hover:bg-muted/70',
                  opt.tone === 'danger' && !isHi && 'text-destructive'
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{opt.label}</span>
                  {opt.description && (
                    <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                      {opt.description}
                    </span>
                  )}
                </span>
                {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
