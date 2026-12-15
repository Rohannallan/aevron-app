'use client'

import { useEffect } from 'react'
import { useAuthStore } from '@/lib/stores/auth-store'

/**
 * Mount on login/signup so any cached Zustand page data from a prior session
 * is cleared before the user authenticates again.
 */
export default function AuthPageEffects() {
  useEffect(() => {
    useAuthStore.getState().clearSession()
  }, [])

  return null
}
