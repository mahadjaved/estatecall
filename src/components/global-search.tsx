'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTheme } from 'next-themes'
import { Search, CornerDownLeft } from 'lucide-react'
import { searchCommands, type CommandItem } from '@/lib/search/registry'
import { cn } from '@/lib/utils'
import { useBusinessAccess } from '@/hooks/use-business-access'
import { useWebsiteEnabled } from '@/hooks/use-website-enabled'
import { permissionForHref } from '@/lib/permissions'

/** Search pages and actions directly from the dashboard header. */
export function GlobalSearch() {
  const router = useRouter()
  const { setTheme, resolvedTheme } = useTheme()
  const { can, isOwner } = useBusinessAccess()
  const { websiteEnabled } = useWebsiteEnabled()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [highlighted, setHighlighted] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const listId = useId()

  const results = useMemo(
    () =>
      searchCommands(query, 30)
        .filter((item) => {
          if ((item.id === 'invite-member' || item.id === 'team-members') && !isOwner) return false
          if (!websiteEnabled && item.href?.startsWith('/admin/listings')) return false
          const permission = permissionForHref(item.href)
          if (!permission) return true
          return can(permission, item.kind === 'action' ? 'full' : 'view')
        })
        .slice(0, 8),
    [query, can, isOwner, websiteEnabled]
  )
  // Permissions can change while the search is open.
  const activeIndex = Math.min(highlighted, Math.max(0, results.length - 1))

  const close = useCallback(() => {
    setOpen(false)
    setQuery('')
    setHighlighted(0)
  }, [])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        if (open) {
          close()
          inputRef.current?.blur()
        } else {
          setOpen(true)
          inputRef.current?.focus()
        }
      } else if (event.key === 'Escape' && open) {
        event.preventDefault()
        close()
        inputRef.current?.blur()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, close])

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) close()
    }
    function onFocusIn(event: FocusEvent) {
      if (!rootRef.current?.contains(event.target as Node)) close()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('focusin', onFocusIn)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('focusin', onFocusIn)
    }
  }, [open, close])

  useEffect(() => {
    if (!open) return
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
    node?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, open])

  const run = useCallback(
    (item: CommandItem) => {
      close()
      inputRef.current?.blur()
      if (item.id === 'toggle-theme') {
        setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
        return
      }
      router.push(item.href)
    },
    [close, router, setTheme, resolvedTheme]
  )

  const onInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) {
        setOpen(true)
        setHighlighted(0)
      } else if (results.length) {
        const direction = event.key === 'ArrowDown' ? 1 : -1
        setHighlighted((activeIndex + direction + results.length) % results.length)
      }
    } else if (event.key === 'Enter' && open) {
      event.preventDefault()
      const item = results[activeIndex]
      if (item) run(item)
    } else if (event.key === 'Tab') {
      close()
    }
  }

  return (
    <div ref={rootRef} className="relative w-full max-w-[436px]">
      <div
        onClick={() => {
          setOpen(true)
          inputRef.current?.focus()
        }}
        className={cn(
          'flex h-9 w-full cursor-text items-center gap-2 rounded-full border border-input bg-card px-3 text-card-foreground shadow-soft transition-colors',
          open && 'border-ring ring-1 ring-ring/30'
        )}
      >
        <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label="Search pages and actions"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open && results.length ? `${listId}-${results[activeIndex].id}` : undefined}
          autoComplete="off"
          value={query}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value)
            setHighlighted(0)
            setOpen(true)
          }}
          onKeyDown={onInputKeyDown}
          placeholder="Search, create, or jump to..."
          className="h-full min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
      </div>

      {open && (
        <div
          ref={listRef}
          className="absolute left-0 right-0 top-full z-50 mt-2 max-h-[min(60vh,420px)] overflow-y-auto rounded-2xl pb-1"
        >
          <div id={listId} role="listbox" aria-label="Search suggestions" className="space-y-1.5">
            {results.map((item, index) => {
              const Icon = item.icon
              const active = index === activeIndex
              return (
                <div
                  key={item.id}
                  id={`${listId}-${item.id}`}
                  data-index={index}
                  role="option"
                  aria-selected={active}
                  onMouseEnter={() => setHighlighted(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => run(item)}
                  className={cn(
                    'flex min-h-[52px] w-full cursor-pointer items-center gap-3 rounded-full border px-3 py-2 text-left shadow-soft transition-colors',
                    active ? 'border-primary/40 bg-accent text-accent-foreground' : 'bg-popover text-popover-foreground hover:bg-accent'
                  )}
                >
                  <span className={cn(
                    'flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
                    item.kind === 'action' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'
                  )}>
                    <Icon aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{item.label}</span>
                    {item.description && <span className="block truncate text-xs text-muted-foreground">{item.description}</span>}
                  </span>
                  {active && <CornerDownLeft aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                </div>
              )
            })}
          </div>
          {results.length === 0 && (
            <div role="status" className="rounded-2xl border bg-popover px-4 py-3 text-sm text-popover-foreground shadow-soft">
              No results for “{query}”. Try another page or action.
            </div>
          )}
        </div>
      )}
    </div>
  )
}
