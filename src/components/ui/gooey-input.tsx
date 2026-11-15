'use client'

import { useId, type CSSProperties, type KeyboardEvent, type RefObject } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Search } from 'lucide-react'

/**
 * Glass adaptation of Aceternity UI's Gooey Input for the CRM's controlled
 * search.
 *
 * The gooey SVG filter thresholds the alpha channel (A_out = 20·A_in − 10), so
 * any translucent surface drawn inside it renders fully opaque — real glass
 * cannot live in the filtered layer. The material is therefore stacked:
 *
 *   1. unfiltered backdrop-blur layers, which sample the page behind (they
 *      must sit outside the filtered wrapper: an SVG `filter` creates a
 *      backdrop root and would trap `backdrop-filter` inside it),
 *   2. the filtered goo tint — `--glass-goo-tint` is tuned to an input alpha
 *      of 0.525 so it renders at ~0.5 after the matrix; where the bubble and
 *      the field approach each other the blurred alphas stack past the
 *      threshold and the liquid bridge reads denser, which is the goo,
 *   3. crisp unfiltered glass edges, top highlight, and drop shadow.
 *
 * Only the surfaces are filtered, keeping text and icons crisp.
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
  const filterId = `gooey-search-${useId().replace(/:/g, '')}`
  const reducedMotion = useReducedMotion()
  const transition = reducedMotion ? { duration: 0 } : { type: 'spring' as const, duration: 0.4, bounce: 0.25 }

  const glassBlur: CSSProperties = {
    WebkitBackdropFilter: 'var(--glass-backdrop, blur(20px) saturate(1.2))',
    backdropFilter: 'var(--glass-backdrop, blur(20px) saturate(1.2))',
  }
  const glassEdge: CSSProperties = {
    borderColor: 'var(--glass-edge)',
    boxShadow: 'inset 0 1px 0 var(--glass-highlight), var(--glass-shadow)',
  }

  return (
    <div className="relative h-10 w-full">
      <svg className="absolute h-0 w-0" aria-hidden="true" focusable="false">
        <defs>
          <filter id={filterId} x="-30%" y="-100%" width="160%" height="300%" colorInterpolationFilters="sRGB">
            <feGaussianBlur in="SourceGraphic" stdDeviation="5" result="blur" />
            <feColorMatrix in="blur" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -10" />
          </filter>
        </defs>
      </svg>

      {/* 1. Real glass blur — outside the goo filter so backdrop-filter can
          sample the page behind. */}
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

      {/* 2. Gooey liquid silhouette (filtered). */}
      <div className="pointer-events-none absolute inset-0" style={{ filter: `url(#${filterId})` }} aria-hidden="true">
        <motion.div
          className="goo-tint absolute inset-y-0 right-0 rounded-full"
          initial={false}
          animate={{ left: open ? 48 : 0 }}
          transition={transition}
        />
        <motion.div
          className="goo-tint absolute left-0 top-0 h-10 w-10 rounded-full"
          initial={false}
          animate={{ scale: open ? 1 : 0 }}
          transition={transition}
        />
      </div>

      {/* 3. Crisp glass edges, highlight, and shadow. */}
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

      <span className="pointer-events-none absolute left-0 top-0 flex h-10 w-10 items-center justify-center text-muted-foreground">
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
          className="absolute inset-y-0 left-12 right-0 w-[calc(100%-3rem)] bg-transparent px-3 text-sm text-popover-foreground outline-none placeholder:text-muted-foreground"
        />
      ) : (
        <button
          type="button"
          onClick={onOpen}
          aria-label="Open global search"
          className="absolute inset-0 flex items-center rounded-full pl-10 pr-3 text-left text-sm text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="min-w-0 flex-1 truncate">Search, create, or jump to...</span>
          <kbd className="ml-2 hidden shrink-0 rounded-full border bg-background/50 px-1.5 py-0.5 text-[10px] font-medium sm:inline-flex">⌘ + K</kbd>
        </button>
      )}
    </div>
  )
}
