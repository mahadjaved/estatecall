'use client'

import { create } from 'zustand'
import type { Toolbox } from '@/lib/assistant/types'

export type AssistantTab = 'chat' | 'voice' | 'settings'
export type AssistantVia = 'text' | 'voice'

export interface AssistantMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  /** How the turn was entered. Voice turns carry a microphone mark in the thread. */
  via: AssistantVia
}

interface AssistantState {
  open: boolean
  tab: AssistantTab
  /** A message was sent and its reply has not arrived yet. */
  thinking: boolean
  /** The Voice tab is capturing. */
  listening: boolean
  messages: AssistantMessage[]
  /** Toolboxes the server has opened for this conversation (section 5.3). */
  toolboxes: Toolbox[]

  setOpen: (open: boolean) => void
  toggle: () => void
  setTab: (tab: AssistantTab) => void
  setThinking: (thinking: boolean) => void
  setListening: (listening: boolean) => void
  setToolboxes: (toolboxes: Toolbox[]) => void
  addMessage: (message: Omit<AssistantMessage, 'id'>) => string
}

let nextMessageId = 0

/**
 * In-app assistant state. It lives outside React so the conversation and a
 * pending reply survive the panel closing and dashboard navigation. Nothing is
 * persisted: a reload starts a fresh conversation.
 */
export const useAssistantStore = create<AssistantState>((set) => ({
  open: false,
  tab: 'chat',
  thinking: false,
  listening: false,
  messages: [],
  toolboxes: [],

  // Closing ends voice capture: there is no way to stop it from a closed panel.
  setOpen: (open) => set(open ? { open } : { open, listening: false }),
  toggle: () =>
    set((state) => (state.open ? { open: false, listening: false } : { open: true })),
  // Capture belongs to the Voice tab, so leaving the tab ends it too.
  setTab: (tab) => set(tab === 'voice' ? { tab } : { tab, listening: false }),
  setThinking: (thinking) => set({ thinking }),
  setListening: (listening) => set({ listening }),
  setToolboxes: (toolboxes) => set({ toolboxes }),
  addMessage: (message) => {
    nextMessageId += 1
    const id = `m${nextMessageId}`
    set((state) => ({ messages: [...state.messages, { ...message, id }] }))
    return id
  },
}))
