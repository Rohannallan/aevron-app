/**
 * Explorer-proposed action items (Phase 4).
 *
 * Detection: extends state_delta with action_item_proposal — NOT a new
 * classifier, NOT the thread-routing accuracy gate.
 *
 * Trust: every instance requires explicit accept. No auto-accept, no timeout
 * into acceptance, no shared accuracy gate. Permanently by design.
 *
 * Gate: only declared (Stage 4) threads. Skip before Sonnet judgment if no
 * declared thread is touched by this turn.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { createIdeaEmbedding } from '@/app/agents/tagger'
import { THREAD_CROSS_LINK_LAYER1_MIN } from '@/lib/threads/constants'
import { cosineSimilarity } from '@/lib/threads/math'
import { addThreadActionItem } from '@/lib/threads/pm'
import type { ThreadActivityEntry } from '@/lib/threads/types'

export type ActionItemProposalTarget = {
  thread_id: string
  thread_title: string
  /** Open action-item strings for dedup (Phase 2 Part C). */
  open_action_items: string[]
  similarity: number
}

export type PendingActionItemProposal = {
  thread_id: string
  thread_title: string
  content: string
  proposed_at_turn: number
  similarity: number
}

export type ActionItemProposalDelta = {
  content: string
}

/**
 * Declared threads only. "Touching" = turn embedding vs live_question (or
 * title fallback) ≥ THREAD_CROSS_LINK_LAYER1_MIN — same "topically adjacent"
 * floor as silence at-risk, without reusing the accuracy gate.
 */
export async function resolveDeclaredThreadTouch(args: {
  turnContent: string
  candidates: ThreadActivityEntry[]
}): Promise<{
  target: ActionItemProposalTarget | null
  scores: Array<{
    thread_id: string
    thread_title: string
    declared: boolean
    similarity: number | null
    skipped_reason?: string
  }>
}> {
  const scores: Array<{
    thread_id: string
    thread_title: string
    declared: boolean
    similarity: number | null
    skipped_reason?: string
  }> = []

  const declared = args.candidates.filter((t) => t.declared === true)
  if (declared.length === 0) {
    console.log(
      `[threads/action-item-proposal] gate_skip reason=no_declared_threads candidates=${args.candidates.length}`
    )
    return { target: null, scores }
  }

  const trimmed = args.turnContent.trim()
  if (!trimmed) {
    console.log(
      `[threads/action-item-proposal] gate_skip reason=empty_turn declared=${declared.length}`
    )
    return { target: null, scores }
  }

  const turnEmbedding = await createIdeaEmbedding(trimmed)
  if (!turnEmbedding?.length) {
    console.log(
      `[threads/action-item-proposal] gate_skip reason=turn_embed_failed declared=${declared.length}`
    )
    for (const t of declared) {
      scores.push({
        thread_id: t.thread_id,
        thread_title: t.title,
        declared: true,
        similarity: null,
        skipped_reason: 'turn_embed_failed',
      })
    }
    return { target: null, scores }
  }

  let best: ActionItemProposalTarget | null = null

  for (const thread of declared) {
    const anchor = (thread.live_question?.trim() || thread.title).trim()
    if (!anchor) {
      scores.push({
        thread_id: thread.thread_id,
        thread_title: thread.title,
        declared: true,
        similarity: null,
        skipped_reason: 'no_anchor',
      })
      continue
    }
    const emb = await createIdeaEmbedding(anchor)
    if (!emb?.length) {
      scores.push({
        thread_id: thread.thread_id,
        thread_title: thread.title,
        declared: true,
        similarity: null,
        skipped_reason: 'anchor_embed_failed',
      })
      continue
    }
    const similarity = cosineSimilarity(turnEmbedding, emb)
    scores.push({
      thread_id: thread.thread_id,
      thread_title: thread.title,
      declared: true,
      similarity,
    })
    console.log(
      `[threads/action-item-proposal] touch_check thread=${thread.thread_id}` +
        ` title=${JSON.stringify(thread.title)}` +
        ` similarity=${similarity.toFixed(4)}` +
        ` floor=${THREAD_CROSS_LINK_LAYER1_MIN}` +
        ` open_items=${thread.open_action_items?.length ?? 0}`
    )
    if (
      similarity >= THREAD_CROSS_LINK_LAYER1_MIN &&
      (!best || similarity > best.similarity)
    ) {
      best = {
        thread_id: thread.thread_id,
        thread_title: thread.title,
        open_action_items: thread.open_action_items ?? [],
        similarity,
      }
    }
  }

  if (!best) {
    console.log(
      `[threads/action-item-proposal] gate_skip reason=no_declared_touch` +
        ` declared=${declared.length} floor=${THREAD_CROSS_LINK_LAYER1_MIN}`
    )
  } else {
    console.log(
      `[threads/action-item-proposal] gate_open thread=${best.thread_id}` +
        ` similarity=${best.similarity.toFixed(4)}` +
        ` open_items=${best.open_action_items.length}`
    )
  }

  return { target: best, scores }
}

/**
 * Explicit instruction — concreteness bar, per-turn only, max one proposal.
 * Never auto-accept; never write proposal prose in the visible reply.
 */
export function buildActionItemProposalTurnInstruction(
  target: ActionItemProposalTarget
): string {
  const existing =
    target.open_action_items.length > 0
      ? target.open_action_items.map((c) => `- ${c}`).join('\n')
      : '(none)'

  return `ACTION ITEM PROPOSAL (optional this turn — state_delta field only):

This turn touches the DECLARED project thread "${target.thread_title}" (id=${target.thread_id}).

Existing open action items on that thread (dedup against these — do not re-propose anything already covered):
${existing}

In <state_delta>, set "action_item_proposal" to either:
- {"content":"<one concrete checkable commitment from THIS user message>"} — when the thinker's message contains a specific, checkable commitment (who/what/done-when clear enough to tick later). Not a vague intention. Not a reflection. Not something already listed above.
- null — when the message has no such commitment, or it only restates an existing item.

Positive examples that MUST get a non-null proposal (unless already listed above):
- "I will file a Linear ticket … today before 5pm."
- "I will email X the draft tomorrow morning."
- "I will post the checklist to Notion by Thursday noon."
Negative examples that MUST stay null:
- "I've been reflecting on this project…"
- "Not sure what I want next…"
- Restating an existing open action item above.

Rules (explicit, not implicit):
- This is a per-turn judgment with NO memory of prior proposals in this session. Do not self-limit because you proposed earlier — judge THIS message alone.
- Maximum ONE proposal per turn. If the message has multiple candidate commitments, pick only the strongest one.
- Do NOT write any "want to add this as an action item" / capture-offer sentence in the visible reply — a separate UI element surfaces the proposal from action_item_proposal.
- Prefer a short imperative content string (no leading "I will" needed in the content field).
- Resolve "today", "tomorrow", weekday names, and clock times against WORLD CLOCK in this turn's system prompt.
- Leave action_item_proposal null when unsure — but if the message is a clear dated commitment like the positive examples, do not stay unsure: set the field.`
}

export function readActionItemProposalFromDelta(
  delta: { action_item_proposal?: ActionItemProposalDelta | null } | null | undefined
): { content: string } | null {
  const raw = delta?.action_item_proposal
  if (!raw || typeof raw !== 'object') return null
  const content =
    typeof (raw as { content?: unknown }).content === 'string'
      ? (raw as { content: string }).content.trim().slice(0, 500)
      : ''
  if (!content) return null
  return { content }
}

export function applyActionItemProposalFromStateDelta(args: {
  delta: { action_item_proposal?: ActionItemProposalDelta | null } | null | undefined
  target: ActionItemProposalTarget | null
  turnNumber: number
}): {
  outcome: 'pending_set' | 'null_declined' | 'no_target' | 'invalid'
  pending: PendingActionItemProposal | null
} {
  if (!args.target) {
    return { outcome: 'no_target', pending: null }
  }
  const read = readActionItemProposalFromDelta(args.delta)
  if (!read) {
    console.log(
      `[threads/action-item-proposal] judgment_declined thread=${args.target.thread_id}` +
        ` turn=${args.turnNumber} reason=null_or_empty`
    )
    return { outcome: 'null_declined', pending: null }
  }

  // Soft server-side dedup (instruction already requires it)
  const normalized = read.content.toLowerCase()
  const dup = args.target.open_action_items.some((existing) => {
    const e = existing.trim().toLowerCase()
    return e === normalized || e.includes(normalized) || normalized.includes(e)
  })
  if (dup) {
    console.log(
      `[threads/action-item-proposal] judgment_declined thread=${args.target.thread_id}` +
        ` turn=${args.turnNumber} reason=dedup_existing content=${JSON.stringify(read.content.slice(0, 120))}`
    )
    return { outcome: 'null_declined', pending: null }
  }

  const pending: PendingActionItemProposal = {
    thread_id: args.target.thread_id,
    thread_title: args.target.thread_title,
    content: read.content,
    proposed_at_turn: args.turnNumber,
    similarity: args.target.similarity,
  }
  console.log(
    `[threads/action-item-proposal] pending_set thread=${pending.thread_id}` +
      ` turn=${pending.proposed_at_turn}` +
      ` content=${JSON.stringify(pending.content.slice(0, 160))}`
  )
  return { outcome: 'pending_set', pending }
}

export async function clearPendingActionItemProposal(
  supabase: SupabaseClient,
  sessionId: string
): Promise<PendingActionItemProposal | null> {
  const { data: session } = await supabase
    .from('exploration_sessions')
    .select('id, state')
    .eq('id', sessionId)
    .maybeSingle()
  if (!session) return null

  const state = (session.state ?? {}) as Record<string, unknown>
  const prior =
    (state.pending_action_item_proposal as PendingActionItemProposal | null | undefined) ??
    null

  await supabase
    .from('exploration_sessions')
    .update({
      state: { ...state, pending_action_item_proposal: null },
    })
    .eq('id', sessionId)

  return prior
}

/**
 * Explicit accept only — insert with source=explorer_proposed.
 * There is NO timeout / auto-accept path in this module or its callers.
 */
export async function acceptActionItemProposal(args: {
  supabase: SupabaseClient
  userId: string
  proposal: PendingActionItemProposal
}): Promise<{ ok: boolean; error?: string; actionItemId?: string }> {
  const result = await addThreadActionItem({
    supabase: args.supabase,
    userId: args.userId,
    threadId: args.proposal.thread_id,
    content: args.proposal.content,
    source: 'explorer_proposed',
  })
  if (!result.ok || !result.data) {
    return { ok: false, error: result.error ?? 'Insert failed' }
  }
  return { ok: true, actionItemId: result.data.id }
}
