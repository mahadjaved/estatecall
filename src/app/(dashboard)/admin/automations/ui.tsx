'use client'

import {
  Bell,
  Bot,
  BotOff,
  CalendarCheck,
  Flame,
  FileText,
  GitBranch,
  Hourglass,
  Inbox,
  List,
  MessageCircle,
  MessageSquare,
  Moon,
  PencilLine,
  Search,
  Sparkles,
  Tag,
  Tags,
  TrendingUp,
  UserCheck,
  UserPlus,
  Webhook,
  Zap,
} from 'lucide-react'

/** Icon names used by lib/automations/meta.ts, resolved for the client. */
const ICONS: Record<string, React.ElementType> = {
  Bell,
  Bot,
  BotOff,
  CalendarCheck,
  Flame,
  FileText,
  GitBranch,
  Hourglass,
  Inbox,
  List,
  MessageCircle,
  MessageSquare,
  Moon,
  PencilLine,
  Search,
  Sparkles,
  Tag,
  TagIcon: Tags,
  TrendingUp,
  UserCheck,
  UserPlus,
  Webhook,
  Zap,
}

export function MetaIcon({ name, className }: { name: string; className?: string }) {
  const Icon = ICONS[name] || Zap
  return <Icon className={className || 'w-4 h-4'} />
}

/** Pill toggle in the platform's indigo, matching the rest of the dashboard. */
export function Toggle({
  checked,
  onChange,
  disabled,
  size = 'md',
  label,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
  size?: 'sm' | 'md'
  label?: string
}) {
  const w = size === 'sm' ? 34 : 42
  const h = size === 'sm' ? 19 : 23
  const knob = h - 4

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      style={{
        width: w,
        height: h,
        borderRadius: h / 2,
        border: 'none',
        padding: 0,
        flexShrink: 0,
        position: 'relative',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.5 : 1,
        background: checked ? 'var(--teal-600)' : '#cbd5e1',
        transition: 'background 0.18s ease',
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
          background: '#fff',
          boxShadow: '0 1px 3px rgba(15,23,42,0.28)',
          transition: 'left 0.18s ease',
        }}
      />
    </button>
  )
}

export function StatusPill({ active }: { active: boolean }) {
  return (
    <span
      className="badge"
      style={{
        background: active ? '#eef2ff' : 'var(--bg-subtle)',
        borderColor: active ? 'var(--teal-200)' : 'var(--border)',
        color: active ? 'var(--teal-700)' : 'var(--text-3)',
      }}
    >
      <span
        className="status-dot"
        style={{ background: active ? 'var(--teal-600)' : 'var(--text-4)' }}
      />
      {active ? 'Live' : 'Paused'}
    </span>
  )
}

export function RunStatusPill({ status }: { status: string }) {
  const map: Record<string, { bg: string; fg: string; border: string; label: string }> = {
    success: { bg: '#dcfce7', fg: '#15803d', border: '#bbf7d0', label: 'Success' },
    partial: { bg: '#fef3c7', fg: '#92400e', border: '#fde68a', label: 'Waiting' },
    failed: { bg: '#fee2e2', fg: '#b91c1c', border: '#fecaca', label: 'Failed' },
  }
  const s = map[status] || map.success
  return (
    <span className="badge" style={{ background: s.bg, color: s.fg, borderColor: s.border }}>
      {s.label}
    </span>
  )
}

export function FieldLabel({ children, hint }: { children: React.ReactNode; hint?: string }) {
  return (
    <div style={{ marginBottom: '5px' }}>
      <label className="text-[12px] font-semibold" style={{ color: 'var(--text-2)' }}>
        {children}
      </label>
      {hint && (
        <div className="text-[11px]" style={{ color: 'var(--text-3)', marginTop: '2px', lineHeight: 1.5 }}>
          {hint}
        </div>
      )}
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode
  title: string
  description: string
  action?: React.ReactNode
}) {
  return (
    <div
      className="card-surface"
      style={{
        padding: '48px 24px',
        textAlign: 'center',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '10px',
      }}
    >
      <div
        style={{
          width: 46,
          height: 46,
          borderRadius: '12px',
          background: 'var(--teal-50)',
          color: 'var(--teal-600)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {icon || <Zap className="w-5 h-5" />}
      </div>
      <div className="text-[15px] font-bold" style={{ color: 'var(--text-1)' }}>
        {title}
      </div>
      <div className="text-[13px]" style={{ color: 'var(--text-3)', maxWidth: '420px', lineHeight: 1.6 }}>
        {description}
      </div>
      {action && <div style={{ marginTop: '6px' }}>{action}</div>}
    </div>
  )
}
