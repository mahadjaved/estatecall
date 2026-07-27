'use client'

import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { ArrowLeft, Check, Copy, ExternalLink, Loader2, RefreshCw, AlertTriangle, CheckCircle2, XCircle, Bot } from 'lucide-react'
import { StatusPill, Switch, WA } from './ui'
import type { AgentOption, PublicConfig, TestCheck } from './types'

interface Props {
  config: PublicConfig
  onBack: () => void
  onSaved: (config: PublicConfig) => void
}

function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <div>
      <label className="text-[12px] font-semibold" style={{ color: 'var(--text-2)', display: 'block', marginBottom: '4px' }}>
        {label}
      </label>
      {children}
      {hint && (
        <div className="text-[11px]" style={{ color: 'var(--text-3)', marginTop: '4px', lineHeight: 1.5 }}>
          {hint}
        </div>
      )}
    </div>
  )
}

function CopyRow({ value }: { value: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div style={{ display: 'flex', gap: '8px' }}>
      <code
        style={{
          flex: 1,
          padding: '10px 12px',
          borderRadius: '8px',
          background: 'var(--bg-raised)',
          border: '1px solid hsl(var(--divider))',
          fontSize: '12px',
          color: 'var(--text-2)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {value}
      </code>
      <button
        type="button"
        onClick={() => {
          navigator.clipboard.writeText(value)
          setCopied(true)
          setTimeout(() => setCopied(false), 1800)
        }}
        style={{
          padding: '0 14px',
          borderRadius: '8px',
          border: '1px solid hsl(var(--divider))',
          background: copied ? '#dcfce7' : 'var(--bg-raised)',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          fontSize: '12px',
          fontWeight: 600,
          color: copied ? '#15803d' : 'var(--text-2)',
        }}
      >
        {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  )
}

export default function SettingsPanel({ config, onBack, onSaved }: Props) {
  const [phoneNumberId, setPhoneNumberId] = useState(config.phone_number_id || '')
  const [wabaId, setWabaId] = useState(config.waba_id || '')
  const [accessToken, setAccessToken] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [agents, setAgents] = useState<AgentOption[]>([])
  const [aiAgentId, setAiAgentId] = useState<string>(config.ai_agent_id || '')

  const [testing, setTesting] = useState(false)
  const [testTo, setTestTo] = useState('')
  const [checks, setChecks] = useState<TestCheck[] | null>(null)

  useEffect(() => { setAiAgentId(config.ai_agent_id || '') }, [config.ai_agent_id])

  useEffect(() => {
    let cancelled = false
    async function loadAgents() {
      try {
        const res = await fetch('/api/ai/agents')
        if (res.ok) {
          const data = await res.json()
          if (!cancelled) setAgents((data.agents || []) as AgentOption[])
        }
      } catch { /* agents list is optional chrome */ }
    }
    loadAgents()
    return () => { cancelled = true }
  }, [])

  const patch = async (body: Record<string, unknown>) => {
    setError(null)
    const res = await fetch('/api/whatsapp/config', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = await res.json()
    if (!res.ok) {
      setError(data.error || 'Failed to save settings')
      return null
    }
    onSaved(data.config as PublicConfig)
    return data.config as PublicConfig
  }

  const saveCredentials = async () => {
    setSaving(true)
    setSaved(false)
    const body: Record<string, unknown> = {
      phone_number_id: phoneNumberId.trim(),
      waba_id: wabaId.trim(),
    }
    // Only send the token when the user typed a new one.
    if (accessToken.trim()) body.access_token = accessToken.trim()

    const updated = await patch(body)
    if (updated) {
      setAccessToken('')
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
      if (updated.connection_status === 'error' && updated.last_error) setError(updated.last_error)
    }
    setSaving(false)
  }

  const runTest = async () => {
    setTesting(true)
    setChecks(null)
    setError(null)
    try {
      const res = await fetch('/api/whatsapp/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: testTo.trim() }),
      })
      const data = await res.json()
      if (!res.ok) setError(data.error || 'Test failed')
      else setChecks(data.checks as TestCheck[])
      // Refresh status shown at the top.
      const refresh = await fetch('/api/whatsapp/config')
      if (refresh.ok) onSaved((await refresh.json()).config as PublicConfig)
    } catch {
      setError('Could not reach the server')
    }
    setTesting(false)
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      style={{ height: 'calc(100vh - 8rem)', display: 'flex', flexDirection: 'column' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '18px' }}>
        <button
          onClick={onBack}
          className="flex items-center justify-center shrink-0 w-9 h-9 rounded-lg border cursor-pointer"
          style={{ borderColor: 'hsl(var(--divider))', background: 'var(--bg-surface)' }}
        >
          <ArrowLeft className="w-4 h-4" style={{ color: 'var(--text-2)' }} />
        </button>
        <div style={{ flex: 1 }}>
          <h1 className="text-xl font-bold" style={{ color: 'var(--text-1)' }}>
            WhatsApp Settings
          </h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-3)' }}>
            Connect your Meta WhatsApp Business (Cloud API) number
          </p>
        </div>
        <StatusPill status={config.connection_status} />
      </div>

      <div style={{ flex: 1, overflowY: 'auto', paddingRight: '4px' }}>
        <div style={{ maxWidth: '720px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {error && (
            <div
              style={{
                display: 'flex',
                gap: '10px',
                padding: '12px 14px',
                borderRadius: '10px',
                background: '#fef2f2',
                border: '1px solid #fecaca',
              }}
            >
              <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: '#b91c1c', marginTop: '1px' }} />
              <span className="text-[12.5px]" style={{ color: '#991b1b', lineHeight: 1.5 }}>
                {error}
              </span>
            </div>
          )}

          {/* Live status */}
          <div className="card-surface p-5">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px' }}>
              <div>
                <div className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>
                  {config.verified_name || 'WhatsApp Business number'}
                </div>
                <div className="text-[12.5px]" style={{ color: 'var(--text-3)', marginTop: '2px' }}>
                  {config.display_phone_number
                    ? `${config.display_phone_number} · ID ${config.phone_number_id}`
                    : 'No number verified yet'}
                </div>
                {config.last_verified_at && (
                  <div className="text-[11px]" style={{ color: 'var(--text-3)', marginTop: '4px' }}>
                    Last verified {new Date(config.last_verified_at).toLocaleString()}
                  </div>
                )}
                {config.source === 'environment' && (
                  <div className="text-[11px]" style={{ color: '#b45309', marginTop: '4px' }}>
                    Using credentials from environment variables.
                  </div>
                )}
              </div>
              <button
                onClick={runTest}
                disabled={testing}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '9px 14px',
                  borderRadius: '8px',
                  border: 'none',
                  background: WA.green,
                  color: 'white',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: testing ? 'wait' : 'pointer',
                  flexShrink: 0,
                }}
              >
                {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                Test connection
              </button>
            </div>

            {checks && (
              <div style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {checks.map((check) => (
                  <div key={check.name} style={{ display: 'flex', gap: '9px', alignItems: 'flex-start' }}>
                    {check.ok ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: '#16a34a', marginTop: '1px' }} />
                    ) : (
                      <XCircle className="w-4 h-4 shrink-0" style={{ color: '#dc2626', marginTop: '1px' }} />
                    )}
                    <div>
                      <div className="text-[12.5px] font-semibold" style={{ color: 'var(--text-1)' }}>
                        {check.name}
                      </div>
                      <div className="text-[12px]" style={{ color: 'var(--text-3)', lineHeight: 1.5, wordBreak: 'break-word' }}>
                        {check.detail}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div style={{ marginTop: '14px', display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input
                className="input-field"
                placeholder="Send a test message to (e.g. 15551234567)"
                value={testTo}
                onChange={(e) => setTestTo(e.target.value)}
                style={{ flex: 1 }}
              />
            </div>
            <div className="text-[11px]" style={{ color: 'var(--text-3)', marginTop: '6px' }}>
              Optional. The recipient must have messaged you in the last 24 hours, or be a test number added in Meta.
            </div>
          </div>

          {/* Toggles */}
          <div className="card-surface p-5" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '20px' }}>
              <div>
                <div className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>
                  WhatsApp channel
                </div>
                <div className="text-[12px]" style={{ color: 'var(--text-3)' }}>
                  Master switch for receiving and sending messages
                </div>
              </div>
              <Switch checked={config.is_active} onChange={(v) => patch({ is_active: v })} />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '20px' }}>
              <div>
                <div className="text-[14px] font-semibold" style={{ color: 'var(--text-1)' }}>
                  AI chatbot auto-reply
                </div>
                <div className="text-[12px]" style={{ color: 'var(--text-3)' }}>
                  The AI assistant answers incoming WhatsApp messages automatically, using your live listings.
                  You can still pause it per conversation.
                </div>
              </div>
              <Switch checked={config.auto_reply} onChange={(v) => patch({ auto_reply: v })} />
            </div>

            <div style={{ borderTop: '1px solid hsl(var(--divider))', paddingTop: '16px' }}>
              <div className="text-[14px] font-semibold" style={{ color: 'var(--text-1)', marginBottom: '4px' }}>
                <Bot className="w-4 h-4 inline mr-1.5" style={{ color: WA.green }} />
                Default AI Agent
              </div>
              <div className="text-[12px]" style={{ color: 'var(--text-3)', marginBottom: '10px' }}>
                Choose a Saved Agent to use as the persona for WhatsApp auto-replies.
                When a customer asks about a listing that has its own assigned agent, the bot quietly switches to that specialist.
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <select
                  value={aiAgentId}
                  onChange={(e) => setAiAgentId(e.target.value)}
                  className="input-field"
                  style={{ flex: 1 }}
                >
                  <option value="">Default assistant (from AI Setup)</option>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}{a.description ? ` — ${a.description}` : ''}</option>
                  ))}
                </select>
                <button
                  onClick={async () => {
                    setSaving(true)
                    const updated = await patch({ ai_agent_id: aiAgentId || null })
                    setSaving(false)
                    if (updated) {
                      setSaved(true)
                      setTimeout(() => setSaved(false), 1800)
                    }
                  }}
                  disabled={saving}
                  className="btn-primary"
                  style={{ padding: '0 14px' }}
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Save'}
                </button>
              </div>
              {agents.length === 0 && (
                <p className="text-[11px] mt-2" style={{ color: 'var(--text-4)' }}>
                  Create agents on the AI Agent → Saved Agents tab first.
                </p>
              )}
            </div>
          </div>

          {/* Credentials */}
          <div className="card-surface p-5">
            <div className="text-[14px] font-semibold" style={{ color: 'var(--text-1)', marginBottom: '4px' }}>
              Meta API credentials
            </div>
            <div className="text-[12px]" style={{ color: 'var(--text-3)', marginBottom: '16px' }}>
              From{' '}
              <a
                href="https://developers.facebook.com/apps"
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: '#2563eb', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
              >
                Meta for Developers <ExternalLink className="w-3 h-3" />
              </a>{' '}
              → your app → WhatsApp → API Setup.
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <Field label="Phone Number ID" hint="The numeric ID under your test/production number — not the phone number itself.">
                <input
                  className="input-field"
                  placeholder="e.g. 123456789012345"
                  value={phoneNumberId}
                  onChange={(e) => setPhoneNumberId(e.target.value)}
                />
              </Field>

              <Field label="WhatsApp Business Account ID" hint="Optional. Lets us subscribe your app to the WABA automatically.">
                <input
                  className="input-field"
                  placeholder="e.g. 987654321098765"
                  value={wabaId}
                  onChange={(e) => setWabaId(e.target.value)}
                />
              </Field>

              <Field
                label="Access token"
                hint={
                  config.has_access_token
                    ? `A token is saved (${config.access_token_preview}). Leave blank to keep it, or paste a new one to replace it.`
                    : 'Use a permanent System User token for production; temporary tokens expire after 24 hours.'
                }
              >
                <input
                  className="input-field"
                  type="password"
                  autoComplete="new-password"
                  placeholder={config.has_access_token ? '•••••••••••••• (unchanged)' : 'EAAG...'}
                  value={accessToken}
                  onChange={(e) => setAccessToken(e.target.value)}
                />
              </Field>

              <button
                onClick={saveCredentials}
                disabled={saving}
                style={{
                  alignSelf: 'flex-start',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '10px 20px',
                  borderRadius: '8px',
                  border: 'none',
                  background: saved ? '#16a34a' : WA.green,
                  color: 'white',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: saving ? 'wait' : 'pointer',
                }}
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : saved ? <Check className="w-4 h-4" /> : null}
                {saving ? 'Saving & verifying…' : saved ? 'Saved & verified' : 'Save credentials'}
              </button>
            </div>
          </div>

          {/* Webhook */}
          <div className="card-surface p-5">
            <div className="text-[14px] font-semibold" style={{ color: 'var(--text-1)', marginBottom: '4px' }}>
              Webhook
            </div>
            <div className="text-[12px]" style={{ color: 'var(--text-3)', marginBottom: '14px' }}>
              In Meta → WhatsApp → Configuration, click Edit on the webhook, paste these two values, then subscribe to the{' '}
              <strong>messages</strong> field.
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <Field label="Callback URL">
                <CopyRow value={config.webhook_url} />
              </Field>
              <Field label="Verify token">
                <CopyRow value={config.verify_token} />
              </Field>
            </div>
          </div>

          {/* Guide */}
          <div className="card-surface p-5" style={{ marginBottom: '20px' }}>
            <div className="text-[14px] font-semibold" style={{ color: 'var(--text-1)', marginBottom: '10px' }}>
              Setup checklist
            </div>
            <ol className="text-[12.5px]" style={{ color: 'var(--text-2)', paddingLeft: '18px', margin: 0, lineHeight: 2 }}>
              <li>Create a Meta app of type Business and add the WhatsApp product.</li>
              <li>Copy the Phone Number ID and an access token into the fields above and save.</li>
              <li>Paste the callback URL and verify token into WhatsApp → Configuration and click Verify and save.</li>
              <li>Subscribe to the <strong>messages</strong> webhook field.</li>
              <li>Turn on the WhatsApp channel and AI auto-reply above.</li>
              <li>Message your WhatsApp number from a phone — the conversation appears in the inbox and the AI replies.</li>
            </ol>
          </div>
        </div>
      </div>
    </motion.div>
  )
}
