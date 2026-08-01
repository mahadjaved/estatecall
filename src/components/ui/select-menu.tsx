'use client'

/**
 * SelectMenu — now wraps shadcn/ui Select for upgradeability.
 * Keeps same API as before but delegates to shadcn primitives.
 */

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'

export interface SelectOption {
  value: string
  label: string
  description?: string
  disabled?: boolean
  tone?: 'default' | 'danger'
}

interface SelectMenuProps {
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
  placeholder?: string
  disabled?: boolean
  className?: string
  size?: 'sm' | 'md'
  align?: 'left' | 'right'
  'aria-label'?: string
}

export function SelectMenu({
  value,
  options,
  onChange,
  placeholder = 'Select…',
  disabled,
  className,
  size = 'md',
  'aria-label': ariaLabel,
}: SelectMenuProps) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger
        aria-label={ariaLabel}
        className={cn(
          size === 'sm' ? 'h-8 text-xs px-2.5' : 'h-9 text-sm',
          className
        )}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((opt) => (
          <SelectItem
            key={opt.value}
            value={opt.value}
            disabled={opt.disabled}
            // Passed as a prop rather than nested in the child: Radix mirrors
            // the item's text into the trigger, so a nested second line would
            // overflow the single-line trigger box.
            description={opt.description}
            className={cn(opt.tone === 'danger' && 'text-destructive focus:text-destructive')}
          >
            {opt.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
