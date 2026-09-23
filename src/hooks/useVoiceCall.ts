'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChatMessage } from './useChat'
type Turn = { role: 'user' | 'assistant'; content: string; timestamp: string }
type Session = { id: string; token: string; ice_servers: RTCIceServer[]; max_duration: number }
type State = 'idle' | 'connecting' | 'connected' | 'ended' | 'error'
export function useVoiceCall(slug: string | undefined, messages: ChatMessage[], onSummary: (summary: string) => void) {
  const [state, setState] = useState<State>('idle'); const [error, setError] = useState('')
  const [muted, setMuted] = useState(false); const [seconds, setSeconds] = useState(0); const [level, setLevel] = useState(0)
  const [transcript, setTranscript] = useState<Turn[]>([]); const [playbackBlocked, setPlaybackBlocked] = useState(false)
  const resources = useRef<{ pc?: RTCPeerConnection; stream?: MediaStream; audio?: HTMLAudioElement; context?: AudioContext; timer?: ReturnType<typeof setInterval>; heartbeat?: ReturnType<typeof setInterval>; frame?: number; session?: Session; abort?: AbortController }>({})
  const generation = useRef(0); const busy = useRef(false); const turns = useRef<Turn[]>([]); const summaryCallback = useRef(onSummary)
  summaryCallback.current = onSummary
  const release = useCallback(() => {
    const r = resources.current; resources.current = {}
    r.abort?.abort(); if (r.timer) clearInterval(r.timer); if (r.heartbeat) clearInterval(r.heartbeat)
    if (r.frame) cancelAnimationFrame(r.frame)
    r.pc?.close(); r.stream?.getTracks().forEach(t => t.stop()); r.audio?.pause()
    if (r.audio) r.audio.srcObject = null
    void r.context?.close().catch(() => {})
    return r.session
  }, [])
  const end = useCallback((failure?: string) => {
    if (!busy.current) return
    busy.current = false; generation.current++
    const session = release()
    if (session) void fetch(`/api/voice/sessions/${session.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${session.token}` }, keepalive: true }).catch(() => {})
    if (turns.current.length) summaryCallback.current(turns.current.map(t => `${t.role === 'user' ? 'Visitor' : 'Assistant'}: ${t.content}`).join('\n').slice(-12000))
    setState(failure ? 'error' : 'ended'); setError(failure || ''); setLevel(0)
  }, [release])
  useEffect(() => {
    const hide = () => end()
    window.addEventListener('pagehide', hide)
    return () => { window.removeEventListener('pagehide', hide); generation.current++; busy.current = false; const session = release(); if (session) void fetch(`/api/voice/sessions/${session.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${session.token}` }, keepalive: true }).catch(() => {}) }
  }, [release, end, slug])
  async function start() {
    if (busy.current || !slug) return
    busy.current = true; const gen = ++generation.current
    setState('connecting'); setError(''); setSeconds(0); setMuted(false); setTranscript([]); turns.current = []; setPlaybackBlocked(false)
    const r = resources.current; r.abort = new AbortController()
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) throw new Error('Voice calls need a supported browser and a secure HTTPS page.')
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false })
      if (gen !== generation.current) { stream.getTracks().forEach(t => t.stop()); return }
      r.stream = stream
      let visitor: string = crypto.randomUUID()
      try { const saved = localStorage.getItem(`estatecall_voice_visitor_${slug}`); if (saved && /^[a-f0-9-]{36}$/i.test(saved)) visitor = saved; else localStorage.setItem(`estatecall_voice_visitor_${slug}`, visitor) } catch { /* private browsing */ }
      // Do not abort creation: if the user hangs up during POST, obtain the ID and cancel it.
      const response = await fetch('/api/voice/sessions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug, visitor_id: visitor, request_id: crypto.randomUUID(), messages: messages.slice(-20).map(m => ({ role: m.role, parts: m.parts.slice(0, 4000) })) }), signal: AbortSignal.timeout(30000) })
      const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Could not start voice conversation.')
      const created = data as Session
      if (gen !== generation.current) { void fetch(`/api/voice/sessions/${created.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${created.token}` } }).catch(() => {}); return }
      r.session = created
      const pc = new RTCPeerConnection({ iceServers: created.ice_servers || [] }); r.pc = pc
      const audio = new Audio(); audio.autoplay = true; r.audio = audio
      stream.getTracks().forEach(track => pc.addTrack(track, stream))
      const channel = pc.createDataChannel('estatecall')
      channel.onopen = () => { r.heartbeat = setInterval(() => { if (channel.readyState === 'open') channel.send(`ping ${Date.now()}`) }, 5000) }
      channel.onmessage = event => {
        if (gen !== generation.current) return
        try {
          const msg = JSON.parse(event.data)
          if (msg.type === 'transcript' && ['user', 'assistant'].includes(msg.role) && typeof msg.content === 'string' && turns.current.length < 500) { turns.current = [...turns.current, { role: msg.role, content: msg.content.slice(0, 8000), timestamp: String(msg.timestamp || '') }]; setTranscript(turns.current) }
          if (msg.type === 'ended') end()
          if (msg.type === 'error') end(msg.message || 'Voice service unavailable.')
        } catch { /* signaling keepalive */ }
      }
      pc.ontrack = event => {
        if (gen !== generation.current) return
        const remote = event.streams[0] || new MediaStream([event.track]); audio.srcObject = remote
        void audio.play().catch(() => { if (gen === generation.current) setPlaybackBlocked(true) })
        try {
          const context = new AudioContext(); r.context = context; const analyser = context.createAnalyser(); analyser.fftSize = 256
          context.createMediaStreamSource(remote).connect(analyser); const values = new Uint8Array(analyser.frequencyBinCount)
          const animate = () => { if (gen !== generation.current) return; analyser.getByteFrequencyData(values); setLevel(values.reduce((a, b) => a + b, 0) / (values.length * 255)); r.frame = requestAnimationFrame(animate) }; animate(); void context.resume().catch(() => {})
        } catch { /* Audio playback still works without visual metering. */ }
      }
      let connectedAt = 0; const deadline = Date.now() + 35000
      pc.onconnectionstatechange = () => {
        if (gen !== generation.current) return
        if (pc.connectionState === 'connected') { connectedAt ||= Date.now(); setState('connected') }
        if (['failed', 'disconnected'].includes(pc.connectionState)) end('The connection was interrupted. Please try again.')
      }
      r.timer = setInterval(() => { if (!connectedAt && Date.now() > deadline) end('Could not connect. Please try another network or use text chat.'); if (connectedAt) { const elapsed = Math.floor((Date.now() - connectedAt) / 1000); setSeconds(elapsed); if (elapsed >= data.max_duration) end() } }, 500)
      await pc.setLocalDescription(await pc.createOffer())
      await new Promise<void>((resolve, reject) => {
        if (pc.iceGatheringState === 'complete') { resolve(); return }
        const timeout = setTimeout(() => { cleanup(); reject(new Error('Could not establish a media connection.')) }, 12000)
        const check = () => { if (pc.iceGatheringState === 'complete') { cleanup(); resolve() } }
        const abort = () => { cleanup(); reject(new DOMException('Cancelled', 'AbortError')) }
        const cleanup = () => { clearTimeout(timeout); pc.removeEventListener('icegatheringstatechange', check); r.abort?.signal.removeEventListener('abort', abort) }
        pc.addEventListener('icegatheringstatechange', check); r.abort!.signal.addEventListener('abort', abort, { once: true }); if (r.abort!.signal.aborted) abort()
      })
      const answer = await fetch(`/api/voice/sessions/${created.id}/offer`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${created.token}` }, body: JSON.stringify({ type: 'offer', sdp: pc.localDescription?.sdp }), signal: r.abort.signal })
      const sdp = await answer.json(); if (!answer.ok) throw new Error(sdp.error || 'Audio connection failed.')
      if (gen === generation.current) await pc.setRemoteDescription({ type: 'answer', sdp: sdp.sdp })
    } catch (e) { if (gen === generation.current) { const err = e as Error; end(err.name === 'NotAllowedError' ? 'Microphone access was denied. Allow access in your browser to start a call.' : err.message) } }
  }
  function toggleMute() { resources.current.stream?.getAudioTracks().forEach(t => { t.enabled = muted }); setMuted(!muted) }
  async function resumePlayback() { try { await resources.current.audio?.play(); await resources.current.context?.resume(); setPlaybackBlocked(false) } catch { setError('Your browser blocked audio. Check your sound permissions.') } }
  return { state, error, muted, seconds, level, transcript, playbackBlocked, start, end, toggleMute, resumePlayback }
}
