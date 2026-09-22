'use client'
import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import type { VoiceOverrides } from '@/lib/voice/schema'

type Config = { enabled: boolean; widget_enabled: boolean; dograh_origin: string; trigger_id: string | null; widget_script_url: string | null; overrides: VoiceOverrides; has_api_key?: boolean; has_override_api_key?: boolean }
type Call = { id: string; phone_number: string | null; direction: string; status: string; created_at: string; summary: string | null; recording_url: string | null; transcript_url: string | null }
const defaults: Config = { enabled: false, widget_enabled: false, dograh_origin: 'https://api.dograh.com', trigger_id: null, widget_script_url: null, overrides: {} }
function safeLink(url: string | null) { try { return url && new URL(url).protocol === 'https:' ? url : undefined } catch { return undefined } }
export default function AiCalling() {
  const [config, setConfig] = useState<Config>(defaults)
  const [businessId, setBusinessId] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [key, setKey] = useState(''); const [overrideKey, setOverrideKey] = useState('')
  const [bridgeKey, setBridgeKey] = useState('')
  const [calls, setCalls] = useState<Call[]>([])
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false); const [loading, setLoading] = useState(true)
  const [error, setError] = useState(''); const [notice, setNotice] = useState('')
  const [requestId, setRequestId] = useState<string | null>(null)
  const loadCalls = useCallback(async () => {
    const response = await fetch('/api/voice/calls'); const body = await response.json()
    if (!response.ok) throw new Error(body.error || 'Could not load calls')
    setCalls(body.calls || [])
  }, [])
  useEffect(() => {
    let cancelled = false
    setBaseUrl(window.location.origin)
    void (async () => {
      try {
        const response = await fetch('/api/voice/config'); const body = await response.json()
        if (!response.ok) throw new Error(body.error || 'Could not load voice settings')
        if (cancelled) return
        setConfig(body.config || defaults); setBusinessId(body.business_id)
        await loadCalls()
      } catch (e) { if (!cancelled) setError((e as Error).message) }
      finally { if (!cancelled) setLoading(false) }
    })()
    return () => { cancelled = true }
  }, [loadCalls])
  function change<K extends keyof Config>(name: K, value: Config[K]) { setConfig(c => ({ ...c, [name]: value })) }
  async function save(rotate = false) {
    setBusy(true); setError(''); setNotice('')
    try {
      const { has_api_key: _key, has_override_api_key: _override, ...patch } = config
      // The API may add public metadata; send only editable fields.
      const response = await fetch('/api/voice/config', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: patch.enabled, widget_enabled: patch.widget_enabled, dograh_origin: patch.dograh_origin, trigger_id: patch.trigger_id || null, widget_script_url: patch.widget_script_url || null, overrides: patch.overrides, ...(key ? { api_key: key } : {}), ...(overrideKey ? { override_api_key: overrideKey } : {}), rotate_bridge_key: rotate }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Could not save settings')
      setConfig(body.config); setKey(''); setOverrideKey('')
      if (body.bridge_key) setBridgeKey(body.bridge_key)
      setNotice('Settings saved. Complete the Dograh connection below before placing calls.')
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  async function call() {
    setBusy(true); setError(''); setNotice('')
    const id = requestId || crypto.randomUUID(); setRequestId(id)
    try {
      const response = await fetch('/api/voice/calls', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone_number: phone, request_id: id }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || (body.call?.status === 'failed' ? 'Dograh could not initiate this call.' : 'Call request failed.'))
      setNotice(body.warning || `Call ${body.call.status}.`)
      // Keep the request ID for repeated clicks until the user explicitly chooses a new call.
      await loadCalls()
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  if (loading) return <p>Loading calling settings…</p>
  const endpoint = `${baseUrl}/api/voice/${businessId}`
  return <div className="space-y-6 max-w-4xl">
    <div><h2 className="text-xl font-semibold">Calling agent</h2><p className="text-sm text-muted-foreground">Voice, website chat and WhatsApp use your shared AI setup and knowledge. Set an override only when voice should behave differently.</p></div>
    {error && <p role="alert" className="rounded border border-destructive p-3 text-destructive">{error}</p>}
    {notice && <p role="status" className="rounded border p-3">{notice}</p>}
    <div className="grid gap-4 rounded-lg border p-5 sm:grid-cols-2">
      <div className="space-y-1"><Label htmlFor="dograh-origin">Dograh API origin</Label><Input id="dograh-origin" value={config.dograh_origin} onChange={e => change('dograh_origin', e.target.value)} /></div>
      <div className="space-y-1"><Label htmlFor="dograh-trigger">API trigger UUID</Label><Input id="dograh-trigger" value={config.trigger_id || ''} onChange={e => change('trigger_id', e.target.value || null)} /></div>
      <div className="space-y-1"><Label htmlFor="dograh-key">Dograh API key {config.has_api_key ? '(saved)' : ''}</Label><Input id="dograh-key" type="password" autoComplete="new-password" value={key} onChange={e => setKey(e.target.value)} placeholder="Leave blank to keep the saved key" /></div>
      <div className="space-y-1"><Label htmlFor="dograh-widget">Headless voice widget script URL</Label><Input id="dograh-widget" value={config.widget_script_url || ''} onChange={e => change('widget_script_url', e.target.value || null)} placeholder="Copy the script src from Dograh" /></div>
      <label className="flex items-center gap-2"><input type="checkbox" checked={config.enabled} onChange={e => change('enabled', e.target.checked)} /> Enable outbound calling</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={config.widget_enabled} onChange={e => change('widget_enabled', e.target.checked)} /> Enable voice in the chat widget</label>
    </div>
    <details className="rounded-lg border p-5"><summary className="cursor-pointer font-medium">Voice overrides</summary>
      <p className="my-3 text-sm text-muted-foreground">Blank fields inherit the shared setting. Voice and transcription services are configured in Dograh. Changing the language model provider requires its matching model and key.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><Label htmlFor="voice-provider">Provider</Label><select id="voice-provider" className="w-full rounded border bg-background p-2" value={config.overrides.provider || ''} onChange={e => change('overrides', { ...config.overrides, provider: (e.target.value || undefined) as VoiceOverrides['provider'] })}><option value="">Use shared provider</option><option value="google">Google</option><option value="openai">OpenAI</option><option value="anthropic">Anthropic</option></select></div>
        <div><Label htmlFor="voice-model">Model</Label><Input id="voice-model" value={config.overrides.model || ''} onChange={e => change('overrides', { ...config.overrides, model: e.target.value || undefined })} /></div>
        <div><Label htmlFor="voice-temperature">Temperature</Label><Input id="voice-temperature" type="number" min={0} max={2} step={0.1} value={config.overrides.temperature ?? ''} onChange={e => change('overrides', { ...config.overrides, temperature: e.target.value === '' ? undefined : Number(e.target.value) })} /></div>
        <div><Label htmlFor="voice-key">Provider key {config.has_override_api_key ? '(saved)' : ''}</Label><Input id="voice-key" type="password" autoComplete="new-password" value={overrideKey} onChange={e => setOverrideKey(e.target.value)} /></div>
        <div className="sm:col-span-2"><Label htmlFor="voice-prompt">Voice instructions</Label><Textarea id="voice-prompt" value={config.overrides.system_prompt ?? ''} onChange={e => change('overrides', { ...config.overrides, system_prompt: e.target.value || undefined })} /></div>
        <div><Label htmlFor="voice-knowledge">Knowledge base</Label><select id="voice-knowledge" className="w-full rounded border bg-background p-2" value={config.overrides.use_knowledge_base === undefined ? '' : String(config.overrides.use_knowledge_base)} onChange={e => change('overrides', { ...config.overrides, use_knowledge_base: e.target.value === '' ? undefined : e.target.value === 'true' })}><option value="">Use shared setting</option><option value="true">Enabled</option><option value="false">Disabled</option></select></div>
        <Button type="button" variant="outline" onClick={() => { change('overrides', {}); setOverrideKey('') }}>Reset overrides to shared settings</Button>
      </div>
    </details>
    <Button disabled={busy} onClick={() => void save()}>Save calling settings</Button>
    <details className="rounded-lg border p-5" open={!!bridgeKey}><summary className="cursor-pointer font-medium">Connect Dograh to this CRM</summary>
      <ol className="list-decimal space-y-3 pl-5 mt-4 text-sm">
        <li>Save settings once to generate the bridge key. In Dograh, use a dedicated workflow with a BYOK pipeline. Configure speech recognition, speech synthesis and telephony there.</li>
        <li>Set the pipeline LLM provider to OpenAI-compatible, base URL <code className="break-all">{endpoint}</code>, model <code>estatecall-shared</code>, and API key to the bridge key. The CRM selects the actual model and provider on each turn.</li>
        <li>Include <code>{'{{crm_chat_history}}'}</code> and <code>{'{{crm_customer_context}}'}</code> in the agent prompt as historical customer context. Configure a gathered-context field named <code>summary</code> for the call summary.</li>
        <li>Add a post-call webhook to <code className="break-all">{endpoint}/webhook</code> with the same Bearer credential. Set the JSON payload to <code>{'{"run_id":"{{workflow_run_id}}","workflow_id":"{{workflow_id}}"}'}</code> and enable webhook retries.</li>
        <li>Publish the workflow. Copy its API trigger UUID above. Enable a Voice / Headless embed with your CRM origin in Allowed Domains and copy its script URL above. Configure the embed usage limit in Dograh.</li>
      </ol>
      {bridgeKey && <div className="mt-4"><Label htmlFor="bridge-key">Bridge key — copy now; shown only once</Label><Input id="bridge-key" readOnly value={bridgeKey} onFocus={e => e.target.select()} /><p className="text-xs text-muted-foreground mt-1">Keep this key in Dograh credentials. Never place it in widget HTML.</p></div>}
      <Button className="mt-4" variant="outline" disabled={busy} onClick={() => void save(true)}>Rotate bridge key</Button>
      <p className="mt-2 text-xs text-muted-foreground">Rotation invalidates the old key. Update Dograh’s pipeline and callback credentials afterward.</p>
    </details>
    <div className="rounded-lg border p-5 space-y-3"><h3 className="font-semibold">Place a call</h3><Label htmlFor="call-phone">Customer phone number</Label><div className="flex gap-2"><Input id="call-phone" type="tel" placeholder="+14155550100" value={phone} disabled={!!requestId} onChange={e => setPhone(e.target.value)} /><Button disabled={busy || !config.enabled || !phone} onClick={() => void call()}>{requestId ? 'Check / retry request' : 'Call'}</Button>{requestId && <Button variant="outline" disabled={busy} onClick={() => { setRequestId(null); setNotice('Ready for a new call. Verify that the previous call ended before dialing again.') }}>New call</Button>}</div></div>
    <div className="space-y-3"><div className="flex justify-between items-center"><h3 className="font-semibold">Recent calls</h3><Button variant="outline" disabled={busy} onClick={() => void loadCalls().catch(e => setError(e.message))}>Refresh</Button></div>
      {!calls.length && <p className="text-sm text-muted-foreground">No calls yet.</p>}
      {calls.map(c => <article key={c.id} className="rounded-lg border p-4 text-sm space-y-2"><p className="font-medium">{c.phone_number || 'Browser call'} · {c.direction} · {c.status}</p><p className="text-muted-foreground">{new Date(c.created_at).toLocaleString()}</p>{c.summary && <p className="whitespace-pre-wrap">{c.summary}</p>}<div className="flex gap-4">{safeLink(c.recording_url) && <a className="underline" href={safeLink(c.recording_url)} target="_blank" rel="noopener noreferrer">Recording</a>}{safeLink(c.transcript_url) && <a className="underline" href={safeLink(c.transcript_url)} target="_blank" rel="noopener noreferrer">Transcript</a>}</div></article>)}
    </div>
  </div>
}
