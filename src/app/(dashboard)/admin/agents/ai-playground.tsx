'use client'

import { useRef, useState, useEffect } from 'react'
import { AlertTriangle, BookOpen, Bot, Loader2, RotateCcw, Send, Sparkles, UserCog, Settings2 } from 'lucide-react'
import type { PlaygroundTurn, PublicAiConfig } from './ai-types'
import { cn } from '@/lib/utils'

interface Props {
  config: PublicAiConfig
}

export default function AiPlayground({ config }: Props) {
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
      <div className="lg:col-span-3 bg-card border rounded-xl overflow-hidden shadow-sm flex flex-col h-[calc(100vh-16rem)] min-h-[500px]">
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
        <div className="p-4 border-t bg-card">
           <div className="relative flex items-end gap-2 max-w-4xl mx-auto">
              <textarea
                rows={1}
                className="input-field min-h-[50px] max-h-[150px] resize-none pr-12 py-3"
                placeholder="Type your test message..."
                value={input}
                onChange={(e) => {
                  setInput(e.target.value)
                  e.target.style.height = 'inherit'
                  e.target.style.height = `${e.target.scrollHeight}px`
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    send()
                  }
                }}
              />
              <button
                onClick={send}
                disabled={!input.trim() || busy}
                className="absolute right-2 bottom-2 w-9 h-9 flex items-center justify-center bg-primary text-primary-foreground rounded-lg disabled:opacity-50 transition-all hover:scale-105 active:scale-95 shadow-sm"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </button>
           </div>
           <p className="text-[10px] text-center text-muted-foreground mt-2 uppercase tracking-widest font-medium">Shift + Enter for new line</p>
        </div>
      </div>

      {/* Side Settings */}
      <div className="space-y-6">
         <div className="bg-card border rounded-xl shadow-sm overflow-hidden">
            <div className="p-4 border-b bg-muted/20">
               <h3 className="text-xs font-bold uppercase tracking-wider flex items-center gap-2">
                  <Settings2 className="w-3.5 h-3.5" /> Overrides
               </h3>
            </div>
            <div className="p-4 space-y-6">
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

               <div className="h-px bg-border" />

               <div className="space-y-2">
                 <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Model</label>
                 <input
                   className="input-field h-8 text-xs bg-muted/30"
                   placeholder={config.model}
                   value={modelOverride}
                   onChange={(e) => setModelOverride(e.target.value)}
                 />
               </div>

               <div className="space-y-2">
                 <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Creativity</label>
                 <input
                   className="input-field h-8 text-xs bg-muted/30"
                   type="number"
                   min={0}
                   max={2}
                   step={0.1}
                   placeholder={String(config.temperature)}
                   value={tempOverride}
                   onChange={(e) => setTempOverride(e.target.value === '' ? '' : Number(e.target.value))}
                 />
               </div>
            </div>
            <div className="p-4 bg-muted/10 border-t">
               <p className="text-[10px] text-muted-foreground italic leading-relaxed">
                  These settings only affect the current testing session and are not saved to your profile.
               </p>
            </div>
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
    <div className="flex items-start justify-between gap-4">
      <div className="flex-1 space-y-1">
        <p className="text-xs font-semibold leading-none">{label}</p>
        <p className="text-[10px] text-muted-foreground leading-tight">{hint}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={value}
        onClick={() => onChange(!value)}
        className={cn(
          "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none bg-muted",
          value && "bg-primary"
        )}
      >
        <span
          className={cn(
            "pointer-events-none inline-block h-4 w-4 transform rounded-full bg-background shadow ring-0 transition duration-200 ease-in-out",
            value ? "translate-x-4" : "translate-x-0"
          )}
        />
      </button>
    </div>
  )
}
