'use client'

/**
 * Lightweight trust acknowledgment after connection ownability actions.
 * Fire via `emitConnectionTrustNote(kind)`.
 */

export type ConnectionTrustKind =
  | 'dismiss'
  | 'form'
  | 'pin'
  | 'unpin'
  | 'helpful'
  | 'rewire'
  | 'reparent'
  | 'exclude'
  | 'include'

const EVENT = 'aevron:connection-trust'

const MESSAGES: Record<ConnectionTrustKind, string> = {
  dismiss: "Noted — I'll be pickier on similar links",
  form: "Noted — I'll look for more like this",
  pin: "Noted — I'll keep this one",
  unpin: 'Noted',
  helpful: 'Noted',
  rewire: 'Noted — connection updated',
  reparent: 'Noted — hierarchy updated',
  exclude: "Noted — I'll leave this off agent context",
  include: 'Noted — back in agent context',
}

export function emitConnectionTrustNote(kind: ConnectionTrustKind) {
  if (typeof window === 'undefined') return
  const message = MESSAGES[kind]
  window.dispatchEvent(
    new CustomEvent(EVENT, { detail: { kind, message } })
  )
}

export function connectionTrustEventName() {
  return EVENT
}

export function messageForTrustKind(kind: ConnectionTrustKind): string {
  return MESSAGES[kind]
}
