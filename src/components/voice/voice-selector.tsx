'use client'
// Adapted voice-picker interaction; retained source attribution in third_party.
import { useEffect, useRef, useState } from 'react'
import { Check, Loader2, Play, Square, AudioLines } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { VoiceChoice } from '@/lib/voice/speech'
export default function VoiceSelector({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false); const [voices, setVoices] = useState<VoiceChoice[]>([])
  const [search, setSearch] = useState(''); const [pending, setPending] = useState(value)
  const [playing, setPlaying] = useState(''); const [loading, setLoading] = useState(false); const [error, setError] = useState('')
  const audio = useRef<HTMLAudioElement | null>(null); const objectUrl = useRef(''); const generation = useRef(0)
  function stop() { generation.current++; audio.current?.pause(); audio.current = null; if (objectUrl.current) URL.revokeObjectURL(objectUrl.current); objectUrl.current = ''; setPlaying('') }
  useEffect(() => {
    if (!open) return
    const controller = new AbortController(); setPending(value); setPlaying(''); setLoading(true); setError('')
    void fetch('/api/voice/voices', { signal: controller.signal }).then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error); setVoices(d.voices) }).catch(e => { if (!controller.signal.aborted) setError(e.message) }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => { controller.abort(); generation.current++; audio.current?.pause(); if (objectUrl.current) URL.revokeObjectURL(objectUrl.current) }
  }, [open, value])
  async function preview(id: string) {
    if (playing === id) { stop(); return }
    stop(); const gen = generation.current; setPlaying(id); setError('')
    try { const r = await fetch('/api/voice/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ voice_id: id }) }); if (!r.ok) throw new Error((await r.json()).error || 'Preview failed')
      const blob = await r.blob(); if (gen !== generation.current) return
      objectUrl.current = URL.createObjectURL(blob); const player = new Audio(objectUrl.current); audio.current = player
      player.onended = stop; await player.play()
    } catch (e) { if (gen === generation.current) { stop(); setError((e as Error).message) } }
  }
  return <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button variant="outline"><AudioLines className="mr-2 size-4" />Browse voices</Button></DialogTrigger><DialogContent className="max-w-xl"><DialogHeader><DialogTitle>Choose a voice</DialogTitle></DialogHeader><Input aria-label="Search voices" placeholder="Search by name or language" value={search} onChange={e => setSearch(e.target.value)} />{error && <p role="alert" className="text-sm text-destructive">{error}</p>}<div className="max-h-80 space-y-2 overflow-y-auto">{loading ? <Loader2 className="animate-spin" /> : voices.filter(v => `${v.name} ${v.language} ${v.description}`.toLowerCase().includes(search.toLowerCase())).map(v => <div key={v.id} className={`flex items-center gap-3 rounded-lg border p-3 ${pending === v.id ? 'border-primary bg-primary/5' : ''}`}><button type="button" onClick={() => setPending(v.id)} className="flex-1 text-left"><span className="font-medium">{v.name}</span><span className="mt-1 block text-xs text-muted-foreground">{v.language} · {v.description}</span></button>{pending === v.id && <Check className="size-4 text-primary" />}<Button size="icon" variant="ghost" aria-label={`${playing === v.id ? 'Stop' : 'Preview'} ${v.name}`} onClick={() => void preview(v.id)}>{playing === v.id ? <Square className="size-4" /> : <Play className="size-4" />}</Button></div>)}</div><Input aria-label="Custom voice ID" value={pending} onChange={e => setPending(e.target.value)} placeholder="Or enter a voice ID" /><Button disabled={!pending.trim()} onClick={() => { stop(); onChange(pending.trim()); setOpen(false) }}>Use voice</Button></DialogContent></Dialog>
}
