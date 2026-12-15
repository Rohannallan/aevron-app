'use client'

import { useEffect, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { edgesHaveEndpoints } from '@/lib/dashboard/wire-edges'
import { canRetryEdgeBootstrap, useAppStore } from '@/lib/stores/app-store'
import DeployVersionWatcher from '@/components/DeployVersionWatcher'
import LoadStateWatchdog from '@/components/LoadStateWatchdog'
import { persistReturningUserName } from '@/lib/utils/returning-user'

const PUBLIC_PATHS = new Set(['/login', '/signup', '/welcome/name', '/'])

const MAIN_APP_PREFIXES = [
  '/dashboard',
  '/graph',
  '/synthesis',
  '/archive',
  '/deleted',
  '/settings',
] as const

function isMainAppRoute(pathname: string) {
  return MAIN_APP_PREFIXES.some(prefix => pathname.startsWith(prefix))
}

type Props = {
  children: ReactNode
  userId: string | null
  userEmail: string
  userDisplayName: string
}

/**
 * Global shell: deploy watcher + lazy bootstrap only when entering a main route
 * without hydrated data (e.g. deep link). Main routes hydrate via MainAppHydrator.
 * Does not re-bootstrap on every in-app navigation when the store is already ready.
 */
export default function AppStoreProvider({ children, userId, userDisplayName }: Props) {
  const pathname = usePathname()
  const isPublic = PUBLIC_PATHS.has(pathname)
  const isExploration = pathname.startsWith('/exploration')

  useEffect(() => {
    if (userDisplayName) persistReturningUserName(userDisplayName)
  }, [userDisplayName])

  useEffect(() => {
    if (!userId || isPublic || isExploration) return

    const state = useAppStore.getState()

    // Main routes: MainAppHydrator owns hydrate. Only repair missing edges in background.
    if (isMainAppRoute(pathname)) {
      if (
        state.userId === userId &&
        state.loadState === 'ready' &&
        !edgesHaveEndpoints(state.edges ?? []) &&
        canRetryEdgeBootstrap()
      ) {
        void useAppStore.getState().bootstrap(userId, { silent: true })
      }
      return
    }

    // Non-main authenticated routes (rare): warm store if still idle.
    if (state.loadState === 'idle') {
      void useAppStore.getState().bootstrap(userId)
    }
  }, [userId, isPublic, isExploration, pathname])

  return (
    <>
      <DeployVersionWatcher />
      <LoadStateWatchdog userId={userId} />
      {children}
    </>
  )
}
