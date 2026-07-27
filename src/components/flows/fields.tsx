'use client'

/**
 * Small labelled form primitives shared by every node config form.
 *
 * Ported from wacrm's `src/components/flows/forms/fields.tsx`, using
 * our `input-field` component class from `globals.css` instead of their
 * shadcn `Input` / `Textarea` / `Select`.
 *
 * These exist so `node-config-form.tsx` reads as a description of each
 * node's fields rather than a wall of label/input/error markup.
 */

import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { ValidationIssue } from '@/lib/flows/validate'

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string
  hint?: string
  error?: string
  children: ReactNode
}) {
  return (
    <div className="space-y-1.5">
      <label className="text-xs font-medium leading-none text-muted-foreground">{label}</label>
      {children}
      {error ? (
        <p className="text-xs text-destructive">{error}</p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  )
}

export function TextField({
  label,
  value,
  onChange,
  placeholder,
  hint,
  error,
  disabled,
  maxLength,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
  hint?: string
  error?: string
  disabled?: boolean
  maxLength?: number
}) {
  return (
    <Field label={label} hint={hint} error={error}>
      <input
        className={cn('input-field h-9 text-sm', error && 'border-destructive')}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        maxLength={maxLength}
      />
    </Field>
  )
}

export function TextAreaField({
  label,
  value,
  onChange,
  placeholder,
  hint,
  error,
  disabled,
  rows = 3,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
  hint?: string
  error?: string
  disabled?: boolean
  rows?: number
}) {
  return (
    <Field label={label} hint={hint} error={error}>
      <textarea
        className={cn('input-field h-auto resize-none py-2 text-sm', error && 'border-destructive')}
        rows={rows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
      />
    </Field>
  )
}

export function NumberField({
  label,
  value,
  onChange,
  hint,
  error,
  disabled,
  min = 0,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  hint?: string
  error?: string
  disabled?: boolean
  min?: number
}) {
  return (
    <Field label={label} hint={hint} error={error}>
      <input
        type="number"
        min={min}
        className={cn('input-field h-9 text-sm', error && 'border-destructive')}
        value={Number.isFinite(value) ? value : ''}
        onChange={(e) => onChange(Number(e.target.value))}
        disabled={disabled}
      />
    </Field>
  )
}

export function SelectField<T extends string>({
  label,
  value,
  onChange,
  options,
  hint,
  error,
  disabled,
  placeholder,
}: {
  label: string
  value: T | ''
  onChange: (v: T) => void
  options: { value: T; label: string }[]
  hint?: string
  error?: string
  disabled?: boolean
  placeholder?: string
}) {
  return (
    <Field label={label} hint={hint} error={error}>
      <select
        className={cn('input-field h-9 text-sm', error && 'border-destructive')}
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        disabled={disabled}
      >
        {placeholder && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  )
}

/**
 * Node picker used for every `next_node_key` slot. Shows each node's
 * key alongside its type label so a graph with terse keys is still
 * navigable, and excludes the node being edited so a node can't point
 * at itself (a guaranteed infinite loop the runner would only catch at
 * its 64-step safety break).
 */
export function NodeKeySelect({
  label,
  value,
  onChange,
  nodes,
  excludeKey,
  hint,
  error,
  disabled,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  nodes: { node_key: string; node_type: string }[]
  excludeKey?: string
  hint?: string
  error?: string
  disabled?: boolean
}) {
  const options = nodes.filter((n) => n.node_key !== excludeKey)
  return (
    <Field label={label} hint={hint} error={error}>
      <select
        className={cn('input-field h-9 text-sm', error && 'border-destructive')}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
      >
        <option value="">— pick a node —</option>
        {options.map((n) => (
          <option key={n.node_key} value={n.node_key}>
            {n.node_key} ({n.node_type.replace(/_/g, ' ')})
          </option>
        ))}
      </select>
    </Field>
  )
}

/** Look up the first issue at `path` for the node currently in scope. */
export function issueAt(issues: ValidationIssue[], scope: string, path: string): string | undefined {
  return issues.find((i) => i.scope === scope && i.path === path)?.message
}
