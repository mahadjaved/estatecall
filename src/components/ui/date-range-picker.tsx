'use client'

/**
 * Date range picker — one control instead of two unlabelled date inputs.
 *
 * The trigger states the range in words ("Aug 1 – Aug 14, 2026"), so there is
 * no guessing which end of the range a given box controls. Selecting a start
 * then an end is handled by react-day-picker's `mode="range"`.
 */

import * as React from 'react'
import type { DateRange } from 'react-day-picker'
import { CalendarDays, X } from 'lucide-react'
import { format } from 'date-fns'

import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

interface DateRangePickerProps {
  value?: DateRange
  onChange: (range: DateRange | undefined) => void
  placeholder?: string
  className?: string
  align?: 'start' | 'center' | 'end'
}

function formatRange(range: DateRange | undefined, placeholder: string) {
  if (!range?.from) return placeholder
  if (!range.to) return `From ${format(range.from, 'MMM d, yyyy')}`
  // Same year reads better without repeating it on the left side.
  if (range.from.getFullYear() === range.to.getFullYear()) {
    return `${format(range.from, 'MMM d')} – ${format(range.to, 'MMM d, yyyy')}`
  }
  return `${format(range.from, 'MMM d, yyyy')} – ${format(range.to, 'MMM d, yyyy')}`
}

export function DateRangePicker({
  value,
  onChange,
  placeholder = 'Any date',
  className,
  align = 'end',
}: DateRangePickerProps) {
  const [open, setOpen] = React.useState(false)
  const hasValue = Boolean(value?.from)

  return (
    <div className={cn('flex items-center gap-1', className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            className={cn(
              'justify-start gap-2 font-normal',
              !hasValue && 'text-muted-foreground'
            )}
            aria-label="Filter by date range"
          >
            <CalendarDays className="size-4 shrink-0" />
            <span className="truncate">{formatRange(value, placeholder)}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align={align}>
          <Calendar
            mode="range"
            numberOfMonths={2}
            defaultMonth={value?.from}
            selected={value}
            onSelect={onChange}
            autoFocus
          />
          <div className="flex items-center justify-between border-t p-3">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onChange(undefined)}
              disabled={!hasValue}
            >
              Clear
            </Button>
            <Button size="sm" onClick={() => setOpen(false)}>
              Done
            </Button>
          </div>
        </PopoverContent>
      </Popover>

      {hasValue && (
        <Button
          variant="ghost"
          size="icon"
          className="size-9 shrink-0 text-muted-foreground"
          onClick={() => onChange(undefined)}
          aria-label="Clear date filter"
        >
          <X className="size-4" />
        </Button>
      )}
    </div>
  )
}
