import { create } from 'zustand'
import type { User } from '@/lib/api'

// Token lives in memory only (not localStorage) per security requirement.
// The refresh token is handled via httpOnly cookie by the server.
interface AuthState {
  user: User | null
  accessToken: string | null
  setAuth: (user: User, token: string) => void
  setUser: (user: User) => void
  clearAuth: () => void
  isAuthenticated: () => boolean
}

export const useAuthStore = create<AuthState>()((set, get) => ({
  user: null,
  accessToken: null,
  setAuth: (user, token) => {
    set({ user, accessToken: token })
  },
  setUser: (user) => {
    set({ user })
  },
  clearAuth: () => {
    set({ user: null, accessToken: null })
  },
  isAuthenticated: () => !!get().accessToken,
}))
