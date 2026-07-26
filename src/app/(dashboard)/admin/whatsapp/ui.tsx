'use client'

import { Bot, Check, CheckCheck, Clock, AlertCircle, FileText, Image as ImageIcon, MapPin, Mic, Video } from 'lucide-react'
import { format, isToday, isYesterday } from 'date-fns'
import type { Message, MessageStatus } from './types'
import { cn } from '@/lib/utils'

export const WA = {
  green: '#00a884',
  greenDark: '#008069',
  bubbleOut: 'bg-primary text-primary-foreground',
  bubbleIn: 'bg-card border shadow-sm text-foreground',
  panel: '#f0f2f5',
  border: '#e9edef',
  textPrimary: 'text-foreground',
  textSecondary: 'text-muted-foreground',
  icon: '#54656f',
  chatBg: 'bg-zinc-50 dark:bg-zinc-950',
}

export const CHAT_BACKGROUND = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='60' height='60'%3E%3Cg fill-rule='evenodd'%3E%3Cg fill='currentColor' fill-opacity='0.03'%3E%3Cpath d='m36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm-15 21v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4z'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E")`

export function formatPhone(phone: string) {
  const digits = (phone || '').replace(/\D/g, '')
  if (!digits) return phone
  if (digits.length > 10) return `+${digits.slice(0, digits.length - 10)} ${digits.slice(-10, -7)} ${digits.slice(-7, -4)} ${digits.slice(-4)}`
  return `+${digits}`
}

export function conversationTime(value: string | null) {
  if (!value) return ''
  const date = new Date(value)
  if (isToday(date)) return format(date, 'h:mm a')
  if (isYesterday(date)) return 'Yesterday'
  return format(date, 'MMM d')
}

export function dayLabel(value: string) {
  const date = new Date(value)
  if (isToday(date)) return 'Today'
  if (isYesterday(date)) return 'Yesterday'
  return format(date, 'MMMM d, yyyy')
}

export function groupByDay(messages: Message[]) {
  const groups: { key: string; label: string; messages: Message[] }[] = []
  for (const msg of messages) {
    const key = format(new Date(msg.timestamp), 'yyyy-MM-dd')
    const last = groups[groups.length - 1]
    if (!last || last.key !== key) groups.push({ key, label: dayLabel(msg.timestamp), messages: [msg] })
    else last.messages.push(msg)
  }
  return groups
}

export function isOutgoing(sender: Message['sender']) {
  return sender === 'bot' || sender === 'agent'
}

export function MessageTicks({ status }: { status: MessageStatus }) {
  if (status === 'failed') return <AlertCircle className="w-3.5 h-3.5 text-destructive" />
  if (status === 'pending') return <Clock className="w-3 h-3 text-muted-foreground/50" />
  if (status === 'read') return <CheckCheck className="w-4 h-4 text-primary" />
  if (status === 'delivered') return <CheckCheck className="w-4 h-4 text-muted-foreground/70" />
  return <Check className="w-4 h-4 text-muted-foreground/70" />
}

export function MessageTypeIcon({ type }: { type: string }) {
  const props = { className: 'w-3.5 h-3.5 text-muted-foreground' }
  if (type === 'image' || type === 'sticker') return <ImageIcon {...props} />
  if (type === 'video') return <Video {...props} />
  if (type === 'audio') return <Mic {...props} />
  if (type === 'document') return <FileText {...props} />
  if (type === 'location') return <MapPin {...props} />
  return null
}

export function Avatar({ name, phone, size = 48 }: { name?: string | null; phone: string; size?: number }) {
  const label = (name || '').trim() || phone
  const initial = label.replace(/[^\p{L}\p{N}]/gu, '').charAt(0).toUpperCase() || '#'
  
  return (
    <div
      className="flex-shrink-0 bg-muted rounded-full flex items-center justify-center font-bold text-muted-foreground border shadow-sm overflow-hidden"
      style={{ width: size, height: size, fontSize: size * 0.4 }}
    >
       {initial}
    </div>
  )
}

export function Bubble({ message }: { message: Message }) {
  const out = isOutgoing(message.sender)
  const isMedia = message.message_type !== 'text' && message.message_type !== 'template'

  return (
    <div className={cn("flex", out ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[75%] lg:max-w-[60%] rounded-2xl px-4 py-2 shadow-sm relative",
          out ? "bg-primary text-primary-foreground rounded-tr-none" : "bg-card border rounded-tl-none text-foreground"
        )}
      >
        {message.sender === 'bot' && (
          <div className="flex items-center gap-1.5 mb-1 opacity-80">
            <Bot className="w-3 h-3" />
            <span className="text-[10px] font-bold uppercase tracking-widest">AI Agent</span>
          </div>
        )}
        
        {message.media_url && (message.message_type === 'image' || message.message_type === 'sticker') && (
          <img
            src={message.media_url}
            alt="attachment"
            className="max-w-full rounded-lg mb-2 border shadow-inner"
          />
        )}

        <div className="space-y-1">
          <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
            {isMedia && <MessageTypeIcon type={message.message_type} />}
            {message.content}
          </p>
          <div className="flex items-center justify-end gap-1.5 mt-1 opacity-60">
            <span className="text-[9px] font-medium">
              {format(new Date(message.timestamp), 'h:mm a')}
            </span>
            {out && <MessageTicks status={message.status} />}
          </div>
        </div>

        {message.status === 'failed' && message.error_message && (
          <p className="text-[10px] text-destructive font-medium mt-2 border-t border-destructive/20 pt-1">
            Error: {message.error_message}
          </p>
        )}
      </div>
    </div>
  )
}

export function StatusPill({
  status,
}: {
  status: 'disconnected' | 'connected' | 'error'
}) {
  const variants = {
    connected: {
      label: 'Connected',
      dot: 'bg-emerald-500',
      text: 'text-emerald-700 dark:text-emerald-400',
      pill: 'bg-emerald-500/10 border-emerald-500/20',
    },
    error: {
      label: 'Error',
      dot: 'bg-destructive',
      text: 'text-destructive',
      pill: 'bg-destructive/10 border-destructive/20',
    },
    disconnected: {
      label: 'Disconnected',
      dot: 'bg-muted-foreground',
      text: 'text-muted-foreground',
      pill: 'bg-muted border-border',
    },
  } as const

  const variant = variants[status] ?? variants.disconnected

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold',
        variant.pill,
        variant.text
      )}
    >
      <span className={cn('h-2 w-2 rounded-full', variant.dot)} />
      {variant.label}
    </span>
  )
}

export function Switch({
  checked,
  onChange,
  disabled,
  size = 'md',
}: {
  checked: boolean
  onChange: (value: boolean) => void
  disabled?: boolean
  size?: 'sm' | 'md'
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none bg-muted",
        checked && "bg-primary",
        size === 'sm' ? "h-5 w-9" : "h-6 w-11",
        disabled && "opacity-50 cursor-not-allowed"
      )}
    >
      <span
        className={cn(
          "pointer-events-none inline-block transform rounded-full bg-background shadow ring-0 transition duration-200 ease-in-out",
          size === 'sm' ? "h-4 w-4" : "h-5 w-5",
          checked ? (size === 'sm' ? "translate-x-4" : "translate-x-5") : "translate-x-0"
        )}
      />
    </button>
  )
}
