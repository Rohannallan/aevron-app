/** After Tier-1 completes, release EXPLORER gate to SILENT if no Explorer conversation started. */
export const STALE_EXPLORER_GATE_MS = 2 * 60 * 60 * 1000

const EXPLORER_GATE_STATUSES = new Set(['EXPLORER', 'session', 'hold'])

export type StaleExplorerGateState = {
  explorerPending: boolean
  shouldDowngradeToSilent: boolean
  hasActiveSession: boolean
  hasSubstantiveSession: boolean
  reason: 'explorer_never_started_stale' | 'explorer_abandoned_no_reply' | null
}

export function isExplorerGateStatus(status: string | null | undefined): boolean {
  if (!status) return false
  return EXPLORER_GATE_STATUSES.has(status)
}

export function evaluateStaleExplorerGateState(args: {
  gateStatus: string | null | undefined
  ideaStatus: string
  createdAt: string
  hasActiveSession: boolean
  hasAssistantReplyInSessions: boolean
  nowMs?: number
  staleAfterMs?: number
}): StaleExplorerGateState {
  const nowMs = args.nowMs ?? Date.now()
  const staleAfterMs = args.staleAfterMs ?? STALE_EXPLORER_GATE_MS

  if (!isExplorerGateStatus(args.gateStatus)) {
    return {
      explorerPending: false,
      shouldDowngradeToSilent: false,
      hasActiveSession: false,
      hasSubstantiveSession: false,
      reason: null,
    }
  }

  if (args.hasActiveSession) {
    return {
      explorerPending: true,
      shouldDowngradeToSilent: false,
      hasActiveSession: true,
      hasSubstantiveSession: false,
      reason: null,
    }
  }

  if (args.hasAssistantReplyInSessions) {
    return {
      explorerPending: true,
      shouldDowngradeToSilent: false,
      hasActiveSession: false,
      hasSubstantiveSession: true,
      reason: null,
    }
  }

  const tier1Ready =
    args.ideaStatus === 'connected' ||
    args.ideaStatus === 'held' ||
    args.ideaStatus === 'tagged'

  const ageMs = nowMs - new Date(args.createdAt).getTime()
  const shouldDowngradeToSilent = tier1Ready && ageMs >= staleAfterMs

  return {
    explorerPending: true,
    shouldDowngradeToSilent,
    hasActiveSession: false,
    hasSubstantiveSession: false,
    reason: shouldDowngradeToSilent ? 'explorer_never_started_stale' : null,
  }
}
