import { create } from 'zustand'
import { useAppStore } from '@/lib/stores/app-store'

export type AuthSession = {
  id: string
  email: string
}

type AuthState = {
  userId: string | null
  email: string | null
  setSession: (user: AuthSession) => void
  /** Wipes auth slice and all page stores (call on sign-out and unauthenticated routes). */
  clearSession: () => void
}

export const useAuthStore = create<AuthState>(set => ({
  userId: null,
  email: null,

  setSession: user => {
    set({ userId: user.id, email: user.email })
  },

  clearSession: () => {
    useAppStore.getState().reset()
    set({ userId: null, email: null })
  },
}))
