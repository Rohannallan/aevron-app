'use client'

import { useEffect, useRef } from 'react'
import {
  resolveSessionIdleAbandonMs,
  resolveSessionIdleProposeMs,
  SESSION_IDLE_TICK_MS,
} from '@/lib/exploration/session-idle'

function eventFromClosingPrompt(target: EventTarget | null): boolean {
  return (
    target instanceof Element && Boolean(target.closest('[data-closing-prompt]'))
  )
}

function pageIsHidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden'
}

/**
 * Watch real interaction on the current session page. Propose after a genuine
 * idle stretch; abandon (caller runs /end) only if the idle proposal sits
 * unanswered *and the tab is hidden*. User-initiated closing prompts are paused
 * via `pauseIdle` so reading the End Session question is not treated as
 * abandonment. Streaming a reply also pauses via `pauseIdle` so a long turn
 * cannot burn the idle clock.
 */
export function useSessionIdleEnd(args: {
  enabled: boolean
  idleProposalVisible: boolean
  pauseIdle: boolean
  onPropose: () => void
  onContinue: () => void
  onAbandon: () => void
}) {
  const lastActivityRef = useRef(Date.now())
  const proposedAtRef = useRef<number | null>(null)
  const abandonArmedRef = useRef(false)
  const hiddenAtRef = useRef<number | null>(null)
  const argsRef = useRef(args)
  argsRef.current = args

  useEffect(() => {
    if (args.idleProposalVisible) {
      proposedAtRef.current = proposedAtRef.current ?? Date.now()
      abandonArmedRef.current = false
    } else {
      proposedAtRef.current = null
      abandonArmedRef.current = false
      lastActivityRef.current = Date.now()
    }
  }, [args.idleProposalVisible])

  useEffect(() => {
    if (!args.enabled) return

    const note = (event: Event) => {
      if (eventFromClosingPrompt(event.target)) return
      lastActivityRef.current = Date.now()
      if (argsRef.current.idleProposalVisible) {
        argsRef.current.onContinue()
      }
    }

    const types: Array<keyof DocumentEventMap> = [
      'pointerdown',
      'keydown',
      'scroll',
      'wheel',
      'touchstart',
      'input',
    ]
    for (const type of types) {
      document.addEventListener(type, note, { capture: true, passive: true })
    }

    const maybeAbandon = () => {
      const current = argsRef.current
      if (!current.enabled || current.pauseIdle) return
      if (!current.idleProposalVisible || !pageIsHidden() || abandonArmedRef.current) return
      const shownAt = proposedAtRef.current ?? Date.now()
      const hiddenAt = hiddenAtRef.current ?? shownAt
      const waited = Date.now() - Math.max(shownAt, hiddenAt)
      if (waited < resolveSessionIdleAbandonMs()) return
      abandonArmedRef.current = true
      current.onAbandon()
    }

    const tick = () => {
      const current = argsRef.current
      if (!current.enabled) return
      if (current.pauseIdle) {
        lastActivityRef.current = Date.now()
        return
      }
      const now = Date.now()
      if (current.idleProposalVisible) {
        maybeAbandon()
        return
      }
      if (now - lastActivityRef.current >= resolveSessionIdleProposeMs()) {
        current.onPropose()
      }
    }

    const onVisibility = () => {
      if (pageIsHidden()) {
        hiddenAtRef.current = Date.now()
        return
      }
      hiddenAtRef.current = null
    }
    if (pageIsHidden()) hiddenAtRef.current = Date.now()
    document.addEventListener('visibilitychange', onVisibility)

    const id = window.setInterval(tick, SESSION_IDLE_TICK_MS)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisibility)
      for (const type of types) {
        document.removeEventListener(type, note, { capture: true })
      }
    }
  }, [args.enabled])
}
