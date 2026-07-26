'use client'

import { Bot, Check, CheckCheck, Clock, AlertCircle, FileText, Image as ImageIcon, MapPin, Mic, Video } from 'lucide-react'
import { format, isToday, isYesterday } from 'date-fns'
import type { Message, MessageStatus } from './types'

export const WA = {
  green: '#00a884',
  greenDark: '#008069',
  bubbleOut: '#d9fdd3',
  bubbleIn: '#ffffff',
  panel: '#f0f2f5',
  border: '#e9edef',
  textPrimary: '#111b21',
  textSecondary: '#667781',
  icon: '#54656f',
  chatBg: '#efeae2',
}

export const CHAT_BACKGROUND = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='60' height='60'%3E%3Cg fill-rule='evenodd'%3E%3Cg fill='%23a89f92' fill-opacity='0.18'%3E%3Cpath d='m36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm-15 21v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4z'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E")`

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
  return format(date, 'dd/MM/yyyy')
}

export function dayLabel(value: string) {
  const date = new Date(value)
  if (isToday(date)) return 'TODAY'
  if (isYesterday(date)) return 'YESTERDAY'
  return format(date, 'MMMM d, yyyy').toUpperCase()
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
  if (status === 'failed') return <AlertCircle className="w-3.5 h-3.5" style={{ color: '#ef4444' }} />
  if (status === 'pending') return <Clock className="w-3 h-3" style={{ color: '#8696a0' }} />
  if (status === 'read') return <CheckCheck className="w-4 h-4" style={{ color: '#53bdeb' }} />
  if (status === 'delivered') return <CheckCheck className="w-4 h-4" style={{ color: '#8696a0' }} />
  return <Check className="w-4 h-4" style={{ color: '#8696a0' }} />
}

export function MessageTypeIcon({ type }: { type: string }) {
  const props = { className: 'w-3.5 h-3.5', style: { color: WA.textSecondary } }
  if (type === 'image' || type === 'sticker') return <ImageIcon {...props} />
  if (type === 'video') return <Video {...props} />
  if (type === 'audio') return <Mic {...props} />
  if (type === 'document') return <FileText {...props} />
  if (type === 'location') return <MapPin {...props} />
  return null
}

export function Avatar({ name, phone, size = 49 }: { name?: string | null; phone: string; size?: number }) {
  const label = (name || '').trim() || phone
  const initial = label.replace(/[^\p{L}\p{N}]/gu, '').charAt(0).toUpperCase() || '#'
  let hash = 0
  for (let i = 0; i < phone.length; i += 1) hash = (hash * 31 + phone.charCodeAt(i)) % 360

  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        flexShrink: 0,
        background: `linear-gradient(135deg, hsl(${hash}, 45%, 62%), hsl(${(hash + 40) % 360}, 45%, 52%))`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: size * 0.4,
        fontWeight: 500,
        color: 'white',
        userSelect: 'none',
      }}
    >
      {initial}
    </div>
  )
}

export function Bubble({ message }: { message: Message }) {
  const out = isOutgoing(message.sender)
  const isMedia = message.message_type !== 'text' && message.message_type !== 'template'

  return (
    <div style={{ display: 'flex', justifyContent: out ? 'flex-end' : 'flex-start', padding: '1px 0' }}>
      <div
        style={{
          maxWidth: 'min(65%, 520px)',
          position: 'relative',
          background: out ? WA.bubbleOut : WA.bubbleIn,
          borderRadius: '7.5px',
          padding: '6px 9px 8px',
          boxShadow: '0 1px 0.5px rgba(11,20,26,0.13)',
        }}
      >
        {message.sender === 'bot' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '2px' }}>
            <Bot className="w-3 h-3" style={{ color: WA.greenDark }} />
            <span style={{ fontSize: '11.5px', fontWeight: 600, color: WA.greenDark }}>AI Assistant</span>
          </div>
        )}
        {message.sender === 'agent' && (
          <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#7f66ff', marginBottom: '2px' }}>You</div>
        )}

        {message.media_url && (message.message_type === 'image' || message.message_type === 'sticker') && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={message.media_url}
            alt={message.content || 'attachment'}
            style={{ maxWidth: '100%', borderRadius: '6px', marginBottom: '4px', display: 'block' }}
          />
        )}

        <div style={{ display: 'flex', alignItems: 'flex-end', gap: '8px', flexWrap: 'wrap' }}>
          <span
            style={{
              fontSize: '14.2px',
              lineHeight: '19px',
              color: WA.textPrimary,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
            }}
          >
            {isMedia && <MessageTypeIcon type={message.message_type} />}
            {message.content || <em style={{ color: WA.textSecondary }}>No content</em>}
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '3px', marginLeft: 'auto', paddingTop: '2px' }}>
            <span style={{ fontSize: '11px', color: 'rgba(17,27,33,0.5)', whiteSpace: 'nowrap' }}>
              {format(new Date(message.timestamp), 'h:mm a')}
            </span>
            {out && <MessageTicks status={message.status} />}
          </span>
        </div>

        {message.status === 'failed' && message.error_message && (
          <div style={{ fontSize: '11px', color: '#b91c1c', marginTop: '4px', lineHeight: 1.4 }}>
            Not delivered: {message.error_message}
          </div>
        )}
      </div>
    </div>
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
  const w = size === 'sm' ? 36 : 44
  const h = size === 'sm' ? 20 : 24
  const knob = h - 4

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      style={{
        width: w,
        height: h,
        borderRadius: h / 2,
        border: 'none',
        padding: 0,
        background: checked ? WA.green : '#cbd5e1',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.6 : 1,
        position: 'relative',
        transition: 'background 0.2s',
        flexShrink: 0,
      }}
    >
      <span
        style={{
          position: 'absolute',
          top: 2,
          left: checked ? w - knob - 2 : 2,
          width: knob,
          height: knob,
          borderRadius: '50%',
          background: 'white',
          transition: 'left 0.2s',
          boxShadow: '0 1px 3px rgba(0,0,0,0.25)',
        }}
      />
    </button>
  )
}

export function StatusPill({ status }: { status: 'connected' | 'disconnected' | 'error' }) {
  const map = {
    connected: { bg: '#dcfce7', fg: '#15803d', label: 'Connected' },
    disconnected: { bg: '#f1f5f9', fg: '#64748b', label: 'Not connected' },
    error: { bg: '#fee2e2', fg: '#b91c1c', label: 'Connection error' },
  }[status]

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        padding: '3px 10px',
        borderRadius: '999px',
        background: map.bg,
        color: map.fg,
        fontSize: '12px',
        fontWeight: 600,
      }}
    >
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: map.fg }} />
      {map.label}
    </span>
  )
}
