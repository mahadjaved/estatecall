import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

/**
 * The small chat-message building blocks that ship inside tabs-10. They only
 * carry layout and surface classes; the panels decide the content.
 */

export function MessageGroup({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex flex-col gap-2', className)} {...props} />
}

export function Message({
  align = 'start',
  className,
  ...props
}: ComponentProps<'div'> & { align?: 'start' | 'end' }) {
  return (
    <div
      className={cn('flex w-full', align === 'end' ? 'justify-end' : 'justify-start', className)}
      {...props}
    />
  )
}

export function MessageContent({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('max-w-[85%]', className)} {...props} />
}

export function Bubble({
  variant = 'default',
  className,
  ...props
}: ComponentProps<'div'> & { variant?: 'default' | 'muted' | 'ghost' }) {
  return (
    <div
      className={cn(
        'rounded-2xl',
        variant === 'muted' && 'bg-muted',
        variant === 'ghost' && 'bg-transparent',
        variant === 'default' && 'bg-primary text-primary-foreground',
        className
      )}
      {...props}
    />
  )
}

export function BubbleContent({ className, ...props }: ComponentProps<'div'>) {
  return <div className={className} {...props} />
}

export function Marker({ className, ...props }: ComponentProps<'div'>) {
  return <div className={className} {...props} />
}

export function MarkerContent({ className, ...props }: ComponentProps<'div'>) {
  return <div className={className} {...props} />
}
