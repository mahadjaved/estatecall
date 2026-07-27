'use client'

import { useState } from 'react'
import { useChat } from '@/hooks/useChat'
import { Send, X, MessageCircle } from 'lucide-react'

export default function WidgetDemoPage() {
  const { messages, isLoading, error, sendMessage } = useChat()
  const [open, setOpen] = useState(false)
  const [input, setInput] = useState('')

  function handleSend() {
    if (!input.trim() || isLoading) return
    sendMessage(input.trim())
    setInput('')
  }

  return (
    <div className="min-h-screen" style={{ background: 'var(--bg-page)' }}>
      <div className="max-w-4xl mx-auto py-10 px-4">
        <h1 className="text-xl font-bold mb-2" style={{ color: 'var(--text-1)' }}>Widget Demo</h1>
        <p className="text-[13px] mb-6" style={{ color: 'var(--text-3)' }}>
          This shows how the AI chat widget appears when embedded on a website.
          Powered by Google Gemini AI.
        </p>

        <div className="card-surface p-8">
          <div className="h-64 flex items-center justify-center rounded-lg" style={{ background: 'var(--teal-50)' }}>
            <p className="text-[14px]" style={{ color: 'var(--text-3)' }}>
              Your website content goes here
            </p>
          </div>
        </div>
      </div>

      <button
        onClick={() => setOpen(!open)}
        className="fixed bottom-5 right-5 w-14 h-14 rounded-full flex items-center justify-center shadow-lg transition-all hover:scale-105"
        style={{ background: 'var(--teal-700)' }}
      >
        {open ? (
          <X className="w-6 h-6 text-white" />
        ) : (
          <MessageCircle className="w-6 h-6 text-white" />
        )}
      </button>

      {open && (
        <div className="fixed bottom-22 right-5 w-[360px] h-[520px] card-raised overflow-hidden animate-slide-up flex flex-col z-50">
          <div className="p-4" style={{ background: 'var(--teal-700)' }}>
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center">
                <MessageCircle className="w-4 h-4 text-white" />
              </div>
              <div>
                <p className="text-[13px] font-semibold text-white">AI Agent</p>
                <p className="text-[11px] text-white/70">Powered by Gemini</p>
              </div>
            </div>
          </div>

          <div className="flex-1 p-4 overflow-auto space-y-3" style={{ background: 'var(--bg-raised)' }}>
            <div className="card-surface p-3 max-w-[85%]">
              <p className="text-[12px]" style={{ color: 'var(--text-2)' }}>
                Hello! I&apos;m your AI real estate assistant. How can I help you today?
              </p>
            </div>

            {messages.map((msg, i) => (
              <div
                key={i}
                className={`card-surface p-3 max-w-[85%] ${
                  msg.role === 'user' ? 'ml-auto' : ''
                }`}
                style={msg.role === 'user' ? { background: 'var(--teal-50)' } : undefined}
              >
                <p className="text-[11px] font-medium mb-1" style={{ color: 'var(--text-3)' }}>
                  {msg.role === 'user' ? 'You' : 'AI'}
                </p>
                <p className="text-[12px]" style={{ color: 'var(--text-1)' }}>
                  {msg.parts}
                </p>
              </div>
            ))}

            {isLoading && (
              <div className="card-surface p-3 max-w-[60%]">
                <div className="flex gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full animate-bounce" style={{ background: 'var(--teal-400)', animationDelay: '0ms' }} />
                  <span className="w-1.5 h-1.5 rounded-full animate-bounce" style={{ background: 'var(--teal-400)', animationDelay: '150ms' }} />
                  <span className="w-1.5 h-1.5 rounded-full animate-bounce" style={{ background: 'var(--teal-400)', animationDelay: '300ms' }} />
                </div>
              </div>
            )}

            {error && (
              <div className="p-2 rounded-lg text-[11px] bg-red-50 text-red-600">
                {error}
              </div>
            )}
          </div>

          <div className="p-3 border-t" style={{ borderColor: 'hsl(var(--divider))', background: 'var(--bg-surface)' }}>
            <div className="flex items-center gap-2">
              <input
                className="input-field flex-1 text-[12px]"
                placeholder="Type a message..."
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                disabled={isLoading}
              />
              <button
                onClick={handleSend}
                disabled={isLoading || !input.trim()}
                className="btn-primary px-3 py-2 disabled:opacity-40"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
