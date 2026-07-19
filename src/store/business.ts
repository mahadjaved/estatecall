'use client'

import { create } from 'zustand'

interface BusinessState {
  currentBusinessId: string | null
  setCurrentBusinessId: (id: string | null) => void
}

export const useBusinessStore = create<BusinessState>((set) => ({
  currentBusinessId: null,
  setCurrentBusinessId: (id) => set({ currentBusinessId: id }),
}))
