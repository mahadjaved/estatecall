'use client'

import { useRef, useState, useEffect } from 'react'
import { AlertTriangle, BookOpen, Loader2, RotateCcw, Send, Sparkles, UserCog } from 'lucide-react'
import type { PlaygroundTurn, PublicAiConfig } from './ai-types'

interface Props {
  config: PublicAiConfig
}

export default function AiPlayground({ config }: Props) {
  const [turns, setTurns] = useState<PlaygroundTurn[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [autoReplyMode, setAutoReplyMode] = useState(true)
  const [useKb, setUseKb] = useState(config.use_knowledge_base)
  const [modelOverride, setModelOverride] = useState('')
  const [tempOverride, setTempOverride] = useState<number | ''>('')
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [turns, busy])

  const send = async () => {
    const text = input.trim()
    if (!text || busy) return

    const history = turns.filter((t) => !t.meta?.error).map((t) => ({ role: t.role, content: t.content }))
    setTurns((prev) => [...prev, { role: 'user', content: text }])
    setInput('')
    setBusy(true)

    try {
      const res = await fetch('/api/ai/playground', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: history,
          message: text,
          auto_reply_mode: autoReplyMode,
          use_knowledge_base: useKb,
          ...(modelOverride.trim() ? { model: modelOverride.trim() } : {}),
          ...(tempOverride !== '' ? { temperature: tempOverride } : {}),
        }),
      })
      const data = await res.json()

      if (!res.ok) {
        setTurns((prev) => [
          ...prev,
          { role: 'assistant', content: data.error || 'Request failed', meta: { error: true } },
        ])
      } else {
        setTurns((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: data.handoff && !data.reply ? '(handed off to a human — no reply sent)' : data.reply,
            meta: {
              latency_ms: data.latency_ms,
              total_tokens: data.usage?.totalTokens,
              model: data.model,
              handoff: data.handoff,
              sources: data.sources,
            },
          },
        ])
      }
    } catch {
      setTurns((prev) => [...prev, { role: 'assistant', content: 'Network error', meta: { error: true } }])
    }
    setBusy(false)
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 260px', gap: '16px', alignItems: 'start' }}>
      {/* Conversation */}
      <div
        className="card-surface"
        style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 15rem)', minHeight: '420px', overflow: 'hidden' }}
      >
        <div
          style={{
            padding: '12px 16px',
            borderBottom: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Sparkles className="w-4 h-4" style={{ color: 'var(--teal-600)' }} />
            <span className="text-[13.5px] font-semibold" style={{ color: 'var(--text-1)' }}>
              Playground
            </span>
            <span className="text-[11px]" style={{ color: 'var(--text-3)' }}>
              {modelOverride.trim() || config.model}
            </span>
          </div>
          <button
            onClick={() => setTurns([])}
            className="flex items-center gap-1.5 text-[12px] font-medium"
            style={{ border: 'none', background: 'transparent', color: 'var(--text-3)', cursor: 'pointer' }}
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {turns.length === 0 && (
            <div style={{ margin: 'auto', textAlign: 'center', maxWidth: '380px' }}>
              <Sparkles className="w-8 h-8 mx-auto" style={{ color: 'var(--text-4)' }} />
              <p className="text-[13px]" style={{ color: 'var(--text-3)', marginTop: '10px', lineHeight: 1.6 }}>
                Try the assistant exactly as a customer would experience it on WhatsApp — without sending a real
                message. Overrides on the right apply to this session only.
              </p>
            </div>
          )}

          {turns.map((turn, i) => (
            <div key={i} style={{ display: 'flex', justifyContent: turn.role === 'user' ? 'flex-end' : 'flex-start' }}>
              <div style={{ maxWidth: '78%' }}>
                <div
                  style={{
                    padding: '10px 13px',
                    borderRadius: '12px',
                    background: turn.meta?.error
                      ? '#fef2f2'
                      : turn.role === 'user'
                        ? 'var(--teal-600)'
                        : 'var(--bg-raised)',
                    color: turn.meta?.error ? '#991b1b' : turn.role === 'user' ? 'white' : 'var(--text-1)',
                    border: turn.meta?.error ? '1px solid #fecaca' : 'none',
                    fontSize: '13.5px',
                    lineHeight: 1.6,
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                  }}
                >
                  {turn.meta?.error && <AlertTriangle className="w-3.5 h-3.5 inline mr-1.5 -mt-0.5" />}
                  {turn.content}
                </div>

                {turn.role === 'assistant' && !turn.meta?.error && (
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '8px',
                      marginTop: '5px',
                      fontSize: '10.5px',
                      color: 'var(--text-4)',
                    }}
                  >
                    {turn.meta?.latency_ms !== undefined && <span>{turn.meta.latency_ms} ms</span>}
                    {turn.meta?.total_tokens !== undefined && <span>{turn.meta.total_tokens} tokens</span>}
                    {turn.meta?.handoff && (
                      <span style={{ color: '#b45309', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                        <UserCog className="w-3 h-3" /> handoff
                      </span>
                    )}
                    {(turn.meta?.sources || []).map((s) => (
                      <span
                        key={s.id}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', color: 'var(--teal-600)' }}
                        title={`relevance ${s.rank.toFixed(3)}`}
                      >
                        <BookOpen className="w-3 h-3" /> {s.title}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}

          {busy && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-3)' }}>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span className="text-[12.5px]">Thinking…</span>
            </div>
          )}
          <div ref={endRef} />
        </div>

        <div style={{ padding: '12px 16px', borderTop: '1px solid var(--border)', display: 'flex', gap: '10px' }}>
          <textarea
            rows={1}
            className="input-field"
            placeholder="Ask something a customer might ask…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                send()
              }
            }}
            style={{ flex: 1, resize: 'none', fontFamily: 'inherit', maxHeight: '110px' }}
          />
          <button
            onClick={send}
            disabled={!input.trim() || busy}
            style={{
              width: 42,
              height: 42,
              borderRadius: '10px',
              border: 'none',
              background: input.trim() && !busy ? 'var(--teal-600)' : 'var(--border)',
              cursor: input.trim() && !busy ? 'pointer' : 'default',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'white' }} />
            ) : (
              <Send className="w-4 h-4" style={{ color: 'white' }} />
            )}
          </button>
        </div>
      </div>

      {/* Session overrides */}
      <div className="card-surface p-4" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div className="text-[12px] font-bold" style={{ color: 'var(--text-2)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
          Session overrides
        </div>

        <SideToggle
          label="Auto-reply mode"
          hint="Includes the handoff protocol, exactly like WhatsApp."
          value={autoReplyMode}
          onChange={setAutoReplyMode}
        />
        <SideToggle label="Use knowledge base" hint="Retrieve your documents before answering." value={useKb} onChange={setUseKb} />

        <div>
          <label className="text-[11.5px] font-semibold" style={{ color: 'var(--text-2)', display: 'block', marginBottom: '4px' }}>
            Model override
          </label>
          <input
            className="input-field"
            placeholder={config.model}
            value={modelOverride}
            onChange={(e) => setModelOverride(e.target.value)}
          />
        </div>

        <div>
          <label className="text-[11.5px] font-semibold" style={{ color: 'var(--text-2)', display: 'block', marginBottom: '4px' }}>
            Temperature override
          </label>
          <input
            className="input-field"
            type="number"
            min={0}
            max={2}
            step={0.1}
            placeholder={String(config.temperature)}
            value={tempOverride}
            onChange={(e) => setTempOverride(e.target.value === '' ? '' : Number(e.target.value))}
          />
        </div>

        <div className="text-[11px]" style={{ color: 'var(--text-4)', lineHeight: 1.6 }}>
          Overrides are not saved. Change the defaults in Setup.
        </div>
      </div>
    </div>
  )
}

function SideToggle({
  label,
  hint,
  value,
  onChange,
}: {
  label: string
  hint: string
  value: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
      <div style={{ flex: 1 }}>
        <div className="text-[12px] font-semibold" style={{ color: 'var(--text-1)' }}>
          {label}
        </div>
        <div className="text-[10.5px]" style={{ color: 'var(--text-3)', lineHeight: 1.5 }}>
          {hint}
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={value}
        onClick={() => onChange(!value)}
        style={{
          width: 36,
          height: 20,
          borderRadius: 10,
          border: 'none',
          padding: 0,
          background: value ? 'var(--teal-600)' : '#cbd5e1',
          cursor: 'pointer',
          position: 'relative',
          flexShrink: 0,
          marginTop: '2px',
        }}
      >
        <span
          style={{
            position: 'absolute',
            top: 2,
            left: value ? 18 : 2,
            width: 16,
            height: 16,
            borderRadius: '50%',
            background: 'white',
            transition: 'left 0.2s',
          }}
        />
      </button>
    </div>
  )
}
