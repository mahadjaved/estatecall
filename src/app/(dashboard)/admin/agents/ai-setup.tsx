'use client'

import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  Sparkles,
  XCircle,
} from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import type { AiProviderMeta, PublicAiConfig } from './ai-types'

interface Props {
  config: PublicAiConfig
  providers: Record<string, AiProviderMeta>
  onSaved: (config: PublicAiConfig) => void
}

interface Check {
  name: string
  ok: boolean
  detail: string
}

export default function AiSetup({ config, providers, onSaved }: Props) {
  const [provider, setProvider] = useState(config.provider)
  const [model, setModel] = useState(config.model)
  const [apiKey, setApiKey] = useState('')
  const [systemPrompt, setSystemPrompt] = useState(config.system_prompt || '')
  const [temperature, setTemperature] = useState(config.temperature)
  const [maxReplies, setMaxReplies] = useState(config.auto_reply_max_per_conversation)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [checks, setChecks] = useState<Check[] | null>(null)

  const meta = providers[provider]

  // Switching provider resets the model to that provider's default.
  useEffect(() => {
    if (provider !== config.provider) setModel(providers[provider]?.defaultModel || '')
    else setModel(config.model)
  }, [provider, config.provider, config.model, providers])

  const patch = async (body: Record<string, unknown>, quiet = false) => {
    const res = await fetch('/api/ai/config', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = await res.json()
    if (!res.ok) {
      addToast({ title: data.error || 'Failed to save', type: 'error', variant: 'compact' })
      return null
    }
    onSaved(data.config as PublicAiConfig)
    if (!quiet) addToast({ title: 'AI settings saved', type: 'success', variant: 'compact' })
    return data.config as PublicAiConfig
  }

  const save = async () => {
    setSaving(true)
    const body: Record<string, unknown> = {
      provider,
      model,
      system_prompt: systemPrompt,
      temperature,
      auto_reply_max_per_conversation: maxReplies,
    }
    if (apiKey.trim()) body.api_key = apiKey.trim()
    const updated = await patch(body)
    if (updated) setApiKey('')
    setSaving(false)
  }

  const runTest = async () => {
    setTesting(true)
    setChecks(null)
    try {
      const res = await fetch('/api/ai/test', { method: 'POST' })
      const data = await res.json()
      setChecks(data.checks || [])
    } catch {
      addToast({ title: 'Could not reach the server', type: 'error', variant: 'compact' })
    }
    setTesting(false)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '760px' }}>
      {/* Master switch */}
      <div className="card-surface p-5">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '20px' }}>
          <div>
            <div className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>
              AI assistant
            </div>
            <div className="text-[12px]" style={{ color: 'var(--text-3)', marginTop: '2px' }}>
              Master switch. When off, the assistant never replies anywhere.
            </div>
          </div>
          <Toggle value={config.is_active} onChange={(v) => patch({ is_active: v }, true)} />
        </div>

        <div style={{ height: '1px', background: 'var(--border)', margin: '16px 0' }} />

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '20px' }}>
          <div>
            <div className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>
              WhatsApp auto-reply
            </div>
            <div className="text-[12px]" style={{ color: 'var(--text-3)', marginTop: '2px' }}>
              Answer inbound WhatsApp messages automatically.
            </div>
          </div>
          <Toggle value={config.auto_reply_enabled} onChange={(v) => patch({ auto_reply_enabled: v }, true)} />
        </div>

        <div style={{ height: '1px', background: 'var(--border)', margin: '16px 0' }} />

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '20px' }}>
          <div>
            <div className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>
              Use knowledge base
            </div>
            <div className="text-[12px]" style={{ color: 'var(--text-3)', marginTop: '2px' }}>
              Ground answers in your own documents before replying.
            </div>
          </div>
          <Toggle value={config.use_knowledge_base} onChange={(v) => patch({ use_knowledge_base: v }, true)} />
        </div>
      </div>

      {/* Provider + credentials */}
      <div className="card-surface p-5">
        <div className="text-[14px] font-semibold" style={{ color: 'var(--text-1)', marginBottom: '4px' }}>
          Provider &amp; credentials
        </div>
        <div className="text-[12px]" style={{ color: 'var(--text-3)', marginBottom: '16px' }}>
          Bring your own key. It is stored server-side and never sent back to the browser.
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div>
            <Label>Provider</Label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
              {Object.values(providers).map((p) => (
                <button
                  key={p.id}
                  onClick={() => setProvider(p.id)}
                  style={{
                    padding: '12px 10px',
                    borderRadius: '10px',
                    border: `1.5px solid ${provider === p.id ? 'var(--teal-500)' : 'var(--border)'}`,
                    background: provider === p.id ? 'var(--teal-50, #f0fdf9)' : 'var(--bg-surface)',
                    cursor: 'pointer',
                    textAlign: 'center',
                  }}
                >
                  <div className="text-[12.5px] font-semibold" style={{ color: 'var(--text-1)' }}>
                    {p.label}
                  </div>
                  <div className="text-[10.5px]" style={{ color: 'var(--text-3)', marginTop: '2px' }}>
                    {p.defaultModel}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <Label>Model</Label>
            <input className="input-field" value={model} onChange={(e) => setModel(e.target.value)} list="ai-models" />
            <datalist id="ai-models">
              {(meta?.models || []).map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
            <Hint>Editable — model IDs change often, so this is not a fixed list.</Hint>
          </div>

          <div>
            <Label>API key</Label>
            <input
              className="input-field"
              type="password"
              autoComplete="new-password"
              placeholder={config.has_api_key ? '•••••••••• (unchanged)' : meta?.keyPlaceholder}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
            />
            <Hint>
              {config.has_api_key ? (
                <>
                  A key is saved ({config.api_key_preview})
                  {config.using_env_key && ' from your environment variables'}. Leave blank to keep it.
                </>
              ) : (
                <>
                  Get one from{' '}
                  <a
                    href={meta?.keyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: 'var(--teal-600)', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                  >
                    {meta?.docsLabel} <ExternalLink className="w-3 h-3" />
                  </a>
                </>
              )}
            </Hint>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <div>
              <Label>Temperature: {temperature.toFixed(1)}</Label>
              <input
                type="range"
                min={0}
                max={2}
                step={0.1}
                value={temperature}
                onChange={(e) => setTemperature(Number(e.target.value))}
                style={{ width: '100%', accentColor: 'var(--teal-600)' }}
              />
              <Hint>Lower is more factual, higher is more creative.</Hint>
            </div>
            <div>
              <Label>Max AI replies per conversation</Label>
              <input
                className="input-field"
                type="number"
                min={1}
                max={50}
                value={maxReplies}
                onChange={(e) => setMaxReplies(Number(e.target.value))}
              />
              <Hint>After this many, the thread is handed to a human.</Hint>
            </div>
          </div>

          <div>
            <Label>System prompt</Label>
            <textarea
              className="input-field"
              rows={6}
              placeholder="Describe your business, tone of voice, and anything the assistant must always or never say."
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              style={{ resize: 'vertical', fontFamily: 'inherit' }}
            />
          </div>

          <div style={{ display: 'flex', gap: '10px' }}>
            <button
              onClick={save}
              disabled={saving}
              className="flex items-center gap-2 px-5 py-2.5 rounded-lg text-[13px] font-semibold text-white disabled:opacity-60"
              style={{ background: 'var(--teal-600)', border: 'none', cursor: saving ? 'wait' : 'pointer' }}
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              Save settings
            </button>
            <button
              onClick={runTest}
              disabled={testing}
              className="flex items-center gap-2 px-5 py-2.5 rounded-lg text-[13px] font-semibold border"
              style={{ borderColor: 'var(--border)', color: 'var(--text-2)', background: 'var(--bg-surface)', cursor: testing ? 'wait' : 'pointer' }}
            >
              {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
              Test connection
            </button>
          </div>

          {checks && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '4px' }}>
              {checks.map((c) => (
                <div key={c.name} style={{ display: 'flex', gap: '9px', alignItems: 'flex-start' }}>
                  {c.ok ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: '#16a34a', marginTop: '1px' }} />
                  ) : (
                    <XCircle className="w-4 h-4 shrink-0" style={{ color: '#dc2626', marginTop: '1px' }} />
                  )}
                  <div>
                    <div className="text-[12.5px] font-semibold" style={{ color: 'var(--text-1)' }}>
                      {c.name}
                    </div>
                    <div className="text-[12px]" style={{ color: 'var(--text-3)', lineHeight: 1.5, wordBreak: 'break-word' }}>
                      {c.detail}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {!config.has_api_key && (
        <div
          style={{
            display: 'flex',
            gap: '10px',
            padding: '14px',
            borderRadius: '12px',
            background: '#fffbeb',
            border: '1px solid #fde68a',
          }}
        >
          <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: '#b45309', marginTop: '1px' }} />
          <div className="text-[12.5px]" style={{ color: '#92400e', lineHeight: 1.6 }}>
            <strong>No API key yet.</strong> Add a {meta?.label} key above to enable the assistant. Until then the
            WhatsApp bot falls back to your <code>GOOGLE_AI_API_KEY</code> environment variable if one is set.
          </div>
        </div>
      )}

      <div className="card-surface p-5" style={{ display: 'flex', gap: '10px' }}>
        <Sparkles className="w-4 h-4 shrink-0" style={{ color: 'var(--teal-600)', marginTop: '2px' }} />
        <div className="text-[12.5px]" style={{ color: 'var(--text-3)', lineHeight: 1.7 }}>
          The assistant answers on WhatsApp using your listings, this system prompt and your knowledge base. It hands a
          conversation to a human when it is unsure, when the customer asks, or once the reply cap is reached — you can
          always take over from the WhatsApp inbox.
        </div>
      </div>
    </div>
  )
}

function Label({ children }: { children: React.ReactNode }) {
  return (
    <label className="text-[12px] font-semibold" style={{ color: 'var(--text-2)', display: 'block', marginBottom: '5px' }}>
      {children}
    </label>
  )
}

function Hint({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-[11px]" style={{ color: 'var(--text-3)', marginTop: '5px', lineHeight: 1.5 }}>
      {children}
    </div>
  )
}

function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      onClick={() => onChange(!value)}
      style={{
        width: 44,
        height: 24,
        borderRadius: 12,
        border: 'none',
        padding: 0,
        background: value ? 'var(--teal-600)' : '#cbd5e1',
        cursor: 'pointer',
        position: 'relative',
        transition: 'background 0.2s',
        flexShrink: 0,
      }}
    >
      <span
        style={{
          position: 'absolute',
          top: 2,
          left: value ? 22 : 2,
          width: 20,
          height: 20,
          borderRadius: '50%',
          background: 'white',
          transition: 'left 0.2s',
          boxShadow: '0 1px 3px rgba(0,0,0,0.25)',
        }}
      />
    </button>
  )
}
