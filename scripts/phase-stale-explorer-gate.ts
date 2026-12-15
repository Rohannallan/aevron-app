/**
 * Unit checks for stale EXPLORER gate resolution.
 * Run: npx tsx scripts/phase-stale-explorer-gate.ts
 */

import {
  evaluateStaleExplorerGateState,
  STALE_EXPLORER_GATE_MS,
} from '../lib/capture/stale-explorer-gate'

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg)
}

const now = Date.parse('2026-08-31T12:00:00.000Z')
const createdFresh = '2026-08-31T11:30:00.000Z'
const createdStale = '2026-08-31T08:00:00.000Z'

assert(
  !evaluateStaleExplorerGateState({
    gateStatus: 'SILENT',
    ideaStatus: 'connected',
    createdAt: createdStale,
    hasActiveSession: false,
    hasAssistantReplyInSessions: false,
    nowMs: now,
  }).explorerPending,
  'SILENT gate is not explorer pending'
)

assert(
  evaluateStaleExplorerGateState({
    gateStatus: 'EXPLORER',
    ideaStatus: 'connected',
    createdAt: createdFresh,
    hasActiveSession: false,
    hasAssistantReplyInSessions: false,
    nowMs: now,
    staleAfterMs: STALE_EXPLORER_GATE_MS,
  }).explorerPending &&
    !evaluateStaleExplorerGateState({
      gateStatus: 'EXPLORER',
      ideaStatus: 'connected',
      createdAt: createdFresh,
      hasActiveSession: false,
      hasAssistantReplyInSessions: false,
      nowMs: now,
      staleAfterMs: STALE_EXPLORER_GATE_MS,
    }).shouldDowngradeToSilent,
  'fresh EXPLORER should nudge but not downgrade'
)

assert(
  evaluateStaleExplorerGateState({
    gateStatus: 'EXPLORER',
    ideaStatus: 'connected',
    createdAt: createdStale,
    hasActiveSession: false,
    hasAssistantReplyInSessions: false,
    nowMs: now,
    staleAfterMs: STALE_EXPLORER_GATE_MS,
  }).shouldDowngradeToSilent,
  'stale EXPLORER with no session should downgrade'
)

assert(
  !evaluateStaleExplorerGateState({
    gateStatus: 'EXPLORER',
    ideaStatus: 'connected',
    createdAt: createdStale,
    hasActiveSession: true,
    hasAssistantReplyInSessions: false,
    nowMs: now,
    staleAfterMs: STALE_EXPLORER_GATE_MS,
  }).shouldDowngradeToSilent,
  'active session blocks downgrade'
)

console.log('PASS phase-stale-explorer-gate')
