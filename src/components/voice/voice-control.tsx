'use client'
import { useEffect, useRef, useState } from 'react'
import { Phone, PhoneOff } from 'lucide-react'

type Status = 'idle' | 'connecting' | 'connected' | 'failed'
interface DograhWidget {
  start(): void | Promise<void>
  end(): void
  setContext(context: Record<string, unknown>): void
  onStatusChange(callback: (status: Status) => void): void
  onError(callback: (error: Error) => void): void
  onCallEnd(callback: () => void): void
}
declare global { interface Window { DograhWidget?: DograhWidget } }
let owner: symbol | null = null
let scriptPromise: Promise<DograhWidget> | null = null
let loadedUrl: string | null = null
function loadWidget(url: string) {
  if (loadedUrl && loadedUrl !== url) return Promise.reject(new Error('Reload this page before switching voice agents.'))
  if (scriptPromise) return scriptPromise
  loadedUrl = url
  scriptPromise = new Promise<DograhWidget>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = url; script.async = true; script.id = 'estatecall-dograh-sdk'
    const timer = window.setInterval(() => {
      if (window.DograhWidget) { clearInterval(timer); clearTimeout(timeout); resolve(window.DograhWidget) }
    }, 100)
    const timeout = window.setTimeout(() => { clearInterval(timer); script.remove(); scriptPromise = null; loadedUrl = null; reject(new Error('Voice service did not load. Please try again.')) }, 15000)
    script.onerror = () => { clearInterval(timer); clearTimeout(timeout); script.remove(); scriptPromise = null; loadedUrl = null; reject(new Error('Could not load voice service.')) }
    document.head.appendChild(script)
  })
  return scriptPromise
}
export default function VoiceControl({ businessSlug, messages, onSummary, active = true }: {
  businessSlug: string
  messages: { role: string; parts: string }[]
  onSummary?: (text: string) => void
  active?: boolean
}) {
  const [enabled, setEnabled] = useState(false)
  const [ready, setReady] = useState(false)
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState('')
  const widget = useRef<DograhWidget | null>(null)
  const token = useRef<string | null>(null)
  const summaryCallback = useRef(onSummary); summaryCallback.current = onSummary
  const polling = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    const controller = new AbortController(); const identity = Symbol('voice-control')
    let owns = false
    async function init() {
      try {
        const response = await fetch(`/api/voice/widget?slug=${encodeURIComponent(businessSlug)}`, { signal: controller.signal })
        if (!response.ok) return
        const data = await response.json()
        if (!data.enabled || controller.signal.aborted) return
        setEnabled(true)
        if (owner) throw new Error('Voice controls are already open in another widget on this page.')
        owner = identity; owns = true
        const sdk = await loadWidget(data.script_url)
        if (controller.signal.aborted) return
        widget.current = sdk
        sdk.onStatusChange(s => { if (mounted.current) setStatus(s) })
        sdk.onError(e => { if (mounted.current) { setError(e.message || 'Call failed.'); setStatus('failed') } })
        sdk.onCallEnd(() => {
          if (!mounted.current) return
          setStatus('idle')
          const completedToken = token.current
          if (!completedToken) return
          let attempts = 0
          const poll = async () => {
            if (!mounted.current || token.current !== completedToken) return
            try {
              const result = await fetch(`/api/voice/widget?slug=${encodeURIComponent(businessSlug)}`, { headers: { Authorization: `Bearer ${completedToken}` }, signal: controller.signal })
              const body = await result.json()
              if (body.call?.summary) { summaryCallback.current?.(`Voice call summary: ${body.call.summary}`); token.current = null; return }
            } catch { /* The post-call webhook can arrive after media teardown. */ }
            if (++attempts < 30 && mounted.current) polling.current = setTimeout(poll, 2000)
          }
          void poll()
        })
        setReady(true)
      } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Voice is unavailable.') }
    }
    void init()
    return () => {
      mounted.current = false; controller.abort()
      if (polling.current) clearTimeout(polling.current)
      if (owns) {
        widget.current?.onCallEnd(() => {})
        widget.current?.onStatusChange(() => {})
        widget.current?.onError(() => {})
        widget.current?.end(); widget.current = null
        if (owner === identity) owner = null
      }
    }
  }, [businessSlug])
  useEffect(() => { if (!active) widget.current?.end() }, [active])
  if (!enabled) return null
  const live = status === 'connecting' || status === 'connected'
  function toggle() {
    if (live) { widget.current?.end(); return }
    if (!widget.current) return
    setError(''); token.current = crypto.randomUUID()
    widget.current.setContext({ estatecall_session_token: token.current, crm_chat_history: messages.slice(-20).map(m => `${m.role === 'model' ? 'assistant' : 'user'}: ${m.parts}`).join('\n').slice(-16000) })
    // Call synchronously in the click handler to retain microphone user activation.
    try {
      setStatus('connecting')
      const result = widget.current.start()
      if (result) void result.catch(e => { setError(e instanceof Error ? e.message : 'Call failed'); setStatus('failed') })
    } catch (e) { setError(e instanceof Error ? e.message : 'Call failed'); setStatus('failed') }
  }
  return <div className="border-b px-4 py-2 text-sm">
    <button type="button" disabled={!ready || !active} onClick={toggle} className="inline-flex items-center gap-2 rounded-md border px-3 py-2 disabled:opacity-50" aria-label={live ? 'End voice call' : 'Talk to the AI agent'}>
      {live ? <PhoneOff size={16} /> : <Phone size={16} />}
      {!ready ? 'Loading voice…' : status === 'connecting' ? 'Cancel connecting' : live ? 'End call' : 'Talk to AI'}
    </button>
    <span className="ml-2 text-xs" role="status">{status === 'connected' ? 'Call connected' : status === 'connecting' ? 'Connecting…' : ''}</span>
    {error && <p role="alert" className="mt-1 text-red-600">{error}</p>}
  </div>
}
