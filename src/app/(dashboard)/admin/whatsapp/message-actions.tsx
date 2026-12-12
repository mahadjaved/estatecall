'use client'

import { useState } from 'react'
import { Copy, CornerUpLeft, MoreHorizontal, SmilePlus } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { addToast } from '@/lib/toast-store'
import { cn } from '@/lib/utils'

const emojis = ['👍', '❤️', '😂', '😮', '😢', '🙏']
const actionClass = 'grid size-9 place-items-center rounded-full hover:bg-muted focus-visible:outline focus-visible:outline-2'

export function MessageActions({ outgoing, text, reaction, onReply, onReact }: {
  outgoing: boolean
  text?: string | null
  reaction?: string
  onReply?: () => void
  onReact?: (emoji: string) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [reacting, setReacting] = useState(false)
  if (!text && !onReply && !onReact) return null

  async function copy() {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      addToast({ title: 'Message copied', type: 'success', variant: 'compact' })
    } catch {
      addToast({ title: 'Could not copy message', type: 'error', variant: 'compact' })
    }
    setOpen(false)
  }

  return (
    <div className={cn(
      'absolute -top-3 z-10 rounded-full bg-popover text-popover-foreground shadow',
      'opacity-0 pointer-events-none group-hover/bubble:pointer-events-auto group-hover/bubble:opacity-100',
      'group-focus-within/bubble:pointer-events-auto group-focus-within/bubble:opacity-100',
      '[@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100',
      open && 'pointer-events-auto opacity-100',
      outgoing ? 'right-2 [@media(hover:none)]:right-full [@media(hover:none)]:mr-1' : 'left-2 [@media(hover:none)]:left-full [@media(hover:none)]:ml-1',
      '[@media(hover:none)]:top-0',
    )}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button type="button" aria-label="Message actions" className={actionClass}>
            {onReact
              ? <><SmilePlus className="size-4 [@media(hover:none)]:hidden" /><MoreHorizontal className="hidden size-4 [@media(hover:none)]:block" /></>
              : <MoreHorizontal className="size-4" />}
          </button>
        </PopoverTrigger>
        <PopoverContent side="top" collisionPadding={8} className="w-auto max-w-[calc(100vw-1rem)] rounded-xl p-1">
          {onReact && <div className="flex flex-wrap" aria-label="Quick reactions">
            {emojis.map(emoji => (
              <button key={emoji} type="button" disabled={reacting} aria-pressed={reaction === emoji}
                className={cn(actionClass, 'text-lg')}
                aria-label={reaction === emoji ? `Remove ${emoji} reaction` : `React with ${emoji}`}
                onClick={async () => {
                  if (reacting) return
                  setReacting(true)
                  try {
                    await onReact(reaction === emoji ? '' : emoji)
                  } finally {
                    setReacting(false)
                    setOpen(false)
                  }
                }}>
                {emoji}
              </button>
            ))}
          </div>}
          {(onReply || text) && <div className="flex gap-1">
            {onReply && <button type="button" className="flex items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-muted"
              onClick={() => {
                setOpen(false)
                requestAnimationFrame(onReply)
              }}><CornerUpLeft className="size-4" /> Reply</button>}
            {text && <button type="button" className="flex items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-muted"
              onClick={() => void copy()}><Copy className="size-4" /> Copy text</button>}
          </div>}
        </PopoverContent>
      </Popover>
    </div>
  )
}
