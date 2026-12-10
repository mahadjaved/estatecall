'use client'

import { applyClientEffects } from '@/components/assistant/client-effects'
import { useAssistantStore, type AssistantVia } from '@/store/assistant'
import type { ChatReply } from '@/lib/assistant/types'

/** The browser resends the last 20 turns (section 5.3). */
const MAX_HISTORY_MESSAGES = 40

interface ChatErrorBody {
  error?: string
  canOpenSetup?: boolean
}

/**
 * Send one command to the assistant (POST /api/assistant/chat).
 *
 * It works on the store rather than on a component, so a reply still lands
 * when the panel was closed while it was pending. Errors are surfaced as
 * assistant messages — the thread always explains what happened.
 */
export async function sendAssistantMessage(text: string, via: AssistantVia = 'text'): Promise<void> {
  const command = text.trim()
  const store = useAssistantStore.getState()
  if (!command || store.thinking) return

  store.addMessage({ role: 'user', text: command, via })
  store.setThinking(true)
  try {
    const state = useAssistantStore.getState()
    const messages = state.messages.slice(-MAX_HISTORY_MESSAGES).map((message) => ({
      role: message.role === 'assistant' ? ('model' as const) : ('user' as const),
      parts: message.text,
    }))

    const response = await fetch('/api/assistant/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        pathname: typeof window !== 'undefined' ? window.location.pathname : '/',
        via,
        toolboxes: state.toolboxes,
      }),
    })

    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as ChatErrorBody | null
      const message =
        body?.error || 'The assistant could not answer right now. Please try again.'
      useAssistantStore.getState().addMessage({ role: 'assistant', text: message, via })
      return
    }

    const reply = (await response.json()) as ChatReply
    applyClientEffects(reply.effects)
    const current = useAssistantStore.getState()
    if (reply.toolboxes?.length) current.setToolboxes(reply.toolboxes)
    if (reply.reply) current.addMessage({ role: 'assistant', text: reply.reply, via })
  } catch {
    useAssistantStore
      .getState()
      .addMessage({
        role: 'assistant',
        text: 'I could not reach the server. Check your connection and try again.',
        via,
      })
  } finally {
    useAssistantStore.getState().setThinking(false)
  }
}

export function useAssistant() {
  const messages = useAssistantStore((state) => state.messages)
  const thinking = useAssistantStore((state) => state.thinking)
  return { messages, thinking, send: sendAssistantMessage }
}
