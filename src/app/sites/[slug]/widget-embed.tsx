'use client'

import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { MessageCircle, X, Send, Bot, User } from 'lucide-react'

interface WidgetEmbedProps {
  businessId: string
  businessName: string
}

interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
}

export default function WidgetEmbed({ businessId, businessName }: WidgetEmbedProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [messages, setMessages] = useState<Message[]>([
    {
      id: '1',
      role: 'assistant',
      content: `Hi! I'm the AI assistant for ${businessName}. How can I help you today? I can help with property inquiries, scheduling appointments, or answering any questions.`,
    },
  ])
  const [input, setInput] = useState('')
  const [isTyping, setIsTyping] = useState(false)

  async function handleSend() {
    if (!input.trim()) return

    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: input.trim(),
    }

    setMessages((prev) => [...prev, userMessage])
    setInput('')
    setIsTyping(true)

    setTimeout(() => {
      const assistantMessage: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: `Thank you for your interest! I'd be happy to help you with that. For personalized assistance, you can also book an appointment directly through our scheduling system. Would you like me to help you with anything specific about our properties?`,
      }
      setMessages((prev) => [...prev, assistantMessage])
      setIsTyping(false)
    }, 1500)
  }

  return (
    <>
      {/* Widget Toggle Button */}
      <motion.button
        onClick={() => setIsOpen(!isOpen)}
        className="fixed bottom-6 right-6 z-50 w-14 h-14 rounded-full flex items-center justify-center shadow-elevated transition-colors"
        style={{ background: 'var(--teal-700)' }}
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
      >
        {isOpen ? (
          <X className="w-6 h-6 text-white" />
        ) : (
          <MessageCircle className="w-6 h-6 text-white" />
        )}
        {!isOpen && (
          <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-bold text-white" style={{ background: '#ef4444' }}>
            1
          </span>
        )}
      </motion.button>

      {/* Widget Chat Panel */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            className="fixed bottom-24 right-6 z-50 w-[380px] max-w-[calc(100vw-48px)] card-raised overflow-hidden flex flex-col"
            style={{ height: '520px' }}
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            transition={{ duration: 0.2 }}
          >
            {/* Chat Header */}
            <div className="p-4 flex items-center gap-3" style={{ background: 'var(--teal-700)' }}>
              <div className="w-9 h-9 rounded-full flex items-center justify-center" style={{ background: 'rgba(255,255,255,0.2)' }}>
                <Bot className="w-5 h-5 text-white" />
              </div>
              <div>
                <h4 className="text-[13px] font-semibold text-white">{businessName}</h4>
                <div className="flex items-center gap-1.5">
                  <span className="status-dot" style={{ background: '#34d399' }} />
                  <span className="text-[11px] text-white/70">AI Assistant Online</span>
                </div>
              </div>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4" style={{ background: 'var(--bg-raised)' }}>
              {messages.map((msg) => (
                <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`flex gap-2 max-w-[85%] ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
                    <div
                      className="w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0"
                      style={{ background: msg.role === 'user' ? 'var(--teal-100)' : 'var(--teal-50)' }}
                    >
                      {msg.role === 'user' ? (
                        <User className="w-3.5 h-3.5" style={{ color: 'var(--teal-600)' }} />
                      ) : (
                        <Bot className="w-3.5 h-3.5" style={{ color: 'var(--teal-600)' }} />
                      )}
                    </div>
                    <div
                      className="px-3.5 py-2.5 rounded-xl text-[13px] leading-relaxed"
                      style={{
                        background: msg.role === 'user' ? 'var(--teal-700)' : 'var(--bg-surface)',
                        color: msg.role === 'user' ? '#ffffff' : 'var(--text-1)',
                        border: msg.role === 'assistant' ? '1px solid hsl(var(--divider))' : 'none',
                      }}
                    >
                      {msg.content}
                    </div>
                  </div>
                </div>
              ))}
              {isTyping && (
                <div className="flex justify-start">
                  <div className="flex gap-2">
                    <div className="w-7 h-7 rounded-full flex items-center justify-center" style={{ background: 'var(--teal-50)' }}>
                      <Bot className="w-3.5 h-3.5" style={{ color: 'var(--teal-600)' }} />
                    </div>
                    <div className="px-4 py-3 rounded-xl flex items-center gap-1" style={{ background: 'var(--bg-surface)', border: '1px solid hsl(var(--divider))' }}>
                      <span className="w-1.5 h-1.5 rounded-full animate-bounce" style={{ background: 'var(--teal-400)', animationDelay: '0ms' }} />
                      <span className="w-1.5 h-1.5 rounded-full animate-bounce" style={{ background: 'var(--teal-400)', animationDelay: '150ms' }} />
                      <span className="w-1.5 h-1.5 rounded-full animate-bounce" style={{ background: 'var(--teal-400)', animationDelay: '300ms' }} />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Input */}
            <div className="p-3 border-t" style={{ borderColor: 'hsl(var(--divider))', background: 'var(--bg-surface)' }}>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                  placeholder="Type a message..."
                  className="input-field flex-1"
                />
                <button
                  onClick={handleSend}
                  disabled={!input.trim()}
                  className="w-9 h-9 rounded-lg flex items-center justify-center transition-colors disabled:opacity-40"
                  style={{ background: 'var(--teal-700)' }}
                >
                  <Send className="w-4 h-4 text-white" />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
