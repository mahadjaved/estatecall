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
import type { AiProvider, AiProviderMeta, PublicAiConfig } from './ai-types'
import { cn } from '@/lib/utils'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'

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
      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">Core Behavior</h2>
        <div className="space-y-4">
          <div className="rounded-xl border bg-card p-4 flex items-center justify-between gap-6">
            <div>
              <p className="text-sm font-semibold">Master AI Assistant</p>
              <p className="text-sm text-muted-foreground mt-1">Global toggle for all AI interactions.</p>
            </div>
            <Switch checked={config.is_active} onCheckedChange={(v) => patch({ is_active: v }, true)} />
          </div>
          <div className="rounded-xl border bg-card p-4 flex items-center justify-between gap-6">
            <div>
              <p className="text-sm font-semibold">WhatsApp Automation</p>
              <p className="text-sm text-muted-foreground mt-1">Automatically reply to inbound customer messages.</p>
            </div>
            <Switch checked={config.auto_reply_enabled} onCheckedChange={(v) => patch({ auto_reply_enabled: v }, true)} />
          </div>
          <div className="rounded-xl border bg-card p-4 flex items-center justify-between gap-6">
            <div>
              <p className="text-sm font-semibold">Knowledge Grounding</p>
              <p className="text-sm text-muted-foreground mt-1">Force AI to use your uploaded documents as truth.</p>
            </div>
            <Switch checked={config.use_knowledge_base} onCheckedChange={(v) => patch({ use_knowledge_base: v }, true)} />
          </div>
        </div>
      </section>

      <div className="h-4" />

      {/* Model Settings */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
           <h2 className="text-lg font-semibold tracking-tight">Model Configuration</h2>
           <div className="flex items-center gap-2">
              <button
                onClick={runTest}
                disabled={testing}
                className="btn-secondary h-9 px-4 text-sm"
              >
                {testing ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <RefreshCw className="w-4 h-4 mr-2" />}
                Test Endpoint
              </button>
              <button
                onClick={save}
                disabled={saving}
                className="btn-primary h-9 px-4 text-sm"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}
                Save Changes
              </button>
           </div>
        </div>
        
        <div className="rounded-xl border bg-card p-6 space-y-8">
          <div className="space-y-3">
            <Label>Provider</Label>
            <Select value={provider} onValueChange={(v) => setProvider(v as AiProvider)}>
              <SelectTrigger>
                <SelectValue placeholder="Select provider" />
              </SelectTrigger>
              <SelectContent>
                {Object.values(providers).map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="space-y-3">
              <Label>Model ID</Label>
              <Input value={model} onChange={(e) => setModel(e.target.value)} list="ai-models" />
              <datalist id="ai-models">
                {(meta?.models || []).map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
              <Hint>Identifier for the underlying LLM.</Hint>
            </div>

            <div className="space-y-3">
              <Label>API Key</Label>
              <Input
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
            <div className="space-y-4">
               <div className="flex justify-between items-center">
                  <Label>Creativity (Temperature)</Label>
                  <span className="text-xs font-mono bg-muted px-1.5 py-0.5 rounded">{temperature.toFixed(1)}</span>
               </div>
               <Slider
                 min={0}
                 max={2}
                 step={0.1}
                 value={[temperature]}
                 onValueChange={([val]) => setTemperature(val)}
                 className="pt-2 pb-1"
               />
               <div className="flex justify-between text-[10px] text-muted-foreground uppercase font-medium">
                  <span>Precise</span>
                  <span>Creative</span>
               </div>
            </div>

            <div className="space-y-3">
              <Label>Handoff Threshold</Label>
              <Input
                type="number"
                min={1}
                max={50}
                value={maxReplies}
                onChange={(e) => setMaxReplies(Number(e.target.value))}
              />
              <Hint>Max automated replies before manual takeover.</Hint>
            </div>
          </div>

          <div className="space-y-3">
            <Label>System Directives</Label>
            <Textarea
              className="min-h-[160px] resize-y"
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
    </div>
  )
}

function Hint({ children }: { children: React.ReactNode }) {
  return <div className="text-sm text-muted-foreground mt-1.5">{children}</div>
}

