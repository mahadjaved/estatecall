'use client'

import { useCallback, useEffect, useState } from 'react'
import { format } from 'date-fns'
import { BookOpen, Check, Loader2, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import type { KnowledgeDoc } from './ai-types'

export default function AiKnowledge() {
  const [docs, setDocs] = useState<KnowledgeDoc[]>([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<KnowledgeDoc | null>(null)
  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [saving, setSaving] = useState(false)

  const [probe, setProbe] = useState('')
  const [hits, setHits] = useState<Array<{ id: string; title: string; content: string; rank: number }> | null>(null)
  const [probing, setProbing] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/ai/knowledge')
      if (res.ok) setDocs((await res.json()).documents || [])
    } catch {
      /* keep previous list */
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const openNew = () => {
    setEditing(null)
    setCreating(true)
    setTitle('')
    setContent('')
  }

  const openEdit = (doc: KnowledgeDoc) => {
    setCreating(false)
    setEditing(doc)
    setTitle(doc.title)
    setContent(doc.content)
  }

  const close = () => {
    setCreating(false)
    setEditing(null)
    setTitle('')
    setContent('')
  }

  const save = async () => {
    if (!title.trim() || !content.trim()) {
      addToast({ title: 'Title and content are required', type: 'error', variant: 'compact' })
      return
    }
    setSaving(true)
    try {
      const res = editing
        ? await fetch(`/api/ai/knowledge/${editing.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title, content }),
          })
        : await fetch('/api/ai/knowledge', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title, content }),
          })
      const data = await res.json()
      if (!res.ok) addToast({ title: data.error || 'Failed to save', type: 'error', variant: 'compact' })
      else {
        addToast({ title: editing ? 'Document updated' : 'Document added', type: 'success', variant: 'compact' })
        close()
        load()
      }
    } catch {
      addToast({ title: 'Network error', type: 'error', variant: 'compact' })
    }
    setSaving(false)
  }

  const remove = async (doc: KnowledgeDoc) => {
    setDocs((prev) => prev.filter((d) => d.id !== doc.id))
    await fetch(`/api/ai/knowledge/${doc.id}`, { method: 'DELETE' })
  }

  const runProbe = async () => {
    if (!probe.trim()) return
    setProbing(true)
    setHits(null)
    try {
      const res = await fetch('/api/ai/knowledge?probe=1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: probe }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok) setHits(data.hits || [])
      else addToast({ title: data.error || 'Retrieval test failed', type: 'error', variant: 'compact' })
    } catch {
      addToast({ title: 'Retrieval test failed', description: 'Could not reach the server.', type: 'error', variant: 'compact' })
    }
    setProbing(false)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '860px' }}>
      {/* Retrieval preview */}
      <div className="card-surface p-5">
        <div className="text-[14px] font-semibold" style={{ color: 'var(--text-1)', marginBottom: '4px' }}>
          Test retrieval
        </div>
        <div className="text-[12px]" style={{ color: 'var(--text-3)', marginBottom: '12px' }}>
          Ask a question the way a customer would, and see exactly which excerpts the assistant would use.
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <input
            className="input-field"
            placeholder="e.g. what are your viewing hours?"
            value={probe}
            onChange={(e) => setProbe(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && runProbe()}
            style={{ flex: 1 }}
          />
          <button
            onClick={runProbe}
            disabled={probing || !probe.trim()}
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-[13px] font-semibold text-white disabled:opacity-60"
            style={{ background: 'var(--teal-600)', border: 'none', cursor: 'pointer' }}
          >
            {probing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            Search
          </button>
        </div>

        {hits && (
          <div style={{ marginTop: '12px' }}>
            {hits.length === 0 ? (
              <div className="text-[12.5px]" style={{ color: '#b45309' }}>
                No matches — the assistant would answer without knowledge grounding. Consider adding a document that
                covers this question.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {hits.map((h) => (
                  <div
                    key={h.id}
                    style={{ padding: '10px 12px', borderRadius: '8px', background: 'var(--bg-raised)', border: '1px solid var(--border)' }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px' }}>
                      <span className="text-[12.5px] font-semibold" style={{ color: 'var(--text-1)' }}>
                        {h.title}
                      </span>
                      <span className="text-[10.5px]" style={{ color: 'var(--text-4)' }}>
                        relevance {h.rank.toFixed(3)}
                      </span>
                    </div>
                    <div className="text-[12px]" style={{ color: 'var(--text-3)', marginTop: '4px', lineHeight: 1.5 }}>
                      {h.content.slice(0, 220)}
                      {h.content.length > 220 ? '…' : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Documents */}
      <div className="card-surface p-5">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
          <div>
            <div className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>
              Documents
            </div>
            <div className="text-[12px]" style={{ color: 'var(--text-3)' }}>
              FAQs, policies, neighbourhood guides — anything the assistant should know.
            </div>
          </div>
          <button
            onClick={openNew}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-[12.5px] font-semibold text-white"
            style={{ background: 'var(--teal-600)', border: 'none', cursor: 'pointer' }}
          >
            <Plus className="w-4 h-4" /> Add document
          </button>
        </div>

        {(creating || editing) && (
          <div
            style={{
              border: '1px solid var(--border)',
              borderRadius: '10px',
              padding: '14px',
              marginBottom: '14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              background: 'var(--bg-raised)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="text-[13px] font-semibold" style={{ color: 'var(--text-1)' }}>
                {editing ? 'Edit document' : 'New document'}
              </span>
              <button onClick={close} style={{ border: 'none', background: 'transparent', cursor: 'pointer' }}>
                <X className="w-4 h-4" style={{ color: 'var(--text-3)' }} />
              </button>
            </div>
            <input className="input-field" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
            <textarea
              className="input-field"
              rows={8}
              placeholder="Paste the content. It is chunked and indexed automatically."
              value={content}
              onChange={(e) => setContent(e.target.value)}
              style={{ resize: 'vertical', fontFamily: 'inherit' }}
            />
            <button
              onClick={save}
              disabled={saving}
              className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-[13px] font-semibold text-white disabled:opacity-60"
              style={{ background: 'var(--teal-600)', border: 'none', cursor: 'pointer', alignSelf: 'flex-start' }}
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              {editing ? 'Update' : 'Add'} document
            </button>
          </div>
        )}

        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '30px' }}>
            <Loader2 className="w-5 h-5 animate-spin" style={{ color: 'var(--text-3)' }} />
          </div>
        ) : docs.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '36px 20px' }}>
            <BookOpen className="w-9 h-9 mx-auto" style={{ color: 'var(--text-4)' }} />
            <p className="text-[13px]" style={{ color: 'var(--text-3)', marginTop: '10px', lineHeight: 1.6 }}>
              No documents yet. Add your FAQs or policies so the assistant answers from your own content instead of
              guessing.
            </p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {docs.map((doc) => (
              <div
                key={doc.id}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '12px',
                  padding: '12px 14px',
                  borderRadius: '10px',
                  border: '1px solid var(--border)',
                }}
              >
                <BookOpen className="w-4 h-4 shrink-0" style={{ color: 'var(--teal-600)', marginTop: '2px' }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="text-[13px] font-semibold" style={{ color: 'var(--text-1)' }}>
                    {doc.title}
                  </div>
                  <div
                    className="text-[12px]"
                    style={{
                      color: 'var(--text-3)',
                      marginTop: '3px',
                      lineHeight: 1.5,
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                    }}
                  >
                    {doc.content}
                  </div>
                  <div className="text-[10.5px]" style={{ color: 'var(--text-4)', marginTop: '5px' }}>
                    {doc.chunk_count} chunk{doc.chunk_count === 1 ? '' : 's'} · updated{' '}
                    {format(new Date(doc.updated_at), 'MMM d, yyyy')}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>
                  <IconBtn onClick={() => openEdit(doc)} label="Edit">
                    <Pencil className="w-3.5 h-3.5" style={{ color: 'var(--text-3)' }} />
                  </IconBtn>
                  <IconBtn onClick={() => remove(doc)} label="Delete">
                    <Trash2 className="w-3.5 h-3.5" style={{ color: '#dc2626' }} />
                  </IconBtn>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function IconBtn({ children, onClick, label }: { children: React.ReactNode; onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      style={{
        width: 30,
        height: 30,
        borderRadius: '7px',
        border: '1px solid var(--border)',
        background: 'var(--bg-surface)',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {children}
    </button>
  )
}
