/**
 * Silence synthesis — Explorer-originated contributions onto capture threads.
 * Triggers:
 *   1. turn text materially addresses an active thread's live_question
 *      (similarity ≥ THREAD_SILENCE_LIVE_QUESTION_MIN_SIMILARITY)
 *   2. turn touches an at-risk thread (Phase 2) — same similarity machinery,
 *      match floor = THREAD_CROSS_LINK_LAYER1_MIN ("topically adjacent" —
 *      Layer-1 match floor 0.65 sits in a dead band for text-embedding-3-small
 *      paraphrases, which jump ~0.59 → ~0.89; cross-link floor is the existing
 *      "touches this arc" constant that real scores actually reach)
 * Gate: same defaultAcceptEnabled rail as capture-side confirm (surface only).
 * Accept: full capture pipeline + confirmThreadAssignment(assignmentSource: 'explorer').
 * Dismiss / ignore: no writes.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { createIdeaEmbedding } from '@/app/agents/tagger'
import { mintFormIdea } from '@/lib/capture/mint-form-idea'
import { computeThreadRoutingAccuracy } from '@/lib/threads/accuracy'
import {
  THREAD_CROSS_LINK_LAYER1_MIN,
  THREAD_SILENCE_LIVE_QUESTION_MIN_SIMILARITY,
} from '@/lib/threads/constants'
import { cosineSimilarity } from '@/lib/threads/math'
import { threadAnchorQuestion } from '@/lib/threads/research-injection'
import { computeThreadRiskBatch } from '@/lib/threads/risk'
import { loadWorldClockForUser } from '@/lib/world-clock'
import type { ThreadActivityEntry } from '@/lib/threads/types'

export type SilenceTriggerKind = 'live_question' | 'at_risk'

export type SilenceSynthesisMatch = {
  thread_id: string
  thread_title: string
  live_question: string
  similarity: number
  trigger: SilenceTriggerKind
}

export type SilenceSynthesisCheckResult = {
  /** Best match above threshold, or null. */
  match: SilenceSynthesisMatch | null
  /** Every candidate live_question check (including below threshold). */
  scores: Array<{
    thread_id: string
    thread_title: string
    live_question: string | null
    similarity: number | null
    at_risk?: boolean
    skipped_reason?: string
  }>
}

export type PendingSilenceProposal = {
  thread_id: string
  thread_title: string
  live_question: string
  contribution_text: string
  proposed_at_turn: number
  similarity: number
}

/**
 * Embed turn + each candidate live_question; log every raw similarity.
 * Candidates typically = brief.active (+ quiet at-risk). Never delivered/archived.
 */
export async function evaluateSilenceSynthesisTrigger(
  turnContent: string,
  candidateThreads: ThreadActivityEntry[],
  opts?: {
    /** thread_id → atRisk from computeThreadRisk (Phase 1). */
    atRiskByThreadId?: Map<string, boolean>
  }
): Promise<SilenceSynthesisCheckResult> {
  const scores: SilenceSynthesisCheckResult['scores'] = []
  const trimmed = turnContent.trim()
  if (!trimmed || candidateThreads.length === 0) {
    return { match: null, scores }
  }

  const atRiskBy = opts?.atRiskByThreadId ?? new Map<string, boolean>()

  const turnEmbedding = await createIdeaEmbedding(trimmed)
  if (!turnEmbedding?.length) {
    console.log(
      `[threads/silence] similarity_check skipped reason=turn_embed_failed candidates=${candidateThreads.length}`
    )
    for (const t of candidateThreads) {
      scores.push({
        thread_id: t.thread_id,
        thread_title: t.title,
        live_question: t.live_question,
        similarity: null,
        at_risk: atRiskBy.get(t.thread_id) === true,
        skipped_reason: 'turn_embed_failed',
      })
    }
    return { match: null, scores }
  }

  let best: SilenceSynthesisMatch | null = null

  for (const thread of candidateThreads) {
    const atRisk = atRiskBy.get(thread.thread_id) === true
    const live = threadAnchorQuestion(thread) ?? ''
    if (!live) {
      scores.push({
        thread_id: thread.thread_id,
        thread_title: thread.title,
        live_question: thread.live_question,
        similarity: null,
        at_risk: atRisk,
        skipped_reason: 'no_anchor_question',
      })
      console.log(
        `[threads/silence] similarity thread=${thread.thread_id} title=${JSON.stringify(thread.title)} similarity=null skipped=no_anchor_question at_risk=${atRisk}`
      )
      continue
    }

    const qEmb = await createIdeaEmbedding(live)
    if (!qEmb?.length) {
      scores.push({
        thread_id: thread.thread_id,
        thread_title: thread.title,
        live_question: live,
        similarity: null,
        at_risk: atRisk,
        skipped_reason: 'live_question_embed_failed',
      })
      console.log(
        `[threads/silence] similarity thread=${thread.thread_id} title=${JSON.stringify(thread.title)} similarity=null skipped=live_question_embed_failed at_risk=${atRisk}`
      )
      continue
    }

    const similarity = cosineSimilarity(turnEmbedding, qEmb)
    scores.push({
      thread_id: thread.thread_id,
      thread_title: thread.title,
      live_question: live,
      similarity,
      at_risk: atRisk,
    })
    // Required: log every check's raw score regardless of threshold.
    console.log(
      `[threads/silence] similarity thread=${thread.thread_id} title=${JSON.stringify(thread.title)} similarity=${similarity.toFixed(4)} threshold=${THREAD_SILENCE_LIVE_QUESTION_MIN_SIMILARITY} at_risk_floor=${THREAD_CROSS_LINK_LAYER1_MIN} at_risk=${atRisk} live_q=${JSON.stringify(live.slice(0, 120))}`
    )

    const liveQuestionHit =
      similarity >= THREAD_SILENCE_LIVE_QUESTION_MIN_SIMILARITY
    const atRiskHit = atRisk && similarity >= THREAD_CROSS_LINK_LAYER1_MIN

    if (!liveQuestionHit && !atRiskHit) continue

    // Prefer live_question trigger when both qualify; otherwise at_risk.
    // Among candidates, keep the highest similarity.
    const trigger: SilenceTriggerKind = liveQuestionHit
      ? 'live_question'
      : 'at_risk'
    if (!best || similarity > best.similarity) {
      best = {
        thread_id: thread.thread_id,
        thread_title: thread.title,
        live_question: live,
        similarity,
        trigger,
      }
    } else if (
      best &&
      Math.abs(similarity - best.similarity) < 1e-9 &&
      liveQuestionHit &&
      best.trigger === 'at_risk'
    ) {
      best = {
        thread_id: best.thread_id,
        thread_title: best.thread_title,
        live_question: best.live_question,
        similarity: best.similarity,
        trigger: 'live_question',
      }
    }
  }

  if (best) {
    console.log(
      `[threads/silence] match thread=${best.thread_id} trigger=${best.trigger} similarity=${best.similarity.toFixed(4)}`
    )
  }

  return { match: best, scores }
}

/**
 * Gate check before surfacing. Open gate = allowed to propose only —
 * never auto-accepts (distinct from capture-side timeout_accept).
 * Same accuracy gate for live_question and at_risk triggers — no separate trust path.
 */
export async function resolveSilenceSynthesisProposal(args: {
  supabase: SupabaseClient
  userId: string
  turnContent: string
  /** Usually brief.active; caller may also pass quiet at-risk entries. */
  activeThreads: ThreadActivityEntry[]
  /** Optional quiet threads — at-risk ones are merged into the candidate set. */
  quietThreads?: ThreadActivityEntry[]
  sessionId?: string
  turnNumber?: number
}): Promise<{
  proposal: SilenceSynthesisMatch | null
  gateOpen: boolean
  gateReason: string
  check: SilenceSynthesisCheckResult
}> {
  const byId = new Map<string, ThreadActivityEntry>()
  for (const t of args.activeThreads) byId.set(t.thread_id, t)
  for (const t of args.quietThreads ?? []) {
    if (!byId.has(t.thread_id)) byId.set(t.thread_id, t)
  }
  const candidates = [...byId.values()]

  const clock = await loadWorldClockForUser(args.supabase, args.userId)
  const riskById = await computeThreadRiskBatch(
    args.supabase,
    candidates.map((t) => t.thread_id),
    clock
  )
  const atRiskByThreadId = new Map<string, boolean>()
  for (const [id, risk] of riskById) {
    atRiskByThreadId.set(id, risk.atRisk === true)
  }

  // Quiet candidates only participate when at-risk (active list already included).
  const activeIds = new Set(args.activeThreads.map((t) => t.thread_id))
  const silenceCandidates = candidates.filter((t) => {
    if (activeIds.has(t.thread_id)) return true
    return atRiskByThreadId.get(t.thread_id) === true
  })

  const check = await evaluateSilenceSynthesisTrigger(
    args.turnContent,
    silenceCandidates,
    { atRiskByThreadId }
  )

  if (!check.match) {
    console.log(
      `[threads/silence] no_match session=${args.sessionId ?? '?'} turn=${args.turnNumber ?? '?'} checked=${check.scores.length}`
    )
    return {
      proposal: null,
      gateOpen: false,
      gateReason: 'no_similarity_match',
      check,
    }
  }

  const accuracy = await computeThreadRoutingAccuracy(args.supabase, args.userId)
  console.log(
    `[threads/silence] gate session=${args.sessionId ?? '?'} turn=${args.turnNumber ?? '?'} defaultAcceptEnabled=${accuracy.defaultAcceptEnabled} reason=${JSON.stringify(accuracy.reason)} match_thread=${check.match.thread_id} trigger=${check.match.trigger} similarity=${check.match.similarity.toFixed(4)}`
  )

  if (!accuracy.defaultAcceptEnabled) {
    // Stay completely silent — feature does not exist for this user yet.
    return {
      proposal: null,
      gateOpen: false,
      gateReason: accuracy.reason,
      check,
    }
  }

  return {
    proposal: check.match,
    gateOpen: true,
    gateReason: accuracy.reason,
    check,
  }
}

/**
 * Instruct Sonnet to set state_delta.thread_proposal — not to write proposal prose.
 * A separate client UI element surfaces the proposal; reply text is never modified.
 */
export function buildSilenceProposalTurnInstruction(
  match: SilenceSynthesisMatch
): string {
  const payload = JSON.stringify({
    thread_id: match.thread_id,
    thread_title: match.thread_title,
  })
  const why =
    match.trigger === 'at_risk'
      ? `The thinker's message touches their at-risk capture thread "${match.thread_title}" (open tensions aging / stalled resolution; live_question: "${match.live_question}").`
      : `The thinker's message materially addresses the live question on their capture thread "${match.thread_title}" (live_question: "${match.live_question}").`
  return `SILENCE SYNTHESIS (mandatory this turn — state_delta flag only):
${why}
In <state_delta>, set "thread_proposal" to exactly this object (copy verbatim):
${payload}
Do NOT write any "add it to your thread" / "belongs on your thread" sentence in the visible reply — a separate UI element surfaces the proposal from thread_proposal. Finish a normal substantive reply, then emit a complete <state_delta> including that field.`
}

export type SilenceProposalDelta = {
  thread_id: string
  thread_title: string
} | null

/**
 * Read thread_proposal from parsed state_delta. When `expected` is provided,
 * require matching thread_id (server trigger is source of truth for which arc).
 */
export function readSilenceProposalFromDelta(
  delta: { thread_proposal?: SilenceProposalDelta } | null | undefined,
  expected: SilenceSynthesisMatch | null
): {
  proposal: { thread_id: string; thread_title: string } | null
  outcome: 'ok' | 'absent' | 'malformed' | 'id_mismatch' | 'no_trigger'
} {
  if (!expected) {
    return { proposal: null, outcome: 'no_trigger' }
  }
  const raw = delta?.thread_proposal
  if (raw == null) {
    return { proposal: null, outcome: 'absent' }
  }
  if (
    typeof raw !== 'object' ||
    typeof raw.thread_id !== 'string' ||
    typeof raw.thread_title !== 'string' ||
    !raw.thread_id.trim() ||
    !raw.thread_title.trim()
  ) {
    return { proposal: null, outcome: 'malformed' }
  }
  if (raw.thread_id !== expected.thread_id) {
    return { proposal: null, outcome: 'id_mismatch' }
  }
  return {
    proposal: {
      thread_id: raw.thread_id,
      thread_title: raw.thread_title.trim(),
    },
    outcome: 'ok',
  }
}

/**
 * Build pending silence proposal when state_delta.thread_proposal was set.
 * Does not modify reply text — surfacing is a separate client UI element.
 */
export function applySilenceProposalFromStateDelta(args: {
  delta: { thread_proposal?: SilenceProposalDelta } | null | undefined
  expected: SilenceSynthesisMatch | null
  contributionText: string
  turnNumber: number
}): {
  pending: PendingSilenceProposal | null
  outcome: 'pending_set' | 'flag_missed' | 'malformed' | 'id_mismatch' | 'no_trigger'
} {
  const read = readSilenceProposalFromDelta(args.delta, args.expected)
  if (read.outcome === 'no_trigger') {
    return { pending: null, outcome: 'no_trigger' }
  }
  if (read.outcome !== 'ok' || !read.proposal || !args.expected) {
    return {
      pending: null,
      outcome:
        read.outcome === 'absent'
          ? 'flag_missed'
          : read.outcome === 'malformed'
            ? 'malformed'
            : 'id_mismatch',
    }
  }

  return {
    pending: {
      thread_id: args.expected.thread_id,
      thread_title: args.expected.thread_title,
      live_question: args.expected.live_question,
      contribution_text: args.contributionText,
      proposed_at_turn: args.turnNumber,
      similarity: args.expected.similarity,
    },
    outcome: 'pending_set',
  }
}

/**
 * Clear pending silence proposal on the session (accept or dismiss).
 * Returns the prior pending value, or null if none.
 */
export async function clearPendingSilenceProposal(
  supabase: SupabaseClient,
  sessionId: string
): Promise<PendingSilenceProposal | null> {
  const { data: session, error } = await supabase
    .from('exploration_sessions')
    .select('state')
    .eq('id', sessionId)
    .maybeSingle()
  if (error || !session) return null

  const state = (session.state ?? {}) as Record<string, unknown>
  const prior =
    (state.pending_silence_proposal as PendingSilenceProposal | null | undefined) ??
    null
  if (!prior) return null

  const { error: updateError } = await supabase
    .from('exploration_sessions')
    .update({
      state: { ...state, pending_silence_proposal: null },
      updated_at: new Date().toISOString(),
    })
    .eq('id', sessionId)
  if (updateError) {
    console.error('[threads/silence] clear_pending_failed:', updateError.message)
    return prior
  }
  return prior
}

/**
 * Full real capture of the contribution, then confirm onto the matched thread.
 * Uses the normal form capture pipeline (embed/tag/decomposer/connector) with
 * preassigned thread — skips capture-side propose/timeout panel entirely.
 */
export async function acceptSilenceSynthesisProposal(args: {
  supabase: SupabaseClient
  serviceClient: SupabaseClient
  userId: string
  proposal: PendingSilenceProposal
  accompanyingMessage?: string | null
}): Promise<{ ok: true; ideaId: string; accompanyingMessage?: string } | { ok: false; error: string }> {
  const { proposal, userId, supabase } = args
  const rawContent = proposal.contribution_text.trim()
  if (!rawContent) {
    return { ok: false, error: 'empty contribution' }
  }

  // ideas.source stays 'capture' (DB check); origin is thread_memberships.assignment_source='explorer'
  const minted = await mintFormIdea({
    supabase,
    userId,
    rawContent,
    isMarkedAsProject: false,
    source: 'capture',
    preassignedThread: {
      threadId: proposal.thread_id,
      assignmentSource: 'explorer',
    },
    schedulePipeline: 'await',
    outputAgentGate: 'SILENT',
  })

  if (!minted.ok) {
    console.error('[threads/silence] idea insert failed:', minted.error)
    return { ok: false, error: minted.error }
  }

  console.log(
    `[threads/silence] accepted idea=${minted.ideaId} thread=${proposal.thread_id} source=explorer`
  )
  return {
    ok: true,
    ideaId: minted.ideaId,
    accompanyingMessage: args.accompanyingMessage?.trim() || undefined,
  }
}
