'use client'

import { useEffect, useRef } from 'react'
import { toast } from 'sonner'

/** Baked into the client bundle at build time (see next.config.ts). */
const CLIENT_BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID ?? 'dev'

const CHECK_INTERVAL_MS = 60_000

/**
 * Detects when a new Vercel deployment is live while the user still has an old tab open.
 * Prompts a one-time refresh so they load new JS and a fresh Zustand bootstrap.
 */
export default function DeployVersionWatcher() {
  const notified = useRef(false)

  useEffect(() => {
    let cancelled = false

    async function checkForNewDeploy() {
      if (cancelled || notified.current) return
      try {
        const res = await fetch('/api/build-id', { cache: 'no-store' })
        if (!res.ok || cancelled) return
        const body = (await res.json()) as { buildId?: string }
        const serverBuildId = body.buildId
        if (!serverBuildId || serverBuildId === CLIENT_BUILD_ID) return

        notified.current = true
        toast('A new version of Aevron is available', {
          description: 'Refresh to load the latest app and data.',
          duration: Infinity,
          action: {
            label: 'Refresh',
            onClick: () => window.location.reload(),
          },
        })
      } catch {
        // Offline or transient error — skip
      }
    }

    const onVisible = () => {
      if (document.visibilityState === 'visible') void checkForNewDeploy()
    }

    void checkForNewDeploy()
    window.addEventListener('focus', onVisible)
    document.addEventListener('visibilitychange', onVisible)
    const intervalId = window.setInterval(checkForNewDeploy, CHECK_INTERVAL_MS)

    return () => {
      cancelled = true
      window.removeEventListener('focus', onVisible)
      document.removeEventListener('visibilitychange', onVisible)
      window.clearInterval(intervalId)
    }
  }, [])

  return null
}
