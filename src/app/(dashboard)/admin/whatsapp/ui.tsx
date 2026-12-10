'use client'

/**
 * WhatsApp Web look-and-feel primitives.
 *
 * This module deliberately opts OUT of the dashboard's design tokens. The
 * inbox is meant to read as WhatsApp — agents context-switch between this and
 * the real WhatsApp Web all day, so matching Meta's palette, bubble geometry,
 * and tick iconography matters more than internal consistency. Colours below
 * are WhatsApp's actual brand values rather than `--primary` etc.
 */

import { useState } from 'react'
import { Bot, Check, CheckCheck, Clock, AlertCircle, FileText, Download, MapPin, Mic, Play } from 'lucide-react'
import { format, isToday, isYesterday } from 'date-fns'
import type { Message, MessageStatus } from './types'
import { cn } from '@/lib/utils'

/** WhatsApp's published brand palette, light and dark. */
export const WA = {
  // Brand
  green: '#00a884',
  greenDark: '#008069',
  greenDeep: '#005c4b',
  tickBlue: '#53bdeb',

  light: {
    appBg: '#f0f2f5',
    panelBg: '#ffffff',
    headerBg: '#f0f2f5',
    chatBg: '#efeae2',
    bubbleIn: '#ffffff',
    bubbleOut: '#d9fdd3',
    text: '#111b21',
    textSecondary: '#667781',
    border: '#e9edef',
    hover: '#f5f6f6',
    active: '#f0f2f5',
    composerBg: '#f0f2f5',
    inputBg: '#ffffff',
  },
  dark: {
    appBg: '#111b21',
    panelBg: '#111b21',
    headerBg: '#202c33',
    chatBg: '#0b141a',
    bubbleIn: '#202c33',
    bubbleOut: '#005c4b',
    text: '#e9edef',
    textSecondary: '#8696a0',
    border: '#222d34',
    hover: '#202c33',
    active: '#2a3942',
    composerBg: '#202c33',
    inputBg: '#2a3942',
  },

  /**
   * Flat aliases kept for the contact sidebar and quick-reply picker, which
   * are rendered inside the WhatsApp shell but style themselves from these
   * light-mode tokens. They resolve against CSS variables so both themes work.
   */
  panel: 'var(--wa-panel)',
  border: 'var(--wa-border)',
  textPrimary: 'var(--wa-text)',
  textSecondary: 'var(--wa-text-secondary)',
  icon: 'var(--wa-text-secondary)',
  bubbleIn: 'var(--wa-bubble-in)',
  bubbleOut: 'var(--wa-bubble-out)',
  chatBg: 'var(--wa-chat-bg)',
} as const

/**
 * WhatsApp's doodle wallpaper, inlined as an SVG data URI.
 *
 * The real client ships a raster tile; this is a lightweight approximation
 * with the same visual density so we don't add a binary asset.
 */
export const CHAT_BACKGROUND = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='260' height='260' viewBox='0 0 260 260'%3E%3Cg fill='none' stroke='%23000' stroke-opacity='0.045' stroke-width='1.4'%3E%3Cpath d='M32 40c6-8 16-8 22 0M28 62h30M40 22v14'/%3E%3Ccircle cx='96' cy='34' r='9'/%3E%3Cpath d='M150 28l8 14h-16zM190 46c8 0 12-6 12-12M214 24v18M62 108c9 0 15-7 15-15M104 118l10-12 10 12zM168 100h22v18h-22zM222 112a9 9 0 1 0 0-18 9 9 0 0 0 0 18M24 152c10-6 20 2 26-4M74 168v-20M112 158h24M156 172c6-10 18-10 24 0M206 150l12 12M218 150l-12 12M36 214c8-8 18-4 22 2M84 208a8 8 0 1 0 0-16 8 8 0 0 0 0 16M126 222l10-16 10 16zM172 206h24v16h-24zM224 214c0-8-6-12-12-12'/%3E%3C/g%3E%3C/svg%3E")`

export function contactAddress(contact: { phone_number: string | null; wa_username?: string | null }) {
  if (contact.phone_number) return formatPhone(contact.phone_number)
  return contact.wa_username ? `@${contact.wa_username.replace(/^@/, '')}` : 'WhatsApp contact'
}

export function formatPhone(phone: string) {
  const digits = (phone || '').replace(/\D/g, '')
  if (!digits) return phone
  if (digits.length > 10) {
    return `+${digits.slice(0, digits.length - 10)} ${digits.slice(-10, -7)} ${digits.slice(-7, -4)} ${digits.slice(-4)}`
  }
  return `+${digits}`
}

export function conversationTime(value: string | null) {
  if (!value) return ''
  const date = new Date(value)
  if (isToday(date)) return format(date, 'h:mm a')
  if (isYesterday(date)) return 'Yesterday'
  return format(date, 'MM/dd/yyyy')
}

export function dayLabel(value: string) {
  const date = new Date(value)
  if (isToday(date)) return 'TODAY'
  if (isYesterday(date)) return 'YESTERDAY'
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

/** WhatsApp delivery ticks: single → double → blue double. */
export function MessageTicks({ status }: { status: MessageStatus }) {
  if (status === 'failed') return <AlertCircle className="w-3.5 h-3.5 text-red-500" />
  if (status === 'pending') return <Clock className="w-3 h-3 opacity-60" />
  if (status === 'read') return <CheckCheck className="w-4 h-4" style={{ color: WA.tickBlue }} />
  if (status === 'delivered') return <CheckCheck className="w-4 h-4 opacity-60" />
  return <Check className="w-4 h-4 opacity-60" />
}

/** WhatsApp's default contact silhouette. */
export function Avatar({ name, phone, size = 49 }: { name?: string | null; phone: string; size?: number }) {
  const label = (name || '').trim() || phone
  const initial = label.replace(/[^\p{L}\p{N}]/gu, '').charAt(0).toUpperCase()

  return (
    <div
      className="flex-shrink-0 rounded-full flex items-center justify-center font-medium overflow-hidden select-none"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.4,
        background: 'var(--wa-avatar-bg)',
        color: 'var(--wa-avatar-fg)',
      }}
    >
      {initial || (
        <svg viewBox="0 0 212 212" width={size} height={size} aria-hidden>
          <path
            fill="var(--wa-avatar-fg)"
            d="M106.251.5C164.653.5 212 47.846 212 106.25S164.653 212 106.25 212 .5 164.654.5 106.25 47.846.5 106.251.5z"
            opacity="0.25"
          />
          <path
            fill="var(--wa-avatar-fg)"
            d="M173.561 171.615c-.601-.915-1.287-1.907-2.065-2.955-.777-1.049-1.645-2.155-2.608-3.299-.964-1.144-2.024-2.326-3.184-3.527-1.741-1.802-3.71-3.646-5.924-5.47-6.642-5.472-15.693-10.727-27.052-14.028 5.246-5.732 8.457-13.362 8.457-21.73 0-17.79-14.485-32.274-32.274-32.274-17.79 0-32.274 14.484-32.274 32.274 0 8.368 3.212 15.998 8.458 21.73-11.36 3.301-20.411 8.556-27.053 14.028-2.213 1.824-4.183 3.668-5.924 5.47-1.16 1.201-2.22 2.383-3.184 3.527-.963 1.144-1.83 2.25-2.608 3.299-.778 1.048-1.464 2.04-2.065 2.955-1.164 1.77-1.98 3.19-2.475 4.12 15.334 15.958 36.888 25.897 60.767 25.897s45.433-9.939 60.767-25.897c-.495-.93-1.311-2.35-2.475-4.12z"
          />
        </svg>
      )}
    </div>
  )
}

/** Inline renderer for the attachment types WhatsApp supports. */
function MediaBody({ message }: { message: Message }) {
  const { message_type: type, media_url: url } = message
  if (!url) return null

  if (type === 'image' || type === 'sticker') {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" className="block">
        <img
          src={url}
          alt={message.content || 'Image attachment'}
          className={cn('rounded-lg max-w-full object-cover', type === 'sticker' ? 'w-32' : 'max-h-80')}
          loading="lazy"
        />
      </a>
    )
  }

  if (type === 'video') {
    return <video src={url} controls className="rounded-lg max-w-full max-h-80" preload="metadata" />
  }

  if (type === 'audio' || type === 'voice') {
    return (
      <div className="flex items-center gap-2 min-w-[220px]">
        <Mic className="w-4 h-4 shrink-0 opacity-70" />
        <audio src={url} controls className="h-8 max-w-full" preload="metadata" />
      </div>
    )
  }

  if (type === 'document') {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-3 rounded-lg px-3 py-2.5 min-w-[220px] transition-opacity hover:opacity-80"
        style={{ background: 'rgba(0,0,0,0.08)' }}
      >
        <FileText className="w-8 h-8 shrink-0 opacity-70" />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium truncate">{message.content || 'Document'}</span>
          <span className="block text-[11px] opacity-70">Tap to open</span>
        </span>
        <Download className="w-4 h-4 shrink-0 opacity-70" />
      </a>
    )
  }

  if (type === 'location') {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-2 text-[13px] underline underline-offset-2"
      >
        <MapPin className="w-4 h-4" /> View location
      </a>
    )
  }

  return null
}

/**
 * A single chat bubble with WhatsApp's asymmetric tail geometry: outgoing
 * bubbles square off the top-right, incoming the top-left.
 */
export function Bubble({ message, dark, quoted, onReply, onReact, onPreview }: {
  message: Message
  dark: boolean
  quoted?: { content: string; sender: Message['sender'] } | null
  onReply?: () => void
  onReact?: (emoji: string) => Promise<void>
  onPreview?: () => void
}) {
  const out = isOutgoing(message.sender)
  const theme = dark ? WA.dark : WA.light
  const hasMedia = Boolean(message.media_url) && message.message_type !== 'text'
  // Documents carry their filename in `content`; showing it twice is noise.
  const showCaption = Boolean(message.content) && message.message_type !== 'document'

  return (
    <div className={cn('flex px-2', out ? 'justify-end' : 'justify-start')}>
      <div
        className="relative max-w-[85%] md:max-w-[65%] rounded-lg px-2 py-1.5 text-[14.2px] leading-[19px] shadow-sm"
        style={{
          background: out ? theme.bubbleOut : theme.bubbleIn,
          color: theme.text,
          borderTopRightRadius: out ? 0 : undefined,
          borderTopLeftRadius: out ? undefined : 0,
        }}
      >
        {message.sender === 'bot' && (
          <div className="flex items-center gap-1 mb-0.5" style={{ color: WA.green }}>
            <Bot className="w-3 h-3" />
            <span className="text-[11px] font-semibold">AI Agent</span>
          </div>
        )}

        {message.reply_to_wa_message_id && (
          <blockquote className="mb-1 border-l-2 border-current pl-2 text-xs opacity-80">
            {quoted?.content || 'Quoted message unavailable'}
          </blockquote>
        )}
        {hasMedia && (
          <div className={cn(showCaption && 'mb-1.5')}>
            <MediaBody message={message} />
            {onPreview && ['image', 'video', 'sticker'].includes(message.message_type) && (
              <button type="button" onClick={onPreview} className="my-1 text-xs underline">Open in gallery</button>
            )}
          </div>
        )}

        {showCaption && (
          <p className="whitespace-pre-wrap break-words pr-[58px]">{message.content}</p>
        )}

        {message.interactive_data?.options.map((option) => (
          <div className="mt-1 rounded border px-2 py-1 text-sm" key={option.id}>{option.title}</div>
        ))}
        {(onReply || onReact || message.reactions?.length) ? (
          <BubbleActions message={message} onReply={onReply} onReact={onReact} />
        ) : null}

        {/* Timestamp + ticks sit inline at the bottom-right, WhatsApp style. */}
        <span
          className="float-right flex items-center gap-1 ml-2 -mt-1 translate-y-1 text-[11px] leading-none"
          style={{ color: theme.textSecondary }}
        >
          {format(new Date(message.timestamp), 'h:mm a')}
          {out && <MessageTicks status={message.status} />}
        </span>

        {message.status === 'failed' && message.error_message && (
          <p className="clear-both pt-1 mt-1 text-[11px] text-red-500 border-t border-red-500/20">
            {message.error_message}
          </p>
        )}
      </div>
    </div>
  )
}

function BubbleActions({ message, onReply, onReact }: {
  message: Message
  onReply?: () => void
  onReact?: (emoji: string) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [reacting, setReacting] = useState(false)
  const own = message.reactions?.find((reaction) => reaction.actor === 'business')?.emoji
  return (
    <div className="flex flex-wrap items-center gap-2 py-1 text-xs">
      {message.reactions?.map((reaction) => <span key={reaction.actor}>{reaction.emoji}</span>)}
      {onReply && <button type="button" onClick={onReply} className="underline">Reply</button>}
      {onReact && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="underline">React</button>}
      {open && onReact && ['??', '??', '??', '??', '??', '??'].map((emoji) => (
        <button type="button" key={emoji} disabled={reacting} aria-pressed={own === emoji}
          aria-label={own === emoji ? `Remove ${emoji} reaction` : `React with ${emoji}`}
          onClick={async () => {
            setReacting(true)
            try { await onReact(own === emoji ? '' : emoji) }
            finally { setReacting(false); setOpen(false) }
          }}>
          {emoji}
        </button>
      ))}
    </div>
  )
}

export function StatusPill({ status }: { status: 'disconnected' | 'connected' | 'error' }) {
  const variants = {
    connected: { label: 'Connected', dot: 'bg-emerald-500', text: 'text-emerald-700 dark:text-emerald-400', pill: 'bg-emerald-500/10 border-emerald-500/20' },
    error: { label: 'Error', dot: 'bg-destructive', text: 'text-destructive', pill: 'bg-destructive/10 border-destructive/20' },
    disconnected: { label: 'Disconnected', dot: 'bg-muted-foreground', text: 'text-muted-foreground', pill: 'bg-muted border-border' },
  } as const

  const variant = variants[status] ?? variants.disconnected

  return (
    <span className={cn('inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold', variant.pill, variant.text)}>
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
        'relative inline-flex shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none',
        size === 'sm' ? 'h-5 w-9' : 'h-6 w-11',
        disabled && 'opacity-50 cursor-not-allowed'
      )}
      style={{ background: checked ? WA.green : 'rgba(134,150,160,0.5)' }}
    >
      <span
        className={cn(
          'pointer-events-none inline-block transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out',
          size === 'sm' ? 'h-4 w-4' : 'h-5 w-5',
          checked ? (size === 'sm' ? 'translate-x-4' : 'translate-x-5') : 'translate-x-0'
        )}
      />
    </button>
  )
}

export { Play }
