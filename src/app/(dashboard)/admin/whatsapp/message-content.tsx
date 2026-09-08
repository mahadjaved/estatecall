'use client'

import { Copy, Reply, MoreHorizontal, SmilePlus } from 'lucide-react'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSub, DropdownMenuSubTrigger, DropdownMenuSubContent } from '@/components/ui/dropdown-menu'
import { canReact, QUICK_REACTIONS } from '@/lib/whatsapp/message-features'
import { addToast } from '@/lib/toast-store'
import type { Message } from './types'

/** React escapes every text token. Only explicit HTTP(S) URLs become links. */
export function MessageText({ text }: { text: string }) {
  return <>{text.split(/(https?:\/\/[^\s<>]+|\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|```[\s\S]*?```)/g).map((part, i) => {
    if (/^https?:\/\//i.test(part)) return <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 break-all">{part}</a>
    if (part.startsWith('```') && part.endsWith('```')) return <code key={i} className="rounded bg-black/5 px-1 font-mono text-[0.9em]">{part.slice(3, -3)}</code>
    if (part.startsWith('*') && part.endsWith('*')) return <strong key={i}>{part.slice(1, -1)}</strong>
    if (part.startsWith('_') && part.endsWith('_')) return <em key={i}>{part.slice(1, -1)}</em>
    if (part.startsWith('~') && part.endsWith('~')) return <s key={i}>{part.slice(1, -1)}</s>
    return part
  })}</>
}

export function QuotedMessage({ message, onJump }: { message?: Message; onJump?: () => void }) {
  return <button type="button" onClick={onJump} disabled={!onJump}
    className="mb-2 block w-full min-w-0 rounded-lg border-l-[3px] border-emerald-500 bg-black/5 p-2 text-left disabled:cursor-default">
    <span className="block text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">{message ? message.sender === 'user' ? 'Customer' : message.sender === 'bot' ? 'AI Agent' : 'You' : 'Quoted message'}</span>
    <span className="block line-clamp-2 break-words text-xs opacity-80">{message ? message.content || `[${message.message_type}]` : 'Original message is not in the loaded history.'}</span>
  </button>
}

export function InteractivePreview({ message }: { message: Message }) {
  const payload = message.interactive_payload
  if (!payload) return null
  return <div className="mt-2 min-w-[180px] space-y-1" aria-label="Options sent to the customer">
    {payload.footerText && <p className="pb-1 text-[11px] opacity-60">{payload.footerText}</p>}
    {payload.type === 'button' && payload.buttons?.map((button) => <div key={button.id}
      className="rounded-lg border border-black/10 px-3 py-2 text-center text-[13px] font-medium dark:border-white/15">{button.title}</div>)}
    {payload.type === 'list' && <details className="rounded-lg border border-black/10 dark:border-white/15">
      <summary className="cursor-pointer px-3 py-2 text-center text-[13px] font-medium">{payload.buttonLabel || 'View options'}</summary>
      <div className="max-h-64 overflow-y-auto px-3 pb-2">{payload.sections?.map((section, i) => <div key={i}>
        {section.title && <p className="pt-2 text-xs font-semibold opacity-70">{section.title}</p>}
        {section.rows.map((row) => <div key={row.id} className="border-t border-black/5 py-2 dark:border-white/10"><p className="text-[13px]">{row.title}</p>{row.description && <p className="text-xs opacity-70">{row.description}</p>}</div>)}
      </div>)}</div>
    </details>}
  </div>
}

export function MessageActions({ message, onReply, onReact, busy }: {
  message: Message; onReply?: () => void; onReact?: (emoji: string) => void; busy?: boolean
}) {
  const copy = async () => {
    try { await navigator.clipboard.writeText(message.content); addToast({ title: 'Message copied', type: 'success', variant: 'compact' }) }
    catch { addToast({ title: 'Could not copy this message', type: 'error', variant: 'compact' }) }
  }
  return <DropdownMenu><DropdownMenuTrigger asChild><button type="button" aria-label="Message actions"
    className="ml-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-full opacity-60 transition hover:bg-black/5 hover:opacity-100 focus-visible:outline focus-visible:outline-2 dark:hover:bg-white/10">
    <MoreHorizontal className="h-4 w-4" /></button></DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-44 rounded-xl p-1.5">
      {onReply && <DropdownMenuItem onSelect={onReply} disabled={!message.wa_message_id || ['failed', 'pending'].includes(message.status)}><Reply />Reply</DropdownMenuItem>}
      <DropdownMenuItem onSelect={() => void copy()} disabled={!message.content}><Copy />Copy text</DropdownMenuItem>
      {onReact && <DropdownMenuSub><DropdownMenuSubTrigger disabled={busy || !canReact(message)}><SmilePlus />React</DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="rounded-xl">{QUICK_REACTIONS.map((emoji) => <DropdownMenuItem key={emoji} onSelect={() => onReact(message.business_reaction === emoji ? '' : emoji)}>
          <span className="text-lg">{emoji}</span>{message.business_reaction === emoji ? 'Remove reaction' : `React ${emoji}`}</DropdownMenuItem>)}</DropdownMenuSubContent>
      </DropdownMenuSub>}
    </DropdownMenuContent>
  </DropdownMenu>
}
