'use client'

/**
 * Click-to-edit table cell.
 *
 * Reads as plain text until hovered (subtle background) and becomes an input
 * on click. Enter or blur commits, Escape reverts. The value is optimistic:
 * it shows immediately and rolls back if the save fails, so typing never
 * stalls behind a round-trip.
 */

import * as React from 'react'
import { Check, Loader2 } from 'lucide-react'
import { format } from 'date-fns'

import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { SelectMenu } from '@/components/ui/select-menu'

export type EditableFieldType =
  | 'text'
  | 'number'
  | 'date'
  | 'select'
  | 'boolean'
  | 'email'
  | 'tel'

interface EditableCellProps {
  value: string | null
  type: EditableFieldType
  options?: string[]
  disabled?: boolean
  placeholder?: string
  /** When false, clearing the field is rejected and the value reverts. */
  allowEmpty?: boolean
  className?: string
  onCommit: (next: string | null) => Promise<boolean>
}

function displayValue(value: string | null, type: EditableFieldType): string {
  if (value === null || value === '') return ''
  if (type === 'boolean') return value === 'true' ? 'Yes' : 'No'
  if (type === 'date') {
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? value : format(parsed, 'MMM d, yyyy')
  }
  return value
}

export function EditableCell({
  value,
  type,
  options = [],
  disabled = false,
  placeholder = '—',
  allowEmpty = true,
  className,
  onCommit,
}: EditableCellProps) {
  const [editing, setEditing] = React.useState(false)
  const [draft, setDraft] = React.useState(value ?? '')
  const [saving, setSaving] = React.useState(false)
  const [shown, setShown] = React.useState(value)
  const inputRef = React.useRef<HTMLInputElement>(null)

  // Track upstream changes (refetch, bulk edit) while not mid-edit.
  React.useEffect(() => {
    if (!editing) setShown(value)
  }, [value, editing])

  const commit = React.useCallback(
    async (next: string | null) => {
      const normalised = next === null || next.trim() === '' ? null : next.trim()
      setEditing(false)
      if (normalised === shown) return

      // Reject rather than write a value the row cannot represent. Caught here
      // so the cell reverts instantly instead of round-tripping to a failure.
      if (!allowEmpty && normalised === null) return
      if (type === 'email' && normalised !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalised)) {
        return
      }

      const previous = shown
      setShown(normalised) // optimistic
      setSaving(true)
      const ok = await onCommit(normalised)
      setSaving(false)
      if (!ok) setShown(previous)
    },
    [shown, onCommit, allowEmpty, type]
  )

  const startEditing = () => {
    if (disabled) return
    setDraft(shown ?? '')
    setEditing(true)
  }

  // Booleans and selects are one-click controls; a text cursor would be wrong.
  if (type === 'boolean') {
    return (
      <div className="flex items-center gap-2">
        <Checkbox
          checked={shown === 'true'}
          disabled={disabled || saving}
          aria-label="Toggle value"
          onCheckedChange={(checked) => void commit(checked ? 'true' : 'false')}
        />
        {saving && <Loader2 className="size-3 animate-spin text-muted-foreground" />}
      </div>
    )
  }

  if (type === 'select') {
    return (
      <SelectMenu
        size="sm"
        className="h-8 w-full min-w-[120px]"
        aria-label="Select value"
        disabled={disabled || saving}
        value={shown ?? ''}
        placeholder={placeholder}
        options={[
          { value: '', label: placeholder },
          ...options.map((option) => ({ value: option, label: option })),
        ]}
        onChange={(next) => void commit(next === '' ? null : next)}
      />
    )
  }

  if (editing) {
    return (
      <div className="flex items-center gap-1">
        <Input
          ref={inputRef}
          autoFocus
          type={
            type === 'number'
              ? 'number'
              : type === 'date'
                ? 'date'
                : type === 'email'
                  ? 'email'
                  : type === 'tel'
                    ? 'tel'
                    : 'text'
          }
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => void commit(draft)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void commit(draft)
            } else if (event.key === 'Escape') {
              event.preventDefault()
              setEditing(false)
            }
          }}
          className="h-8 min-w-[110px]"
        />
      </div>
    )
  }

  return (
    <button
      type="button"
      onClick={startEditing}
      disabled={disabled}
      title={disabled ? undefined : 'Click to edit'}
      className={cn(
        'group flex h-8 w-full min-w-[80px] items-center gap-1.5 rounded-md px-2 text-left text-sm transition-colors',
        !disabled && 'hover:bg-muted focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
        disabled && 'cursor-default',
        className
      )}
    >
      <span className={cn('truncate', shown === null && 'text-muted-foreground')}>
        {displayValue(shown, type) || placeholder}
      </span>
      {saving && <Loader2 className="size-3 shrink-0 animate-spin text-muted-foreground" />}
    </button>
  )
}
