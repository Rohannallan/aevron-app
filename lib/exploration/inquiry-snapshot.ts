import type { SessionState, SessionTension } from '@/app/agents/explorer-types'
import { normalizeSessionTensions, activeSessionTensions, closedSessionTensions } from './argument-ledger'

export type InquirySnapshot = {
  focus: string | null
  conclusions: string[]
  active: SessionTension[]
  proposed: SessionTension[]
  closed: SessionTension[]
}

/** Deliberately exclude internal profile, pipeline, and tool state from the UI. */
export function buildInquirySnapshot(state: SessionState | null | undefined): InquirySnapshot {
  const tensions = normalizeSessionTensions(state?.tensions, state?.contradictions_flagged)
  const latestFirst = (items: SessionTension[]) => [...items].sort((a, b) =>
    (b.updated_at_turn ?? 0) - (a.updated_at_turn ?? 0) || a.id.localeCompare(b.id))
  return {
    focus: typeof state?.current_focus === 'string' ? state.current_focus.trim() || null : null,
    conclusions: Array.isArray(state?.key_conclusions)
      ? state.key_conclusions.filter((item) => typeof item === 'string' && item.trim()).slice(-5) : [],
    active: latestFirst(activeSessionTensions(tensions)),
    proposed: latestFirst(tensions.filter((item) => item.status === 'proposed')),
    closed: latestFirst(closedSessionTensions(tensions)),
  }
}
