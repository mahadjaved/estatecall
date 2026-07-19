'use client'

import { create } from 'zustand'

interface ChatWidgetState {
  isOpen: boolean
  toggle: () => void
  open: () => void
  close: () => void
}

export const useChatWidgetStore = create<ChatWidgetState>((set) => ({
  isOpen: false,
  toggle: () => set((state) => ({ isOpen: !state.isOpen })),
  open: () => set({ isOpen: true }),
  close: () => set({ isOpen: false }),
}))
