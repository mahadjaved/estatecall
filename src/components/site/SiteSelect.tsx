'use client'

/**
 * Public-site select control — Atelier design language.
 *
 * Hairline borders, 2px radii, serif-adjacent quiet chrome. Used on the
 * homepage hero search and anywhere else the marketing site needs a
 * dropdown that isn't the browser's default chrome.
 */

import { useEffect, useId, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import type { SiteTheme } from './theme'

export interface SiteSelectOption {
  value: string
  label: string
}

interface SiteSelectProps {
  value: string
  options: SiteSelectOption[]
  onChange: (value: string) => void
  theme: SiteTheme
  /** Hero search sits on a dark translucent field — invert the palette. */
  variant?: 'light' | 'hero'
  'aria-label'?: string
  className?: string
}

export function SiteSelect({
  value,
  options,
  onChange,
  theme,
  variant = 'light',
  'aria-label': ariaLabel,
  className,
}: SiteSelectProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const listId = useId()
  const selected = options.find((o) => o.value === value)
  const hero = variant === 'hero'

  const triggerColor = hero ? '#F2EFE9' : theme.text
  const mutedColor = hero ? '#9B958A' : theme.muted
  const accent = hero ? '#E4D3B4' : theme.accent
  const menuBg = hero ? '#1A1917' : theme.surface
  const menuBorder = hero ? 'rgba(250,250,248,0.14)' : theme.hairline
  const menuText = hero ? '#F2EFE9' : theme.text
  const menuMuted = hero ? '#A8A29A' : theme.muted
  const menuHover = hero ? 'rgba(250,250,248,0.06)' : theme.raised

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

  return (
    <div ref={rootRef} className={`relative w-full ${className || ''}`}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 bg-transparent text-left outline-none"
        style={{ color: selected ? triggerColor : mutedColor, fontSize: '13px' }}
      >
        <span className="truncate">{selected?.label ?? 'Select'}</span>
        <ChevronDown
          className="h-3.5 w-3.5 shrink-0 transition-transform duration-300"
          strokeWidth={1.5}
          style={{ color: accent, transform: open ? 'rotate(180deg)' : undefined }}
        />
      </button>

      {open && (
        <div
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 top-[calc(100%+10px)] z-50 overflow-hidden py-1 shadow-[0_18px_40px_-18px_rgba(18,17,16,0.45)]"
          style={{
            background: menuBg,
            border: `1px solid ${menuBorder}`,
            borderRadius: '2px',
            minWidth: '160px',
          }}
        >
          {options.map((opt) => {
            const isSelected = opt.value === value
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(opt.value)
                  setOpen(false)
                }}
                className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors duration-200"
                style={{
                  color: isSelected ? accent : menuText,
                  background: 'transparent',
                  fontSize: '13px',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = menuHover
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'transparent'
                }}
              >
                <span>{opt.label}</span>
                {isSelected && <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} style={{ color: accent }} />}
              </button>
            )
          })}
          {/* quiet footer hairline for depth */}
          <div className="px-4 pb-1 pt-0.5" style={{ borderTop: `1px solid ${menuBorder}` }}>
            <span className="text-[10px] uppercase tracking-[0.18em]" style={{ color: menuMuted }}>
              Choose one
            </span>
          </div>
        </div>
      )}
    </div>
  )
}
