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
  Save,
  Zap,
} from 'lucide-react'
import { addToast } from '@/lib/toast-store'
import type { AiProviderMeta, PublicAiConfig } from './ai-types'
import { cn } from '@/lib/utils'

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
    if (!quiet) addToast({ title: 'Configuration updated', type: 'success', variant: 'compact' })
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
      addToast({ title: 'Network error', type: 'error', variant: 'compact' })
    }
    setTesting(false)
  }

  return (
    <div className="max-w-4xl space-y-6">
      {/* Master Switches */}
      <section className="bg-card border rounded-xl overflow-hidden shadow-sm">
        <div className="p-6 border-b bg-muted/20">
           <h2 className="font-semibold flex items-center gap-2"><Zap className="w-4 h-4 text-primary" /> Core Behavior</h2>
        </div>
        <div className="divide-y">
          <div className="p-6 flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold">Master AI Assistant</p>
              <p className="text-xs text-muted-foreground">Global toggle for all AI interactions.</p>
            </div>
            <Toggle value={config.is_active} onChange={(v) => patch({ is_active: v }, true)} />
          </div>
          <div className="p-6 flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold">WhatsApp Automation</p>
              <p className="text-xs text-muted-foreground">Automatically reply to inbound customer messages.</p>
            </div>
            <Toggle value={config.auto_reply_enabled} onChange={(v) => patch({ auto_reply_enabled: v }, true)} />
          </div>
          <div className="p-6 flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold">Knowledge Grounding</p>
              <p className="text-xs text-muted-foreground">Force AI to use your uploaded documents as truth.</p>
            </div>
            <Toggle value={config.use_knowledge_base} onChange={(v) => patch({ use_knowledge_base: v }, true)} />
          </div>
        </div>
      </section>

      {/* Model Settings */}
      <section className="bg-card border rounded-xl shadow-sm overflow-hidden">
        <div className="p-6 border-b bg-muted/20 flex items-center justify-between">
           <h2 className="font-semibold">Model Configuration</h2>
           <div className="flex items-center gap-2">
              <button
                onClick={runTest}
                disabled={testing}
                className="btn-secondary h-8 px-3 text-xs"
              >
                {testing ? <Loader2 className="w-3 h-3 animate-spin mr-2" /> : <RefreshCw className="w-3 h-3 mr-2" />}
                Test Endpoint
              </button>
              <button
                onClick={save}
                disabled={saving}
                className="btn-primary h-8 px-3 text-xs"
              >
                {saving ? <Loader2 className="w-3 h-3 animate-spin mr-2" /> : <Save className="w-3 h-3 mr-2" />}
                Save Changes
              </button>
           </div>
        </div>
        
        <div className="p-6 space-y-8">
          <div className="space-y-3">
            <Label>Provider</Label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {Object.values(providers).map((p) => (
                <button
                  key={p.id}
                  onClick={() => setProvider(p.id)}
                  className={cn(
                    "flex flex-col items-center justify-center p-4 rounded-lg border-2 transition-all",
                    provider === p.id 
                      ? "border-primary bg-primary/5 ring-1 ring-primary" 
                      : "border-muted bg-card hover:bg-muted/50"
                  )}
                >
                  <span className={cn("text-sm font-bold", provider === p.id ? "text-primary" : "text-muted-foreground")}>{p.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="space-y-2">
              <Label>Model ID</Label>
              <input className="input-field" value={model} onChange={(e) => setModel(e.target.value)} list="ai-models" />
              <datalist id="ai-models">
                {(meta?.models || []).map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
              <Hint>Identifier for the underlying LLM.</Hint>
            </div>

            <div className="space-y-2">
              <Label>API Key</Label>
              <input
                className="input-field"
                type="password"
                placeholder={config.has_api_key ? '•••••••••• (Saved)' : meta?.keyPlaceholder}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
              <Hint>
                {config.has_api_key ? (
                  `Encrypted key ends in ${config.api_key_preview}`
                ) : (
                  <a href={meta?.keyUrl} target="_blank" className="text-primary hover:underline flex items-center gap-1">
                    Get {meta?.label} key <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </Hint>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="space-y-2">
               <div className="flex justify-between items-center">
                  <Label>Creativity (Temperature)</Label>
                  <span className="text-xs font-mono bg-muted px-1.5 py-0.5 rounded">{temperature.toFixed(1)}</span>
               </div>
               <input
                 type="range"
                 min={0}
                 max={2}
                 step={0.1}
                 value={temperature}
                 onChange={(e) => setTemperature(Number(e.target.value))}
                 className="w-full accent-primary"
               />
               <div className="flex justify-between text-[10px] text-muted-foreground uppercase font-medium">
                  <span>Precise</span>
                  <span>Creative</span>
               </div>
            </div>

            <div className="space-y-2">
              <Label>Handoff Threshold</Label>
              <input
                className="input-field"
                type="number"
                min={1}
                max={50}
                value={maxReplies}
                onChange={(e) => setMaxReplies(Number(e.target.value))}
              />
              <Hint>Max automated replies before manual takeover.</Hint>
            </div>
          </div>

          <div className="space-y-2">
            <Label>System Directives</Label>
            <textarea
              className="input-field min-h-[160px] resize-y"
              placeholder="You are a helpful real estate assistant..."
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
            />
            <Hint>Provide instructions on tone, limitations, and key information.</Hint>
          </div>

          {checks && (
            <div className="p-4 rounded-lg bg-muted/50 border space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Connectivity Results</p>
              <div className="space-y-2">
                {checks.map((c) => (
                  <div key={c.name} className="flex gap-3">
                    {c.ok ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
                    )}
                    <div>
                      <p className="text-xs font-bold">{c.name}</p>
                      <p className="text-[11px] text-muted-foreground">{c.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      <div className="p-6 bg-primary/5 border border-primary/10 rounded-xl flex gap-4">
        <Sparkles className="w-5 h-5 text-primary shrink-0" />
        <div className="text-sm text-muted-foreground leading-relaxed">
          The assistant uses your <strong className="text-foreground">Listings</strong>, <strong className="text-foreground">System Directives</strong>, and <strong className="text-foreground">Knowledge Base</strong> to interact with customers. It automatically transitions to human agents when it detects complex queries or reaches the handoff threshold.
        </div>
      </div>
    </div>
  )
}

function Label({ children }: { children: React.ReactNode }) {
  return <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{children}</label>
}

function Hint({ children }: { children: React.ReactNode }) {
  return <div className="text-xs text-muted-foreground mt-1.5">{children}</div>
}

function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      onClick={() => onChange(!value)}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 bg-muted",
        value && "bg-primary"
      )}
    >
      <span
        className={cn(
          "pointer-events-none inline-block h-5 w-5 transform rounded-full bg-background shadow ring-0 transition duration-200 ease-in-out",
          value ? "translate-x-5" : "translate-x-0"
        )}
      />
    </button>
  )
}
