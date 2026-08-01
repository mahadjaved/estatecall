'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTheme } from 'next-themes'
import { Search, CornerDownLeft, ArrowUp, ArrowDown } from 'lucide-react'
import { searchCommands, type CommandItem } from '@/lib/search/registry'
import { cn } from '@/lib/utils'
import { useBusinessAccess } from '@/hooks/use-business-access'
import { useWebsiteEnabled } from '@/hooks/use-website-enabled'
import { permissionForHref } from '@/lib/permissions'

/**
 * Global command palette.
 *
 * Opens with ⌘K / Ctrl+K (or by clicking the floating header field) and can both
 * navigate and trigger in-page actions — see `src/lib/search/registry.ts`.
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
      // Focus after the dialog paints so the caret lands in the field.
      const id = window.setTimeout(() => inputRef.current?.focus(), 10)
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

  return (
    <>
      {/* Floating search trigger */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group flex items-center gap-2 h-9 w-full max-w-[436px] rounded-xl border bg-background px-3 text-sm text-muted-foreground shadow-soft transition-colors hover:bg-muted hover:border-input"
        aria-label="Open global search"
      >
        <Search className="w-4 h-4 shrink-0" />
        <span className="flex-1 text-left truncate">Search, create, or jump to...</span>
        <kbd className="hidden sm:inline-flex items-center gap-0.5 rounded border bg-background px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
          ⌘ + K
        </kbd>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[100] flex items-start justify-center p-4 pt-[12vh] bg-black/50 backdrop-blur-sm"
          onClick={() => setOpen(false)}
          role="presentation"
        >
          <div
            className="w-full max-w-xl popover-surface overflow-hidden animate-in fade-in zoom-in-95 duration-150"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Global search"
          >
            <div className="flex items-center gap-3 border-b px-4">
              <Search className="w-4 h-4 text-muted-foreground shrink-0" />
              <input
                ref={inputRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={onInputKeyDown}
                placeholder="Search pages and actions..."
                className="flex-1 h-14 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
              <kbd className="rounded border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">ESC</kbd>
            </div>

            <div ref={listRef} className="max-h-[min(60vh,420px)] overflow-y-auto p-2">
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
                    <p className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {group}
                    </p>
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
                            'w-full flex items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors',
                            active ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60'
                          )}
                        >
                          <span
                            className={cn(
                              'w-8 h-8 rounded-md flex items-center justify-center shrink-0 border',
                              item.kind === 'action'
                                ? 'bg-primary/10 text-primary border-primary/20'
                                : 'bg-muted text-muted-foreground'
                            )}
                          >
                            <Icon className="w-4 h-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-medium truncate">{item.label}</span>
                            {item.description && (
                              <span className="block text-xs text-muted-foreground truncate">{item.description}</span>
                            )}
                          </span>
                          {active && <CornerDownLeft className="w-3.5 h-3.5 text-muted-foreground shrink-0" />}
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
          </div>
        </div>
      )}
    </>
  )
}
