'use client'

/**
 * Calendar — shadcn's calendar on top of react-day-picker.
 *
 * Written against react-day-picker **v10**. The previous version of this file
 * carried v8 class keys (`caption`, `nav_button`, `head_row`, `day_selected`,
 * …), which v10 does not recognise — every one of them was silently ignored,
 * and an `as any` cast on the object hid the type error that would have caught
 * it. The keys below come from v10's `getDefaultClassNames()`.
 */

import * as React from 'react'
import { DayPicker } from 'react-day-picker'
import { ChevronLeft, ChevronRight } from 'lucide-react'

import { cn } from '@/lib/utils'
import { buttonVariants } from '@/components/ui/button'

export type CalendarProps = React.ComponentProps<typeof DayPicker>

function Calendar({ className, classNames, showOutsideDays = true, ...props }: CalendarProps) {
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn('p-3', className)}
      classNames={{
        months: 'relative flex flex-col gap-4 sm:flex-row',
        month: 'flex flex-col gap-4',
        month_caption: 'flex h-7 items-center justify-center',
        caption_label: 'text-sm font-medium',
        nav: 'absolute inset-x-0 top-0 flex items-center justify-between',
        button_previous: cn(
          buttonVariants({ variant: 'outline' }),
          'size-7 bg-transparent p-0 opacity-50 hover:opacity-100'
        ),
        button_next: cn(
          buttonVariants({ variant: 'outline' }),
          'size-7 bg-transparent p-0 opacity-50 hover:opacity-100'
        ),
        month_grid: 'w-full border-collapse',
        weekdays: 'flex',
        weekday: 'w-9 rounded-md text-[0.8rem] font-normal text-muted-foreground',
        week: 'mt-2 flex w-full',
        day: cn(
          'relative size-9 p-0 text-center text-sm',
          // Range styling lives on the cell so the highlight is continuous
          // across days rather than clipped to each button.
          '[&:has([aria-selected])]:bg-accent',
          '[&:has(.day-range-start)]:rounded-l-md [&:has(.day-range-end)]:rounded-r-md',
          '[&:has(>.day-single)]:rounded-md'
        ),
        day_button: cn(
          buttonVariants({ variant: 'ghost' }),
          'size-9 p-0 font-normal aria-selected:opacity-100'
        ),
        selected:
          '[&>button]:bg-primary [&>button]:text-primary-foreground [&>button:hover]:bg-primary [&>button:hover]:text-primary-foreground',
        range_middle:
          'rounded-none [&>button]:bg-transparent [&>button]:text-accent-foreground [&>button:hover]:bg-transparent',
        today: '[&>button]:bg-accent [&>button]:text-accent-foreground',
        outside: 'text-muted-foreground opacity-50',
        disabled: 'text-muted-foreground opacity-50',
        hidden: 'invisible',
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation, ...chevronProps }) =>
          orientation === 'left' ? (
            <ChevronLeft className="size-4" {...chevronProps} />
          ) : (
            <ChevronRight className="size-4" {...chevronProps} />
          ),
      }}
      modifiersClassNames={{
        range_start: 'day-range-start',
        range_end: 'day-range-end',
      }}
      {...props}
    />
  )
}
Calendar.displayName = 'Calendar'

export { Calendar }
