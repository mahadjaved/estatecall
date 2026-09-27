'use client'
import { useEffect, useRef, useState } from 'react'
import { Phone, PhoneOff, Mic, MicOff, X, Volume2 } from 'lucide-react'
import { useVoiceCall } from '@/hooks/useVoiceCall'
import type { ChatMessage } from '@/hooks/useChat'
type Config = { enabled: boolean; available: boolean; display_name: string; accent_color: string }
export default function VoiceWidget({ businessSlug, messages, onSummary, fullPage = false, side = 'right', onOpen }: { businessSlug?: string; messages: ChatMessage[]; onSummary: (summary: string) => void; fullPage?: boolean; side?: 'left' | 'right'; onOpen?: () => void }) {
  const [config, setConfig] = useState<Config | null>(null); const [open, setOpen] = useState(false)
  const call = useVoiceCall(businessSlug, messages, onSummary); const dialog = useRef<HTMLDivElement>(null); const launcher = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (!businessSlug) return; const abort = new AbortController(); void fetch(`/api/voice/widget?slug=${encodeURIComponent(businessSlug)}`, { signal: abort.signal }).then(r => r.ok ? r.json() : null).then(setConfig).catch(() => {}); return () => abort.abort() }, [businessSlug])
  const active = call.state === 'connecting' || call.state === 'connected'
  function close() { call.end(); setOpen(false); launcher.current?.focus() }
  useEffect(() => { if (open) dialog.current?.focus() }, [open])
  if (!config?.enabled) return null
  const accent = config.accent_color || '#2563eb'
  const roundButton = { width: 52, height: 52, border: 0, borderRadius: '50%', display: 'grid', placeItems: 'center', cursor: 'pointer' } as const
  return <>
    <button ref={launcher} type="button" aria-label="Talk to the AI concierge" onClick={() => { setOpen(true); onOpen?.() }} style={{ position: 'absolute', ...(fullPage ? { top: 16, right: 56 } : { bottom: 0, [side]: 72 }), ...roundButton, width: fullPage ? 34 : 56, height: fullPage ? 34 : 56, background: accent, color: '#fff', boxShadow: '0 8px 25px #0002', zIndex: 20 }}><Phone size={fullPage ? 16 : 23} /></button>
    {open && <div ref={dialog} role="dialog" aria-modal="true" aria-label="AI voice conversation" tabIndex={-1} onKeyDown={e => { if (e.key === 'Escape') close(); if (e.key === 'Tab') { const items = dialog.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'); if (!items?.length) return; const first = items[0], last = items[items.length - 1]; if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { e.preventDefault(); last.focus() } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() } } }} style={{ position: 'absolute', ...(fullPage ? { inset: 0, width: '100%', height: '100%' } : { bottom: 72, [side]: 0, width: 'min(370px, calc(100vw - 48px))', maxHeight: 'calc(100dvh - 120px)' }), display: 'flex', flexDirection: 'column', overflow: 'auto', borderRadius: 20, border: '1px solid #e2e8f0', background: '#fff', color: '#0f172a', boxShadow: '0 24px 80px #0003', fontFamily: 'system-ui, sans-serif', zIndex: 10 }}>
      <div style={{ padding: '18px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #f1f5f9' }}><div><strong style={{ fontSize: 14 }}>{config.display_name}</strong><div style={{ fontSize: 11, color: '#64748b', marginTop: 3 }}>AI voice assistant</div></div><button type="button" onClick={close} aria-label="Close voice conversation" style={{ border: 0, background: 'transparent', cursor: 'pointer', color: '#64748b' }}><X size={20} /></button></div>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '32px 24px 22px' }}>
        <div aria-hidden="true" style={{ width: 116, height: 116, borderRadius: '50%', display: 'grid', placeItems: 'center', background: `radial-gradient(circle at 32% 24%, #fff, ${accent} 55%, #172554)`, boxShadow: `0 0 ${16 + call.level * 100}px ${accent}55`, transform: `scale(${1 + call.level * .45})`, transition: 'transform 100ms, box-shadow 100ms', marginBottom: 24 }}><Volume2 size={38} color="white" /></div>
        <p role="status" aria-live="polite" style={{ fontWeight: 600, fontSize: 17, margin: '0 0 8px' }}>{call.state === 'connecting' ? 'Connecting…' : call.state === 'connected' ? (call.muted ? 'Microphone muted' : 'You’re connected') : call.state === 'ended' ? 'Conversation ended' : call.state === 'error' ? 'Couldn’t continue the call' : 'Let’s talk about your next home'}</p>
        <p style={{ fontSize: 12, color: '#64748b', textAlign: 'center', margin: 0 }}>{call.state === 'connected' ? `${Math.floor(call.seconds / 60)}:${String(call.seconds % 60).padStart(2, '0')}` : 'A voice conversation in your browser. No phone number needed.'}</p>
        {!config.available && <p role="status" style={{ fontSize: 12, color: '#b91c1c', textAlign: 'center' }}>Voice calling is being set up. Please use text chat for now.</p>}
        {call.error && <p role="alert" style={{ fontSize: 12, color: '#b91c1c', textAlign: 'center' }}>{call.error}</p>}
        {call.playbackBlocked && <button type="button" onClick={() => void call.resumePlayback()} style={{ marginTop: 12 }}>Tap to enable sound</button>}
        <div style={{ display: 'flex', gap: 18, marginTop: 24 }}>
          {active ? <><button type="button" aria-label={call.muted ? 'Unmute microphone' : 'Mute microphone'} aria-pressed={call.muted} onClick={call.toggleMute} style={{ ...roundButton, background: '#f1f5f9' }}>{call.muted ? <MicOff size={22} /> : <Mic size={22} />}</button><button type="button" aria-label="End conversation" onClick={() => call.end()} style={{ ...roundButton, background: '#ef4444', color: '#fff' }}><PhoneOff size={22} /></button></> : <button type="button" disabled={!config.available} onClick={() => void call.start()} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '13px 24px', border: 0, borderRadius: 30, background: accent, color: '#fff', fontWeight: 600, cursor: config.available ? 'pointer' : 'not-allowed', opacity: config.available ? 1 : .5 }}><Phone size={18} />{call.state === 'idle' ? 'Start conversation' : 'Call again'}</button>}
        </div>
      </div>
      {call.transcript.length > 0 && <div role="log" aria-label="Conversation transcript" style={{ borderTop: '1px solid #f1f5f9', padding: '12px 20px', maxHeight: 150, overflowY: 'auto', fontSize: 12 }}>{call.transcript.slice(-12).map((t, i) => <p key={i} style={{ margin: '8px 0', lineHeight: 1.5 }}><strong>{t.role === 'user' ? 'You' : 'Assistant'}: </strong>{t.content}</p>)}</div>}
      <p style={{ fontSize: 10, color: '#64748b', padding: '0 20px 16px', textAlign: 'center' }}>Your conversation is transcribed to help this business assist you.</p>
    </div>}
  </>
}
