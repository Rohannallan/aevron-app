'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { LOAD_STATE_WATCHDOG_MS } from '@/lib/stores/bootstrap-guards'
import { useAppStore } from '@/lib/stores/app-store'

const MAIN_PREFIXES = [
  '/dashboard',
  '/graph',
  '/synthesis',
  '/archive',
  '/deleted',
  '/settings',
] as const

function isMainAppRoute(pathname: string) {
  return MAIN_PREFIXES.some(
    prefix => pathname === prefix || pathname.startsWith(`${prefix}/`)
  )
}

/**
 * Safety net: if loadState stays idle/loading past the watchdog window,
 * force ready (when we have rows) or error with a recoverable message.
 * Prevents MotionRoot / DashboardClient from hanging on skeleton forever.
 */
export default function LoadStateWatchdog({ userId }: { userId: string | null }) {
  const pathname = usePathname()
  const loadState = useAppStore(s => s.loadState)

  useEffect(() => {
    if (!userId || !isMainAppRoute(pathname)) return
    if (loadState !== 'idle' && loadState !== 'loading') return

    const timer = setTimeout(() => {
      const state = useAppStore.getState()
      if (state.loadState !== 'idle' && state.loadState !== 'loading') return
      if (state.userId !== null && state.userId !== userId) return

      const hasIdeas = (state.activeIdeas?.length ?? 0) > 0
      console.warn(
        '[load-watchdog] clearing stuck loadState=%s after %dms (ideas=%d)',
        state.loadState,
        LOAD_STATE_WATCHDOG_MS,
        state.activeIdeas?.length ?? 0
      )

      if (hasIdeas) {
        useAppStore.setState({
          loadState: 'ready',
          error: null,
          userId,
        })
        // One silent repair attempt for missing edges.
        void useAppStore.getState().bootstrap(userId, { silent: true })
        return
      }

      useAppStore.setState({
        loadState: 'error',
        error: 'Loading took too long. Please try again.',
        userId,
      })
    }, LOAD_STATE_WATCHDOG_MS)

    return () => clearTimeout(timer)
  }, [userId, pathname, loadState])

  return null
}
