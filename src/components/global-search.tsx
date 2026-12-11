'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTheme } from 'next-themes'
import { AnimatePresence, motion } from 'motion/react'
import { CornerDownLeft, ArrowUp, ArrowDown, Search } from 'lucide-react'
import { GooeyInput } from '@/components/ui/gooey-input'
import { searchCommands, type CommandItem } from '@/lib/search/registry'
import { cn } from '@/lib/utils'
import { useBusinessAccess } from '@/hooks/use-business-access'
import { useWebsiteEnabled } from '@/hooks/use-website-enabled'
import { permissionForHref } from '@/lib/permissions'

/**
 * Global command search.
 *
 * Opens with ⌘K / Ctrl+K (or by clicking the header field) and can both
 * navigate and trigger in-page actions — see `src/lib/search/registry.ts`.
 *
 * The panel follows Watermelon's command-search pattern: a floating card that
 * opens under the trigger, results grouped under small uppercase headings,
 * one row per command with an icon chip and a keyboard hint, and a footer
 * that spells out the navigation keys. The trigger stays the CRM's glass
 * search field — it is the brand's own element and it owns the caret.
 */
export function GlobalSearch() {
  const router = useRouter()
  const { setTheme, resolvedTheme } = useTheme()
  const { can, isOwner } = useBusinessAccess()
  const { websiteEnabled } = useWebsiteEnabled()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [highlighted, setHighlighted] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const listId = `global-search-${useId().replace(/:/g, '')}`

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
      if (event.key === 'Escape' && rootRef.current?.contains(document.activeElement)) {
        setOpen(false)
        window.requestAnimationFrame(() => rootRef.current?.querySelector<HTMLButtonElement>('button[aria-label="Open global search"]')?.focus())
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    if (open) {
      setQuery('')
      setHighlighted(0)
      // Focus after the input paints so the caret lands in the field.
      const id = window.setTimeout(() => inputRef.current?.focus(), 10)
      return () => window.clearTimeout(id)
    }
  }, [open])

  // Close when interaction moves outside the search, without blocking the page.
  useEffect(() => {
    if (!open) return
    function dismiss(event: PointerEvent | FocusEvent) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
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

  const onInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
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
    if (open) node?.scrollIntoView({ block: 'nearest' })
  }, [highlighted, open])

  const grouped = useMemo(() => {
    const map = new Map<string, { item: CommandItem; index: number }[]>()
    results.forEach((item, index) => {
      const bucket = map.get(item.group) || []
      bucket.push({ item, index })
      map.set(item.group, bucket)
    })
    return Array.from(map.entries())
  }, [results])

  return (
    <div ref={rootRef} className="relative w-full max-w-[500px]">
      <GooeyInput
        open={open}
        value={query}
        onOpen={() => setOpen(true)}
        onValueChange={setQuery}
        onKeyDown={onInputKeyDown}
        inputRef={inputRef}
        listId={listId}
        activeId={open && results[highlighted] ? `${listId}-option-${highlighted}` : undefined}
      />

      <AnimatePresence>
        {open && (
          <motion.div
            key="command-palette"
            initial={{ opacity: 0, y: -6, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.985 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34, mass: 0.8 }}
            className="popover-surface absolute left-0 right-0 top-full z-50 mt-2 overflow-hidden rounded-2xl"
          >
            <div className="flex items-center gap-2 border-b px-4 py-2.5">
              <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                {results.length > 0
                  ? `${results.length} ${results.length === 1 ? 'result' : 'results'}`
                  : 'No results'}
              </p>
              <kbd className="shrink-0 rounded border bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                Esc
              </kbd>
            </div>

            <div
              ref={listRef}
              id={listId}
              role="listbox"
              aria-label="Search suggestions"
              className="max-h-[min(60vh,420px)] overflow-y-auto p-1.5"
            >
              {results.length === 0 ? (
                <div role="status" className="px-4 py-10 text-center">
                  <p className="text-sm font-medium">No results for “{query}”</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Try a page name like “listings”, or an action like “create new listing”.
                  </p>
                </div>
              ) : (
                grouped.map(([group, entries]) => (
                  <div key={group} className="space-y-0.5">
                    <p className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {group}
                    </p>
                    {entries.map(({ item, index }) => {
                      const Icon = item.icon
                      const active = index === highlighted
                      return (
                        <button
                          key={item.id}
                          id={`${listId}-option-${index}`}
                          role="option"
                          aria-selected={active}
                          tabIndex={-1}
                          data-index={index}
                          onMouseDown={(event) => event.preventDefault()}
                          onMouseEnter={() => setHighlighted(index)}
                          onClick={() => run(item)}
                          className={cn(
                            'group flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left transition-colors',
                            active
                              ? 'bg-accent text-accent-foreground'
                              : 'text-foreground hover:bg-accent/60'
                          )}
                        >
                          <span
                            className={cn(
                              'flex size-7 shrink-0 items-center justify-center rounded-md border',
                              item.kind === 'action'
                                ? 'border-primary/20 bg-primary/10 text-primary'
                                : 'border-transparent bg-muted text-muted-foreground'
                            )}
                          >
                            <Icon className="size-3.5" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[14px] font-medium leading-none">
                              {item.label}
                            </span>
                            {item.description && (
                              <span className="mt-1 block truncate text-xs text-muted-foreground">
                                {item.description}
                              </span>
                            )}
                          </span>
                          {active && (
                            <CornerDownLeft
                              className="size-3.5 shrink-0 text-muted-foreground"
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      )
                    })}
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
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
