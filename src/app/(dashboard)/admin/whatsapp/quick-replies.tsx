'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Plus, Trash2, Zap } from 'lucide-react'
import { WA } from './ui'
import type { QuickReply } from './types'

/**
 * Quick-reply picker.
 *
 * Opens from the composer's lightning button, or automatically when the agent
 * types "/" at the start of the message. Arrow keys + Enter select.
 */
export default function QuickReplyPicker({
  open,
  filter,
  onSelect,
  onClose,
}: {
  open: boolean
  filter: string
  onSelect: (body: string) => void
  onClose: () => void
}) {
  const [replies, setReplies] = useState<QuickReply[]>([])
  const [loading, setLoading] = useState(false)
  const [managing, setManaging] = useState(false)
  const [shortcut, setShortcut] = useState('')
  const [body, setBody] = useState('')
  const [cursor, setCursor] = useState(0)
  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    setLoading(true)
    fetch('/api/crm/quick-replies')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setReplies(d?.quick_replies || []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [open])

  const shown = useMemo(() => {
    const q = filter.replace(/^\//, '').toLowerCase()
    if (!q) return replies
    return replies.filter((r) => r.shortcut.toLowerCase().includes(q) || r.body.toLowerCase().includes(q))
  }, [replies, filter])

  useEffect(() => setCursor(0), [filter, open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (managing || shown.length === 0) return
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setCursor((c) => (c + 1) % shown.length)
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setCursor((c) => (c - 1 + shown.length) % shown.length)
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && shown[cursor])) {
        e.preventDefault()
        onSelect(shown[cursor].body)
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [open, shown, cursor, managing, onSelect, onClose])

  useEffect(() => {
    if (!open) return
    const onClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [open, onClose])

  const create = async () => {
    const s = shortcut.trim().replace(/^\/+/, '')
    const b = body.trim()
    if (!s || !b) return
    const res = await fetch('/api/crm/quick-replies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shortcut: s, body: b }),
    })
    if (res.ok) {
      const { quick_reply } = await res.json()
      setReplies((prev) => [...prev.filter((r) => r.id !== quick_reply.id), quick_reply].sort((a, b2) => a.shortcut.localeCompare(b2.shortcut)))
      setShortcut('')
      setBody('')
      setManaging(false)
    }
  }

  const remove = async (id: string) => {
    setReplies((prev) => prev.filter((r) => r.id !== id))
    await fetch(`/api/crm/quick-replies?id=${id}`, { method: 'DELETE' })
  }

  if (!open) return null

  return (
    <div
      ref={boxRef}
      style={{
        position: 'absolute',
        bottom: 'calc(100% + 8px)',
        left: 0,
        right: 0,
        maxWidth: '520px',
        background: 'white',
        border: `1px solid ${WA.border}`,
        borderRadius: '10px',
        boxShadow: '0 8px 24px rgba(11,20,26,0.18)',
        overflow: 'hidden',
        zIndex: 50,
      }}
    >
      <div
        style={{
          padding: '8px 12px',
          background: WA.panel,
          borderBottom: `1px solid ${WA.border}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700, color: WA.textPrimary }}>
          <Zap className="w-3.5 h-3.5" style={{ color: WA.green }} /> Quick replies
        </span>
        <button
          onClick={() => setManaging((v) => !v)}
          style={{
            border: 'none',
            background: 'transparent',
            cursor: 'pointer',
            fontSize: '11.5px',
            fontWeight: 600,
            color: WA.green,
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
          }}
        >
          <Plus className="w-3.5 h-3.5" /> {managing ? 'Cancel' : 'New'}
        </button>
      </div>

      {managing && (
        <div style={{ padding: '10px 12px', borderBottom: `1px solid ${WA.border}`, display: 'flex', flexDirection: 'column', gap: '7px' }}>
          <input
            placeholder="Shortcut, e.g. greeting"
            value={shortcut}
            onChange={(e) => setShortcut(e.target.value)}
            style={{ padding: '7px 10px', borderRadius: '6px', border: `1px solid ${WA.border}`, fontSize: '12.5px', outline: 'none' }}
          />
          <textarea
            rows={3}
            placeholder="Message text"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            style={{
              padding: '7px 10px',
              borderRadius: '6px',
              border: `1px solid ${WA.border}`,
              fontSize: '12.5px',
              fontFamily: 'inherit',
              resize: 'vertical',
              outline: 'none',
            }}
          />
          <button
            onClick={create}
            style={{
              padding: '7px',
              borderRadius: '6px',
              border: 'none',
              background: WA.green,
              color: 'white',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Save quick reply
          </button>
        </div>
      )}

      <div style={{ maxHeight: '260px', overflowY: 'auto' }}>
        {loading ? (
          <div style={{ padding: '20px', display: 'flex', justifyContent: 'center' }}>
            <Loader2 className="w-4 h-4 animate-spin" style={{ color: WA.icon }} />
          </div>
        ) : shown.length === 0 ? (
          <div style={{ padding: '16px', textAlign: 'center', fontSize: '12px', color: WA.textSecondary }}>
            {replies.length === 0 ? 'No quick replies yet. Create one to reuse common answers.' : 'No matches.'}
          </div>
        ) : (
          shown.map((reply, i) => (
            <div
              key={reply.id}
              onMouseEnter={() => setCursor(i)}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '10px',
                padding: '9px 12px',
                background: i === cursor ? '#f0f2f5' : 'white',
                cursor: 'pointer',
                borderBottom: `1px solid ${WA.border}`,
              }}
              onClick={() => onSelect(reply.body)}
            >
              <code
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  color: WA.greenDark,
                  background: '#dcfce7',
                  padding: '2px 6px',
                  borderRadius: '4px',
                  flexShrink: 0,
                }}
              >
                /{reply.shortcut}
              </code>
              <span
                style={{
                  flex: 1,
                  fontSize: '12.5px',
                  color: WA.textPrimary,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                }}
              >
                {reply.body}
              </span>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  remove(reply.id)
                }}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, display: 'flex', flexShrink: 0 }}
                aria-label="Delete quick reply"
              >
                <Trash2 className="w-3.5 h-3.5" style={{ color: '#9ca3af' }} />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
