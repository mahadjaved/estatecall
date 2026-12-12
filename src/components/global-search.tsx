'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useDashboardNavigation } from '@/components/dashboard-navigation-progress'
import { useTheme } from 'next-themes'
import { CornerDownLeft, ArrowUp, ArrowDown, Users, Building2, Calendar, ListChecks } from 'lucide-react'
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
 */
const recordTypes = {
  client: { icon: Users, group: 'Clients' },
  listing: { icon: Building2, group: 'Listings' },
  viewing: { icon: Calendar, group: 'Viewings' },
  opportunity: { icon: ListChecks, group: 'Opportunities' },
} as const

interface RecordMatch {
  kind: keyof typeof recordTypes
  id: string
  title: string
  detail: string
  client_id: string | null
  schedule_only: boolean
}

function recordCommand(item: RecordMatch): CommandItem {
  const id = encodeURIComponent(item.id)
  const client = encodeURIComponent(item.client_id ?? item.id)
  const href = item.kind === 'listing' ? '/admin/listings/' + id
    : item.kind === 'viewing' ? (item.schedule_only ? '/admin/calendar' : '/admin/appointments') + '?id=' + id
    : '/admin/leads?client=' + client + (item.kind === 'opportunity' ? '&opportunity=' + id : '')
  return { id: item.kind + ':' + id, label: item.title, description: item.detail, href, kind: 'page', ...recordTypes[item.kind] }
}

export function GlobalSearch() {
  const { navigate } = useDashboardNavigation()
  const { setTheme, resolvedTheme } = useTheme()
  const { can, isOwner } = useBusinessAccess()
  const { websiteEnabled } = useWebsiteEnabled()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [highlighted, setHighlighted] = useState(0)
  const [recordResult, setRecordResult] = useState<{ query: string; records: CommandItem[]; error?: boolean } | null>(null)
  const canSearch = can('clients', 'view') || (websiteEnabled && can('listings', 'view')) ||
    can('viewings', 'view') || can('schedule', 'view')
  const term = query.trim()
  const lookup = open && canSearch && term.length >= 2 && term.length <= 100
  const currentRecords = lookup && recordResult?.query === term ? recordResult : null

  useEffect(() => {
    if (!lookup) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch('/api/crm/search?' + new URLSearchParams({ q: term }), {
          cache: 'no-store', signal: controller.signal,
        })
        if (!response.ok) throw new Error('Record search unavailable')
        const payload: { results: RecordMatch[] } = await response.json()
        if (!controller.signal.aborted) setRecordResult({ query: term, records: payload.results.map(recordCommand) })
      } catch {
        if (!controller.signal.aborted) setRecordResult({ query: term, records: [], error: true })
      }
    }, 240)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [lookup, term])
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const listId = `global-search-${useId().replace(/:/g, '')}`

  const results = useMemo(
    () =>
      [...(currentRecords?.records ?? []), ...searchCommands(query, 30)]
        .filter((item) => {
          if ((item.id === 'invite-member' || item.id === 'team-members') && !isOwner) return false
          // Listing manager turns off together with the website builder.
          if (!websiteEnabled && item.href?.startsWith('/admin/listings')) return false
          const permission = permissionForHref(item.href)
          if (!permission) return true
          return can(permission, item.kind === 'action' ? 'full' : 'view')
        })
        .slice(0, lookup ? 21 : 8),
    [query, can, isOwner, websiteEnabled, lookup, currentRecords]
  )

  // Keep the highlight in range whenever the result set changes.
  useEffect(() => {
    setHighlighted(0)
  }, [query, currentRecords])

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
      setRecordResult(null)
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

      navigate(item.href)
    },
    [navigate, setTheme, resolvedTheme]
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
      {open && (
        <div className="popover-surface absolute left-0 right-0 top-full z-50 mt-2 overflow-hidden animate-in fade-in duration-150">
            <div ref={listRef} id={listId} role="listbox" aria-label="Search suggestions" className="max-h-[min(60vh,420px)] overflow-y-auto p-2">
              {currentRecords?.error && <p role="status" className="px-2 py-1.5 text-xs text-muted-foreground">Record search is temporarily unavailable.</p>}
              {lookup && !currentRecords && <p role="status" className="px-2 py-1.5 text-xs text-muted-foreground">Searching records…</p>}
              {results.length === 0 && (!lookup || currentRecords) ? (
                <div role="status" className="px-4 py-10 text-center">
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
                          id={`${listId}-option-${index}`}
                          role="option"
                          aria-selected={active}
                          tabIndex={-1}
                          data-index={index}
                          onMouseDown={(event) => event.preventDefault()}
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
      )}
    </div>
  )
}
