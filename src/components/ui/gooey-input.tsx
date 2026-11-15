'use client'

import { type CSSProperties, type KeyboardEvent, type RefObject } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Search } from 'lucide-react'

/**
 * The dashboard's global search field, styled as a glass pill that widens into
 * a full input on open (the icon bubble detaches from the field).
 *
 * The material is deliberately stacked:
 *
 *   1. a translucent tint over a backdrop blur — the same glass the other
 *      header chips use, one notch stronger, so the bar reads as a field
 *      rather than as another button,
 *   2. crisp hairline edges and a drop shadow on their own layer, so text and
 *      icons never sit inside a filter and stay sharp at any zoom.
 *
 * Colour comes from tokens, not from `--muted-foreground`: the field floats
 * over the scrolling page, and a grey tuned for opaque cards dropped under
 * 4.5:1 here once dark content passed behind it. `--glass-input-ink` and
 * `--glass-input-placeholder` keep both the resting label and the placeholder
 * legible in every theme, including on top of the dashboard's near-black
 * charts.
 */
export function GooeyInput({
  open,
  value,
  onOpen,
  onValueChange,
  onKeyDown,
  inputRef,
  listId,
  activeId,
}: {
  open: boolean
  value: string
  onOpen: () => void
  onValueChange: (value: string) => void
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void
  inputRef: RefObject<HTMLInputElement>
  listId: string
  activeId?: string
}) {
  const reducedMotion = useReducedMotion()
  const transition = reducedMotion ? { duration: 0 } : { type: 'spring' as const, duration: 0.4, bounce: 0.25 }

  const glassBlur: CSSProperties = {
    backgroundColor: 'var(--glass-input-surface)',
    WebkitBackdropFilter: 'var(--glass-backdrop, blur(20px) saturate(1.2))',
    backdropFilter: 'var(--glass-backdrop, blur(20px) saturate(1.2))',
  }
  const glassEdge: CSSProperties = {
    borderColor: 'var(--glass-edge)',
    boxShadow: 'var(--glass-shadow)',
  }

  return (
    <div className="relative h-10 w-full">
      {/* 1. Real glass blur + tint */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <motion.div
          className="absolute inset-y-0 right-0 rounded-full"
          initial={false}
          animate={{ left: open ? 48 : 0 }}
          transition={transition}
          style={glassBlur}
        />
        <motion.div
          className="absolute left-0 top-0 h-10 w-10 rounded-full"
          initial={false}
          animate={{ scale: open ? 1 : 0 }}
          transition={transition}
          style={glassBlur}
        />
      </div>

      {/* 2. Crisp glass edges and shadow. */}
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 rounded-full border"
        initial={false}
        animate={{ left: open ? 48 : 0 }}
        transition={transition}
        style={glassEdge}
      />
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute left-0 top-0 h-10 w-10 rounded-full border"
        initial={false}
        animate={{ scale: open ? 1 : 0, opacity: open ? 1 : 0 }}
        transition={transition}
        style={glassEdge}
      />

      <span className="glass-input-ink pointer-events-none absolute left-0 top-0 flex h-10 w-10 items-center justify-center">
        <Search className="h-4 w-4" />
      </span>
      {open ? (
        <input
          ref={inputRef}
          value={value}
          onChange={(event) => onValueChange(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Search pages and actions..."
          aria-label="Global search"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={activeId}
          className="glass-input-ink absolute inset-y-0 left-12 right-0 w-[calc(100%-3rem)] bg-transparent px-3 text-sm outline-none"
        />
      ) : (
        <button
          type="button"
          onClick={onOpen}
          aria-label="Open global search"
          className="glass-input-ink absolute inset-0 flex items-center rounded-full pl-10 pr-3 text-left text-sm outline-none transition-colors hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="min-w-0 flex-1 truncate">Search, create, or jump to...</span>
          <kbd className="ml-2 hidden shrink-0 rounded-full border border-[color:var(--glass-edge)] bg-background/50 px-1.5 py-0.5 text-[10px] font-medium text-foreground/70 sm:inline-flex">⌘ + K</kbd>
        </button>
      )}
    </div>
  )
}
