import { getAnthropic } from '@/lib/anthropic/client'
import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  SessionState,
  StateDelta,
  SessionMessage,
} from '@/app/agents/explorer-types'
import {
  activeSessionTensions,
  mergeSessionTensions,
} from '@/lib/exploration/argument-ledger'
import { extractLastExplorerQuestion, applyExplicitReasoningPreference } from '@/app/agents/explorer-engagement'
import { RECENT_TURNS_TO_KEEP } from '@/lib/exploration/recent-messages'


const COMPRESSION_INTERVAL = 6
const FULL_TURNS_TO_KEEP = RECENT_TURNS_TO_KEEP
const MAX_COMPRESSED_TOKENS = 1600

const COMPRESSION_MODEL = 'claude-sonnet-4-6'

const PRESERVE_SENTENCE_PATTERNS = [
  /I think/i,
  /I believe/i,
  /the conclusion is/i,
  /I argue/i,
  /this means/i,
  /what about/i,
  /I'm not sure about/i,
  /the question is/i,
]

function dedupeAppend(existing: string[], additions: string[] | undefined): string[] {
  const validExisting = Array.isArray(existing) ? existing.filter((item) => typeof item === 'string' && item.trim()) : []
  if (!Array.isArray(additions) || !additions.length) return [...validExisting]
  const seen = new Set(validExisting)
  const merged = [...validExisting]
  for (const item of additions) {
    if (typeof item !== 'string' || !item.trim()) continue
    if (!seen.has(item)) {
      seen.add(item)
      merged.push(item)
    }
  }
  return merged
}

function mergeTopicsCircled(
  existing: Record<string, number>,
  delta: Record<string, number> | undefined
): Record<string, number> {
  if (!delta) return { ...existing }
  const merged = { ...existing }
  for (const [key, count] of Object.entries(delta)) {
    if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) continue
    merged[key] = (merged[key] ?? 0) + count
  }
  return merged
}

function splitSentences(text: string): string[] {
  const matches = text.match(/[^.!?\n]+(?:[.!?]+|\n|$)/g)
  return matches?.map((s) => s.trim()).filter(Boolean) ?? [text.trim()]
}

function stripMarkdownFences(text: string): string {
  return text.replace(/```[\w]*\n?|\n?```/g, '').trim()
}

function formatTranscript(messages: SessionMessage[]): string {
  return messages
    .map((m) => `Turn ${m.turn_number} [${m.role}]: ${m.content}`)
    .join('\n')
}

export function initSessionState(): SessionState {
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
    pending_silence_proposal: null,
    pending_action_item_proposal: null,
    pending_pipeline_followups: [],
    thread_centroid_precheck: null,
  }
}

export function updateStateFromDelta(state: SessionState, delta: StateDelta, turnNumber: number | null = null): SessionState {
  if (!delta || typeof delta !== 'object' || Array.isArray(delta)) return state
  const tensions = mergeSessionTensions(
    state.tensions ?? [],
    delta.tensions,
    delta.contradictions_flagged,
    turnNumber
  )
  return {
    current_focus: delta.current_focus === null || typeof delta.current_focus === 'string'
      ? delta.current_focus : state.current_focus,
    positions_taken: dedupeAppend(state.positions_taken, delta.positions_taken),
    topics_circled: mergeTopicsCircled(state.topics_circled, delta.topics_circled),
    // Kept as a compatibility projection for consumers not yet migrated to
    // the argument ledger. It contains only evidence-complete active issues.
    contradictions_flagged: activeSessionTensions(tensions).map((item) => item.summary),
    tensions,
    world_graph_contradictions: dedupeAppend(
      state.world_graph_contradictions ?? [],
      delta.world_graph_contradictions
    ),
    connections_surfaced: dedupeAppend(state.connections_surfaced, delta.connections_surfaced),
    key_conclusions: dedupeAppend(state.key_conclusions, delta.key_conclusions),
    compressed_history: state.compressed_history,
    compression_turn: state.compression_turn,
    compression_through_turn: state.compression_through_turn ?? 0,
    last_explorer_question: state.last_explorer_question,
    explorer_question_ignored_count: state.explorer_question_ignored_count,
    abandoned_threads: state.abandoned_threads,
    user_requested_no_challenge: state.user_requested_no_challenge,
    pending_surfacing: state.pending_surfacing,
    domain_expertise_block: state.domain_expertise_block ?? null,
    finance_live_pack: state.finance_live_pack ?? null,
    // Server-owned — never overwritten by model state_delta
    pending_silence_proposal: state.pending_silence_proposal ?? null,
    pending_action_item_proposal: state.pending_action_item_proposal ?? null,
    pending_pipeline_followups: state.pending_pipeline_followups ?? [],
    thread_centroid_precheck: state.thread_centroid_precheck ?? null,
  }
}

/**
 * Reconstruct all transcript-derived state after edit/regenerate. Server-owned
 * session context is preserved, while deleted turns cannot survive in the
 * cognitive state or compressed history.
 */
export function rebuildStateFromMessages(
  previousState: SessionState,
  messages: SessionMessage[]
): SessionState {
  let rebuilt = initSessionState()
  rebuilt = {
    ...rebuilt,
    domain_expertise_block: previousState.domain_expertise_block ?? null,
    // This cache may have been selected by a removed turn's entity or task.
    // Refetch it when needed rather than carrying ghost context into a revision.
    finance_live_pack: null,
  }

  const ordered = [...messages].sort((a, b) => {
    if (a.turn_number !== b.turn_number) return a.turn_number - b.turn_number
    if (a.role === b.role) return a.created_at.localeCompare(b.created_at)
    return a.role === 'user' ? -1 : 1
  })

  for (const message of ordered) {
    if (message.role === 'user') rebuilt = applyExplicitReasoningPreference(rebuilt, message.content)
    if (
      message.role !== 'assistant' ||
      !message.state_delta ||
      message.stream_status === 'partial' ||
      message.stream_status === 'streaming'
    ) {
      continue
    }
    rebuilt = updateStateFromDelta(rebuilt, message.state_delta, message.turn_number)
  }

  const lastCompleteAssistant = [...ordered]
    .reverse()
    .find(
      (message) =>
        message.role === 'assistant' &&
        message.stream_status !== 'partial' &&
        message.stream_status !== 'streaming' &&
        message.content.trim().length > 0
    )
  rebuilt.last_explorer_question = lastCompleteAssistant
    ? extractLastExplorerQuestion(lastCompleteAssistant.content)
    : null

  return rebuilt
}

export function shouldCompress(turnNumber: number, compressionTurn: number): boolean {
  return turnNumber - compressionTurn >= COMPRESSION_INTERVAL && turnNumber > FULL_TURNS_TO_KEEP
}

export function extractBeforeCompressing(messages: SessionMessage[]): string[] {
  const preserved: string[] = []
  const seen = new Set<string>()

  for (const message of messages) {
    for (const sentence of splitSentences(message.content)) {
      if (PRESERVE_SENTENCE_PATTERNS.some((pattern) => pattern.test(sentence)) && !seen.has(sentence)) {
        seen.add(sentence)
        preserved.push(sentence)
      }
    }
  }

  return preserved
}

export async function compressMessages(messages: SessionMessage[]): Promise<string> {
  const transcript = formatTranscript(messages)

  const systemPrompt = `You compress conversation history for an AI reasoning session. Your output will replace the original turns in the context window — it must preserve everything that would affect future reasoning.

Organize the memory under these headings: Objective; Definitions and notation; Current claims and assumptions; Established conclusions; Active questions; Resolved or rejected issues; Relevant examples and sources.
Preserve mathematical qualifications, quantifiers, scope, and counterexamples. Attribute claims to the correct speaker and include their turn numbers. A suggested tension is not an established contradiction. Record the explanation when an issue was resolved or a model interpretation rejected, so it is not raised again. Later corrections supersede earlier statements. Do not convert a source quotation into the user's belief.
Remove filler and compress repetition. Omit empty headings. Use at most ${MAX_COMPRESSED_TOKENS} tokens; prioritize definitions, qualifications, corrections, and resolutions over incidental connections.`

  try {
    const response = await getAnthropic().messages.create({
      model: COMPRESSION_MODEL,
      max_tokens: MAX_COMPRESSED_TOKENS + 200,
      system: systemPrompt,
      messages: [{ role: 'user', content: transcript }],
    })

    const text = response.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('')

    if (response.stop_reason === 'max_tokens' || !text.trim()) {
      throw new Error('Incomplete conversation compression')
    }
    return stripMarkdownFences(text)
  } catch (error) {
    console.error('[explorer-state] compressMessages failed:', error)

    throw error
  }
}

export async function persistState(
  sessionId: string,
  state: SessionState,
  supabase: SupabaseClient
): Promise<void> {
  try {
    const { error } = await supabase
      .from('exploration_sessions')
      .update({ state, updated_at: new Date().toISOString() })
      .eq('id', sessionId)

    if (error) {
      console.error('[explorer-state] persistState failed:', error.message)
    }
  } catch (error) {
    console.error('[explorer-state] persistState failed:', error)
  }
}

export async function runCompressionIfDue(
  sessionId: string,
  turnNumber: number,
  state: SessionState,
  allMessages: SessionMessage[]
): Promise<SessionState> {
  if (!shouldCompress(turnNumber, state.compression_turn)) {
    return state
  }

  const compressThroughTurn = turnNumber - FULL_TURNS_TO_KEEP
  const messagesToCompress = allMessages.filter((m) => m.turn_number <= compressThroughTurn)

  if (messagesToCompress.length === 0) {
    return state
  }

  let compressed: string
  try {
    compressed = await compressMessages(messagesToCompress)
  } catch {
    // Keep the old checkpoint: the next turn will include all uncovered rows.
    return state
  }
  const newState = {
    ...state,
    compressed_history: compressed,
    compression_turn: turnNumber,
    compression_through_turn: compressThroughTurn,
  }

  // The caller commits this checkpoint with the response and its state.
  console.log(`[explorer-state] compression ran at turn=${turnNumber}`)

  return newState
}
