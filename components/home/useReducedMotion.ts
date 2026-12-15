'use client'

import { useSyncExternalStore } from 'react'

const QUERY = '(prefers-reduced-motion: reduce)'

function subscribe(onChange: () => void) {
  const mq = window.matchMedia(QUERY)
  mq.addEventListener('change', onChange)
  return () => mq.removeEventListener('change', onChange)
}

function getSnapshot() {
  return window.matchMedia(QUERY).matches
}

// Default to reduced on the server so animations never start before we have
// confirmed (on the client) that the user is comfortable with motion.
function getServerSnapshot() {
  return true
}

/**
 * Tracks `prefers-reduced-motion`. Returns `true` when motion should be reduced.
 */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
