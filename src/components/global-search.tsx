'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTheme } from 'next-themes'
import { CornerDownLeft, ArrowUp, ArrowDown } from 'lucide-react'
import { GooeyInput } from '@/components/ui/gooey-input'
import { searchCommands, type CommandItem } from '@/lib/search/registry'
import { cn } from '@/lib/utils'
import { useBusinessAccess } from '@/hooks/use-business-access'
import { useWebsiteEnabled } from '@/hooks/use-website-enabled'
import { permissionForHref } from '@/lib/permissions'

/**
 * Global command palette.
 *
 * Opens with ⌘K / Ctrl+K (or by clicking the floating header field, which is
 * now a gooey-input-demo style search bar) and can both navigate and trigger
 * in-page actions — see `src/lib/search/registry.ts`.
 *
 * The suggestion list below the bar keeps the gooey look: rounded bubble rows
 * merged by the same SVG gooey filter the search bar itself uses.
 */
export function GlobalSearch() {
  const router = useRouter()
  const { setTheme, resolvedTheme } = useTheme()
  const { can, isOwner } = useBusinessAccess()
  const { websiteEnabled } = useWebsiteEnabled()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [highlighted, setHighlighted] = useState(0)
  const searchWrapRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const suggestionsFilterId = `gooey-suggestions-${useId().replace(/:/g, '')}`

  const results = useMemo(
    () =>
      searchCommands(query, 30)
        .filter((item) => {
          if ((item.id === 'invite-member' || item.id === 'team-members') && !isOwner) return false
          // Listing manager turns off together with the website builder.
          if (!websiteEnabled && item.href?.startsWith('/admin/listings')) return false
          const permission = permissionForHref(item.href)
          if (!permission) return true
          return can(permission, item.kind === 'action' ? 'full' : 'view')
        })
        .slice(0, 8),
    [query, can, isOwner, websiteEnabled]
  )

  // Keep the highlight in range whenever the result set changes.
  useEffect(() => {
    setHighlighted(0)
  }, [query])

  // ⌘K / Ctrl+K toggles; Esc closes.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpen((prev) => !prev)
        return
      }
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    if (open) {
      setQuery('')
      setHighlighted(0)
      // Expand the gooey input (and focus it) after the dialog paints, so the
      // caret lands in the field when opened via ⌘K / Ctrl+K.
      const id = window.setTimeout(() => {
        searchWrapRef.current?.querySelector('button')?.click()
      }, 10)
      return () => window.clearTimeout(id)
    }
  }, [open])

  // Lock background scroll while the palette is open.
  useEffect(() => {
    if (!open) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [open])

  const run = useCallback(
    (item: CommandItem) => {
      setOpen(false)

      // Theme toggle is a pure client action with no destination route.
      if (item.id === 'toggle-theme') {
        setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
        return
      }

      router.push(item.href)
    },
    [router, setTheme, resolvedTheme]
  )

  const onSearchKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setHighlighted((prev) => (results.length ? (prev + 1) % results.length : 0))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setHighlighted((prev) => (results.length ? (prev - 1 + results.length) % results.length : 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const item = results[highlighted]
      if (item) run(item)
    }
  }

  // Keep the active row scrolled into view during keyboard navigation.
  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${highlighted}"]`)
    node?.scrollIntoView({ block: 'nearest' })
  }, [highlighted])

  const grouped = useMemo(() => {
    const map = new Map<string, { item: CommandItem; index: number }[]>()
    results.forEach((item, index) => {
      const bucket = map.get(item.group) || []
      bucket.push({ item, index })
      map.set(item.group, bucket)
    })
    return Array.from(map.entries())
  }, [results])

  const gooeyInputProps = {
    placeholder: 'Search, create, or jump to...',
    value: query,
    onValueChange: setQuery,
    // Only opening comes from the input — collapsing on blur must not close
    // the palette, otherwise clicking a suggestion would dismiss it first.
    onOpenChange: (next: boolean) => {
      if (next) setOpen(true)
    },
  }

  return (
    <>
      {/* Floating gooey search trigger */}
      <div className="flex h-10 w-full max-w-[436px] items-center justify-center gap-2">
        <GooeyInput {...gooeyInputProps} />
        <kbd className="hidden sm:inline-flex items-center gap-0.5 rounded border bg-background px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
          ⌘ + K
        </kbd>
      </div>

      {open && (
        <div
          className="fixed inset-0 z-[100] flex items-start justify-center p-4 pt-[12vh] bg-black/50 backdrop-blur-sm"
          onClick={() => setOpen(false)}
          role="presentation"
        >
          <div
            className="w-full max-w-xl popover-surface overflow-hidden rounded-3xl animate-in fade-in zoom-in-95 duration-150"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Global search"
          >
            {/* Gooey search bar */}
            <div ref={searchWrapRef} className="px-4 pt-4">
              <GooeyInput {...gooeyInputProps} />
            </div>

            <div ref={listRef} className="max-h-[min(60vh,420px)] overflow-y-auto px-2 pb-2 pt-1">
              {/* Same SVG gooey filter the search bar uses — it merges the
                  rounded suggestion bubbles below into one gooey surface. */}
              <svg className="absolute hidden h-0 w-0" aria-hidden>
                <defs>
                  <filter id={suggestionsFilterId} x="-20%" y="-20%" width="140%" height="140%">
                    <feGaussianBlur in="SourceGraphic" stdDeviation={4} result="blur" />
                    <feColorMatrix
                      in="blur"
                      type="matrix"
                      values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -10"
                      result="goo"
                    />
                    <feComposite in="SourceGraphic" in2="goo" operator="atop" />
                  </filter>
                </defs>
              </svg>

              {results.length === 0 ? (
                <div className="px-4 py-10 text-center">
                  <p className="text-sm font-medium">No results for “{query}”</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Try a page name like “listings”, or an action like “create new listing”.
                  </p>
                </div>
              ) : (
                grouped.map(([group, entries]) => (
                  <div key={group} className="mb-2 last:mb-0">
                    <p className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {group}
                    </p>
                    <div
                      className="flex flex-col gap-1 px-1.5 pb-1"
                      style={{ filter: `url(#${suggestionsFilterId})` }}
                    >
                      {entries.map(({ item, index }) => {
                        const Icon = item.icon
                        const active = index === highlighted
                        return (
                          <button
                            key={item.id}
                            data-index={index}
                            onMouseEnter={() => setHighlighted(index)}
                            onClick={() => run(item)}
                            className={cn(
                              'w-full flex items-center gap-3 rounded-full px-3 py-2 text-left transition-colors',
                              active ? 'bg-foreground text-background' : 'hover:bg-muted'
                            )}
                          >
                            <span
                              className={cn(
                                'w-8 h-8 rounded-full flex items-center justify-center shrink-0 border',
                                active
                                  ? 'bg-background/15 text-background border-background/25'
                                  : item.kind === 'action'
                                    ? 'bg-primary/10 text-primary border-primary/20'
                                    : 'bg-muted text-muted-foreground'
                              )}
                            >
                              <Icon className="w-4 h-4" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm font-medium truncate">{item.label}</span>
                              {item.description && (
                                <span
                                  className={cn(
                                    'block text-xs truncate',
                                    active ? 'text-background/70' : 'text-muted-foreground'
                                  )}
                                >
                                  {item.description}
                                </span>
                              )}
                            </span>
                            {active && (
                              <CornerDownLeft className="w-3.5 h-3.5 shrink-0 opacity-70" />
                            )}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="flex items-center gap-4 border-t px-4 py-2 text-[10px] text-muted-foreground">
              <span className="flex items-center gap-1">
                <ArrowUp className="w-3 h-3" />
                <ArrowDown className="w-3 h-3" />
                Navigate
              </span>
              <span className="flex items-center gap-1">
                <CornerDownLeft className="w-3 h-3" />
                Select
              </span>
              <span className="ml-auto">Esc to close</span>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
