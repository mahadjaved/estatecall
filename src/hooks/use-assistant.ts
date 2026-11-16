'use client'

import { PREVIEW_REPLY_DELAY_MS, previewReply } from '@/components/assistant/preview'
import { useAssistantStore, type AssistantVia } from '@/store/assistant'

let revealTimer: ReturnType<typeof setTimeout> | undefined

/**
 * Send one command to the assistant.
 *
 * Phase 1 has no engine: the reply is a placeholder that arrives after a short
 * pause. Phase 2 swaps the body for the call to /api/assistant/chat.
 *
 * It works on the store rather than on a component, so a reply still lands
 * when the panel was closed while it was pending.
 */
export async function sendAssistantMessage(text: string, via: AssistantVia = 'text'): Promise<void> {
  const command = text.trim()
  const store = useAssistantStore.getState()
  if (!command || store.thinking) return

  clearTimeout(revealTimer)
  store.setResponding(false)
  store.addMessage({ role: 'user', text: command, via })
  store.setThinking(true)
  try {
    await new Promise((resolve) => setTimeout(resolve, PREVIEW_REPLY_DELAY_MS))
    store.setResponding(true)
    store.addMessage({ role: 'assistant', text: previewReply(command), via })
    // Match the word-reveal budget, even if the panel closes mid-reply.
    revealTimer = setTimeout(() => useAssistantStore.getState().setResponding(false), 1750)
  } finally {
    store.setThinking(false)
  }
}

export function useAssistant() {
  const messages = useAssistantStore((state) => state.messages)
  const thinking = useAssistantStore((state) => state.thinking)
  return { messages, thinking, send: sendAssistantMessage }
}
