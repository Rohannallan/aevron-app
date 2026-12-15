import type { SessionState } from '@/app/agents/explorer-types'
import type { Engagement } from '@/app/agents/explorer-turn-types'
import { normalizeSessionTensions } from '@/lib/exploration/argument-ledger'

const PIVOT_ABANDON_THRESHOLD = 2
const NON_ANSWERED_ABANDON_THRESHOLD = 3

/** Normalize session state loaded from DB — older sessions may lack new fields. */
export function normalizeSessionState(state: SessionState | null | undefined): SessionState {
  if (!state) {
    return {
      current_focus: null,
      positions_taken: [],
      topics_circled: {},
      contradictions_flagged: [],
      tensions: [],
      world_graph_contradictions: [],
      connections_surfaced: [],
      key_conclusions: [],
      compressed_history: null,
      compression_turn: 0,
      compression_through_turn: 0,
      last_explorer_question: null,
      explorer_question_ignored_count: 0,
      abandoned_threads: [],
      user_requested_no_challenge: false,
      pending_surfacing: [],
      domain_expertise_block: null,
      finance_live_pack: null,
      pending_silence_proposal: null,
      pending_action_item_proposal: null,
      pending_pipeline_followups: [],
      thread_centroid_precheck: null,
    }
  }
  const tensions = normalizeSessionTensions(
    state.tensions,
    state.contradictions_flagged
  )
  return {
    current_focus: state.current_focus ?? null,
    positions_taken: state.positions_taken ?? [],
    topics_circled: state.topics_circled ?? {},
    contradictions_flagged: tensions
      .filter((item) => item.status === 'active' || item.status === 'reopened')
      .map((item) => item.summary),
    tensions,
    world_graph_contradictions: state.world_graph_contradictions ?? [],
    connections_surfaced: state.connections_surfaced ?? [],
    key_conclusions: state.key_conclusions ?? [],
    compressed_history: state.compressed_history ?? null,
    compression_turn: state.compression_turn ?? 0,
    compression_through_turn: state.compressed_history
      ? state.compression_through_turn ?? Math.max(0, (state.compression_turn ?? 0) - 8)
      : 0,
    last_explorer_question: state.last_explorer_question ?? null,
    explorer_question_ignored_count: state.explorer_question_ignored_count ?? 0,
    abandoned_threads: state.abandoned_threads ?? [],
    user_requested_no_challenge: state.user_requested_no_challenge ?? false,
    pending_surfacing: state.pending_surfacing ?? [],
    domain_expertise_block: state.domain_expertise_block ?? null,
    finance_live_pack: state.finance_live_pack ?? null,
    pending_silence_proposal: state.pending_silence_proposal ?? null,
    pending_action_item_proposal: state.pending_action_item_proposal ?? null,
    pending_pipeline_followups: state.pending_pipeline_followups ?? [],
    thread_centroid_precheck: state.thread_centroid_precheck ?? null,
  }
}

export function extractLastExplorerQuestion(assistantContent: string): string | null {
  const trimmed = assistantContent.trim()
  if (!trimmed) return null

  const sentences = trimmed.match(/[^.!?\n]+[.!?]?/g) ?? [trimmed]
  for (let i = sentences.length - 1; i >= 0; i--) {
    const sentence = sentences[i].trim()
    if (sentence.endsWith('?')) {
      return sentence
    }
  }
  return null
}

export function applyEngagementToState(
  state: SessionState,
  engagement: Engagement | null,
  turnNumber: number
): SessionState {
  if (!engagement || !state.last_explorer_question) {
    return state
  }

  const next = { ...state, abandoned_threads: [...state.abandoned_threads] }

  if (engagement === 'engaged') {
    next.explorer_question_ignored_count = 0
    return next
  }

  next.explorer_question_ignored_count += 1

  const threshold =
    engagement === 'pivoted' ? PIVOT_ABANDON_THRESHOLD : NON_ANSWERED_ABANDON_THRESHOLD

  if (
    next.explorer_question_ignored_count >= threshold &&
    state.last_explorer_question &&
    !next.abandoned_threads.some((t) => t.topic === state.last_explorer_question)
  ) {
    next.abandoned_threads.push({
      topic: state.last_explorer_question,
      abandoned_at_turn: turnNumber,
      inline_used: false,
    })
    next.explorer_question_ignored_count = 0
    next.last_explorer_question = null
  }

  return next
}

export function applyPostTurnExplorerQuestion(
  state: SessionState,
  assistantContent: string
): SessionState {
  const question = extractLastExplorerQuestion(assistantContent)
  return { ...state, last_explorer_question: question, explorer_question_ignored_count: 0 }
}

/** An explicit invitation to test restores challenge after an earlier opt-out. */
export function applyExplicitReasoningPreference(state: SessionState, message: string): SessionState {
  if (/\b(?:do not|don't|stop)\s+(?:push(?:ing)?|challeng(?:e|ing))\b|\bjust listen\b/i.test(message)) {
    return { ...state, user_requested_no_challenge: true }
  }
  if (/\b(?:please |now )?(?:challenge (?:me|this|my)|push back|stress[- ]test|test (?:my|this) (?:argument|claim|proof)|where am I wrong)\b/i.test(message) &&
      !/\b(?:do not|don't|not asking you to|stop)\b/i.test(message)) {
    return { ...state, user_requested_no_challenge: false }
  }
  return state
}

export function applyUserNoChallengeFlag(
  state: SessionState,
  requested: boolean
): SessionState {
  if (!requested) return state
  return { ...state, user_requested_no_challenge: true }
}
