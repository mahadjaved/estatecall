'use client'

import { useRef, useState, useEffect } from 'react'
import { AlertTriangle, BookOpen, Bot, Loader2, RotateCcw, Send, Sparkles, UserCog, Settings2, ArrowUp } from 'lucide-react'
import type { PlaygroundTurn, PublicAiConfig } from './ai-types'
import { useDockMode } from '@/hooks/use-dock-mode'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Slider } from '@/components/ui/slider'
import { Button } from '@/components/ui/button'

interface Props {
  config: PublicAiConfig
}

export default function AiPlayground({ config }: Props) {
  const dock = useDockMode()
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
            content: data.handoff && !data.reply ? '(Handed off to a human agent)' : data.reply,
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
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
      {/* Conversation Area */}
      <div
        className={cn(
          'lg:col-span-3 bg-card border rounded-xl overflow-hidden shadow-sm flex flex-col',
          dock ? 'h-[calc(100vh-18rem)] min-h-[440px]' : 'h-[calc(100vh-16rem)] min-h-[500px]'
        )}
      >
        {/* Header */}
        <div className="p-4 border-b bg-muted/20 flex items-center justify-between">
           <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
                 <Sparkles className="w-4 h-4 text-primary" />
              </div>
              <div>
                 <p className="text-sm font-semibold leading-none">Testing Arena</p>
                 <p className="text-[10px] text-muted-foreground uppercase font-bold mt-1 tracking-wider">
                    {modelOverride.trim() || config.model}
                 </p>
              </div>
           </div>
           <button 
             onClick={() => setTurns([])}
             className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
           >
              <RotateCcw className="w-3 h-3" /> Clear Session
           </button>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 bg-muted/5">
          {turns.length === 0 && (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-sm mx-auto space-y-4">
              <div className="p-4 bg-muted rounded-full">
                <Bot className="w-8 h-8 text-muted-foreground" />
              </div>
              <div className="space-y-2">
                <p className="font-semibold text-lg">Interactive Playground</p>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Test your AI configuration in a safe environment. Messages sent here will not be seen by customers.
                </p>
              </div>
            </div>
          )}

          {turns.map((turn, i) => (
            <div key={i} className={cn("flex", turn.role === 'user' ? "justify-end" : "justify-start")}>
              <div className={cn("max-w-[85%] space-y-2", turn.role === 'user' ? "items-end" : "items-start")}>
                 <div className={cn(
                   "p-4 rounded-2xl text-sm leading-relaxed",
                   turn.role === 'user' 
                     ? "bg-primary text-primary-foreground rounded-tr-none" 
                     : "bg-card border shadow-sm rounded-tl-none",
                   turn.meta?.error && "bg-destructive/10 border-destructive/20 text-destructive"
                 )}>
                   {turn.meta?.error && <AlertTriangle className="w-4 h-4 inline mr-2 -mt-1" />}
                   {turn.content}
                 </div>

                 {turn.role === 'assistant' && !turn.meta?.error && (
                   <div className="flex flex-wrap gap-3 px-1">
                      {turn.meta?.latency_ms !== undefined && (
                        <span className="text-[10px] text-muted-foreground font-medium bg-muted px-1.5 py-0.5 rounded">
                           {turn.meta.latency_ms}ms
                        </span>
                      )}
                      {turn.meta?.handoff && (
                        <span className="text-[10px] font-bold text-amber-600 bg-amber-100 dark:bg-amber-900/30 px-1.5 py-0.5 rounded flex items-center gap-1 uppercase tracking-tighter">
                          <UserCog className="w-3 h-3" /> Handoff
                        </span>
                      )}
                      {(turn.meta?.sources || []).map((s) => (
                        <span key={s.id} className="text-[10px] text-primary bg-primary/10 px-1.5 py-0.5 rounded flex items-center gap-1">
                           <BookOpen className="w-3 h-3" /> KB: {s.title}
                        </span>
                      ))}
                   </div>
                 )}
              </div>
            </div>
          ))}

          {busy && (
            <div className="flex justify-start">
               <div className="bg-card border p-4 rounded-2xl rounded-tl-none shadow-sm flex items-center gap-3">
                  <div className="flex gap-1">
                     <span className="w-1.5 h-1.5 bg-muted-foreground/40 rounded-full animate-bounce" />
                     <span className="w-1.5 h-1.5 bg-muted-foreground/40 rounded-full animate-bounce [animation-delay:0.2s]" />
                     <span className="w-1.5 h-1.5 bg-muted-foreground/40 rounded-full animate-bounce [animation-delay:0.4s]" />
                  </div>
               </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Input */}
        <div className="p-3 bg-card border-t">
          <div className="flex items-center gap-2 border p-1.5 rounded-full">
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  send()
                }
              }}
              placeholder="Type your test message…"
              disabled={busy}
              className="h-8 border-0 bg-transparent px-2 shadow-none focus-visible:ring-0"
            />
            <Button
              size="icon"
              onClick={send}
              disabled={!input.trim() || busy}
              className="size-8 shrink-0 rounded-full"
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-4" />}
            </Button>
          </div>
        </div>
      </div>

      {/* Side Settings */}
      <div className="space-y-6 pt-2">
         <h3 className="text-lg font-semibold tracking-tight flex items-center gap-2">
            <Settings2 className="w-5 h-5" /> Overrides
         </h3>
         
         <div className="space-y-6">
            <SideToggle
               label="Auto-reply"
               hint="Simulate production handoff logic."
               value={autoReplyMode}
               onChange={setAutoReplyMode}
            />
            <SideToggle 
               label="Knowledge base" 
               hint="Enable RAG retrieval." 
               value={useKb} 
               onChange={setUseKb} 
            />

            <div className="space-y-3 pt-2">
               <Label>Model</Label>
               <Input
                 placeholder={config.model}
                 value={modelOverride}
                 onChange={(e) => setModelOverride(e.target.value)}
               />
            </div>

            <div className="space-y-4 pt-2">
               <div className="flex justify-between items-center">
                  <Label>Creativity</Label>
                  <span className="text-xs font-mono bg-muted px-1.5 py-0.5 rounded">
                    {tempOverride === '' ? config.temperature.toFixed(1) : Number(tempOverride).toFixed(1)}
                  </span>
               </div>
               <Slider
                 min={0}
                 max={2}
                 step={0.1}
                 value={[tempOverride === '' ? config.temperature : Number(tempOverride)]}
                 onValueChange={([val]) => setTempOverride(val)}
                 className="pt-2 pb-1"
               />
            </div>
            
            <p className="text-xs text-muted-foreground italic leading-relaxed pt-4">
               These settings only affect the current testing session and are not saved to your profile.
            </p>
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
    <div className="flex items-center justify-between gap-4">
      <div className="flex-1 space-y-1">
        <p className="text-sm font-semibold">{label}</p>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
      <Switch checked={value} onCheckedChange={onChange} />
    </div>
  )
}
