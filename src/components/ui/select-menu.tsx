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
            className={cn(opt.tone === 'danger' && 'text-destructive focus:text-destructive')}
          >
            <span className="flex flex-col items-start">
              <span>{opt.label}</span>
              {opt.description && (
                <span className="text-[11px] text-muted-foreground">{opt.description}</span>
              )}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
