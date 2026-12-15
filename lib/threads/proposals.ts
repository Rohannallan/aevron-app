import type { SupabaseClient } from '@supabase/supabase-js'
import { insertNotification } from '@/lib/notifications/insert'
import { THREAD_PIPELINE_HOLD_MS } from '@/lib/threads/constants'
import {
  classifyCaptureForThreads,
  confirmThreadAssignment,
} from '@/lib/threads/classify'
import type { ThreadCandidate, ThreadClassification } from '@/lib/threads/types'
import { scheduleThreadPostConfirm } from '@/lib/threads/research-update'
import {
  computeThreadRoutingAccuracy,
  scoreFirstAttempt,
  type ProposalOutcome,
} from '@/lib/threads/accuracy'
import { loadOutputAgentGate } from '@/lib/capture/output-agent-gate'

export type ThreadProposalStatus =
  | 'pending'
  | 'confirmed'
  | 'dismissed'
  | 'expired'

export type ThreadProposalRow = {
  idea_id: string
  user_id: string
  state: ThreadClassification['state']
  proposed_thread_id: string | null
  proposed_title: string | null
  candidates: ThreadCandidate[]
  second_best_thread_id: string | null
  status: ThreadProposalStatus
  layer1_score: number | null
  layer2_score: number | null
  combined_score: number | null
  created_at: string
  resolved_at: string | null
  outcome?: ProposalOutcome | null
  first_attempt_correct?: boolean | null
  classifier_proposed_thread_id?: string | null
}

function classificationToRow(
  ideaId: string,
  userId: string,
  classification: ThreadClassification
) {
  const proposed = classification.proposed
  const proposedId = proposed?.thread_id ?? null
  return {
    idea_id: ideaId,
    user_id: userId,
    state: classification.state,
    proposed_thread_id: proposedId,
    proposed_title: classification.proposedTitle,
    candidates: classification.candidates,
    second_best_thread_id: classification.secondBest?.thread_id ?? null,
    status: 'pending' as const,
    layer1_score: proposed?.layer1_score ?? null,
    layer2_score: proposed?.layer2_score ?? null,
    combined_score: proposed?.combined_score ?? null,
    resolved_at: null,
    outcome: null,
    first_attempt_correct: null,
    // Freeze classifier first guess for accuracy scoring even after override
    classifier_proposed_thread_id: proposedId,
  }
}

async function markProposalOutcome(args: {
  supabase: SupabaseClient
  userId: string
  ideaId: string
  status: ThreadProposalStatus
  outcome: ProposalOutcome
  proposal: ThreadProposalRow | null
  resolvedThreadId: string | null
}): Promise<void> {
  const classifierProposed =
    args.proposal?.classifier_proposed_thread_id ??
    args.proposal?.proposed_thread_id ??
    null
  const first_attempt_correct = scoreFirstAttempt({
    classifierState: args.proposal?.state ?? 'new_thread',
    classifierProposedThreadId: classifierProposed,
    outcome: args.outcome,
    resolvedThreadId: args.resolvedThreadId,
  })

  await args.supabase
    .from('thread_routing_proposals')
    .update({
      status: args.status,
      resolved_at: new Date().toISOString(),
      outcome: args.outcome,
      first_attempt_correct,
      ...(args.resolvedThreadId
        ? { proposed_thread_id: args.resolvedThreadId }
        : {}),
    })
    .eq('idea_id', args.ideaId)
    .eq('user_id', args.userId)
}

/** Classify and upsert pending proposal. Never throws — returns null on failure. */
export async function writeThreadRoutingProposal(args: {
  supabase: SupabaseClient
  userId: string
  ideaId: string
  captureText: string
  captureEmbedding: number[]
}): Promise<ThreadClassification | null> {
  try {
    const classification = await classifyCaptureForThreads(
      args.supabase,
      args.userId,
      args.captureText,
      args.captureEmbedding
    )

    const row = classificationToRow(args.ideaId, args.userId, classification)
    const { error } = await args.supabase
      .from('thread_routing_proposals')
      .upsert(row, { onConflict: 'idea_id' })

    if (error) {
      console.error('[threads/proposal] upsert failed:', error.message)
      return classification
    }
    return classification
  } catch (err) {
    console.error('[threads/proposal] write failed:', err)
    return null
  }
}

export async function getThreadRoutingProposal(
  supabase: SupabaseClient,
  userId: string,
  ideaId: string
): Promise<ThreadProposalRow | null> {
  const { data, error } = await supabase
    .from('thread_routing_proposals')
    .select('*')
    .eq('idea_id', ideaId)
    .eq('user_id', userId)
    .maybeSingle()

  if (error) {
    console.error('[threads/proposal] get failed:', error.message)
    return null
  }
  if (!data) return null

  return {
    ...(data as ThreadProposalRow),
    candidates: (data.candidates as ThreadCandidate[]) ?? [],
  }
}

/**
 * On hold timeout: if accuracy gate open and proposal is safely auto-routable,
 * confirm into proposed thread / new thread. Else expire (V1 explicit rail).
 *
 * EXPLORER-gated captures always force-accept on timeout (accuracy gate ignored)
 * so parent-child inherit still runs when the thinker already navigated into
 * Explorer and never saw the confirm chip.
 */
async function maybeDefaultAcceptOnTimeout(args: {
  supabase: SupabaseClient
  userId: string
  ideaId: string
  captureText: string
  captureEmbedding: number[]
  /** When true, skip accuracy gate (caller already decided). */
  forceAcceptOnTimeout?: boolean
}): Promise<'confirmed' | 'expired'> {
  const proposal = await getThreadRoutingProposal(
    args.supabase,
    args.userId,
    args.ideaId
  )
  if (!proposal || proposal.status !== 'pending') {
    return proposal?.status === 'confirmed' ? 'confirmed' : 'expired'
  }

  let forceAccept = args.forceAcceptOnTimeout === true
  if (!forceAccept) {
    try {
      const gate = await loadOutputAgentGate(args.supabase, args.ideaId)
      const status = gate?.status
      forceAccept =
        status === 'EXPLORER' || status === 'session' || status === 'hold'
    } catch (err) {
      console.error('[threads/proposal] gate load for timeout failed:', err)
    }
  }

  const accuracy = await computeThreadRoutingAccuracy(args.supabase, args.userId)
  if (!forceAccept && !accuracy.defaultAcceptEnabled) {
    await markProposalOutcome({
      supabase: args.supabase,
      userId: args.userId,
      ideaId: args.ideaId,
      status: 'expired',
      outcome: 'expired',
      proposal,
      resolvedThreadId: null,
    })
    console.log(
      '[threads/proposal] timeout expire idea=%s (%s)',
      args.ideaId,
      accuracy.reason
    )
    return 'expired'
  }

  // Ambiguous cross-links: do not force into a wrong thread. EXPLORER force path
  // creates a new thread instead so the family still gets membership.
  if (proposal.state === 'cross_thread_link' && !forceAccept) {
    await markProposalOutcome({
      supabase: args.supabase,
      userId: args.userId,
      ideaId: args.ideaId,
      status: 'expired',
      outcome: 'expired',
      proposal,
      resolvedThreadId: null,
    })
    console.log(
      '[threads/proposal] timeout skip cross_thread_link idea=%s',
      args.ideaId
    )
    return 'expired'
  }

  const action =
    proposal.state === 'cross_thread_link' ||
    proposal.state === 'new_thread' ||
    !proposal.proposed_thread_id
      ? 'new_thread'
      : 'accept'

  const result = await resolveThreadRoutingProposal({
    supabase: args.supabase,
    userId: args.userId,
    ideaId: args.ideaId,
    captureText: args.captureText,
    captureEmbedding: args.captureEmbedding,
    action,
    threadId: proposal.proposed_thread_id,
    title: proposal.proposed_title,
    confirmedByOverride: 'timeout',
    outcomeOverride: 'timeout_accept',
  })

  if (!result.ok) {
    await markProposalOutcome({
      supabase: args.supabase,
      userId: args.userId,
      ideaId: args.ideaId,
      status: 'expired',
      outcome: 'expired',
      proposal,
      resolvedThreadId: null,
    })
    console.error('[threads/proposal] default-accept failed:', result.error)
    return 'expired'
  }

  console.log(
    '[threads/proposal] default-accept idea=%s thread=%s (%s)%s',
    args.ideaId,
    result.threadId,
    forceAccept ? 'explorer_force' : accuracy.reason,
    forceAccept ? ' [EXPLORER auto-accept]' : ''
  )
  return 'confirmed'
}

/**
 * Wait until proposal is confirmed/dismissed, membership exists, or hold elapses.
 * On timeout → default-accept if gate open, else expire.
 */
export async function awaitThreadRoutingResolution(args: {
  supabase: SupabaseClient
  userId: string
  ideaId: string
  captureText: string
  captureEmbedding: number[]
  holdMs?: number
}): Promise<'confirmed' | 'dismissed' | 'expired' | 'none'> {
  const holdMs = args.holdMs ?? THREAD_PIPELINE_HOLD_MS
  const deadline = Date.now() + holdMs
  const pollMs = 400

  try {
    while (Date.now() < deadline) {
      const { data: membership } = await args.supabase
        .from('thread_memberships')
        .select('id')
        .eq('idea_id', args.ideaId)
        .maybeSingle()

      if (membership) return 'confirmed'

      const proposal = await getThreadRoutingProposal(
        args.supabase,
        args.userId,
        args.ideaId
      )

      if (!proposal) return 'none'
      if (proposal.status === 'confirmed') return 'confirmed'
      if (proposal.status === 'dismissed') return 'dismissed'
      if (proposal.status === 'expired') return 'expired'

      await new Promise((r) => setTimeout(r, pollMs))
    }

    return await maybeDefaultAcceptOnTimeout({
      supabase: args.supabase,
      userId: args.userId,
      ideaId: args.ideaId,
      captureText: args.captureText,
      captureEmbedding: args.captureEmbedding,
    })
  } catch (err) {
    console.error('[threads/proposal] await failed:', err)
    return 'none'
  }
}

/**
 * After embed: write proposal + await thinker confirm / gated default-accept.
 */
export async function proposeAndAwaitThreadRouting(args: {
  supabase: SupabaseClient
  userId: string
  ideaId: string
  captureText: string
  captureEmbedding: number[] | null
  holdMs?: number
}): Promise<void> {
  if (!args.captureEmbedding?.length) return
  if (process.env.THREADS_CLASSIFY_ENABLED === 'false') return

  try {
    await writeThreadRoutingProposal({
      supabase: args.supabase,
      userId: args.userId,
      ideaId: args.ideaId,
      captureText: args.captureText,
      captureEmbedding: args.captureEmbedding,
    })
    await awaitThreadRoutingResolution({
      supabase: args.supabase,
      userId: args.userId,
      ideaId: args.ideaId,
      captureText: args.captureText,
      captureEmbedding: args.captureEmbedding,
      holdMs: args.holdMs,
    })
  } catch (err) {
    console.error('[threads/proposal] proposeAndAwait failed:', err)
  }
}

export type ResolveThreadProposalInput = {
  supabase: SupabaseClient
  userId: string
  ideaId: string
  captureText: string
  captureEmbedding: number[]
  action: 'accept' | 'override' | 'new_thread' | 'link' | 'dismiss'
  threadId?: string | null
  title?: string | null
  /** Internal: timeout default-accept */
  confirmedByOverride?: 'timeout'
  outcomeOverride?: ProposalOutcome
}

export async function resolveThreadRoutingProposal(
  input: ResolveThreadProposalInput
): Promise<{
  ok: boolean
  threadId?: string | null
  previousThreadId?: string | null
  assignment?: 'newly_confirmed' | 'reassigned' | 'noop'
  threadTitle?: string | null
  error?: string
}> {
  const proposal = await getThreadRoutingProposal(
    input.supabase,
    input.userId,
    input.ideaId
  )

  if (input.action === 'dismiss') {
    await markProposalOutcome({
      supabase: input.supabase,
      userId: input.userId,
      ideaId: input.ideaId,
      status: 'dismissed',
      outcome: 'dismiss',
      proposal,
      resolvedThreadId: null,
    })
    return { ok: true, threadId: null, assignment: 'noop' }
  }

  let threadId: string | null = null
  let title: string | null = input.title ?? proposal?.proposed_title ?? null
  let assignmentSource: 'classifier' | 'override' | 'new_thread' = 'classifier'
  let confirmedBy: 'explicit' | 'override' | 'timeout' = 'explicit'
  let layer1 = proposal?.layer1_score ?? null
  let layer2 = proposal?.layer2_score ?? null
  let combined = proposal?.combined_score ?? null
  let outcome: ProposalOutcome = input.outcomeOverride ?? 'accept'

  if (input.confirmedByOverride === 'timeout') {
    confirmedBy = 'timeout'
    outcome = 'timeout_accept'
  }

  if (input.action === 'accept') {
    if (proposal?.state === 'new_thread' || !proposal?.proposed_thread_id) {
      threadId = null
      assignmentSource = 'new_thread'
      outcome = input.outcomeOverride ?? 'accept'
    } else {
      threadId = proposal.proposed_thread_id
      assignmentSource = 'classifier'
    }
  } else if (input.action === 'override') {
    if (!input.threadId) {
      return { ok: false, error: 'threadId required for override' }
    }
    threadId = input.threadId
    assignmentSource = 'override'
    confirmedBy = 'override'
    outcome = 'override'
    const cand = proposal?.candidates.find((c) => c.thread_id === input.threadId)
    layer1 = cand?.layer1_score ?? null
    layer2 = cand?.layer2_score ?? null
    combined = cand?.combined_score ?? null
  } else if (input.action === 'new_thread' || input.action === 'link') {
    // 'link' reuses the new_thread confirm path, then writes thread_cross_links
    if (input.action === 'link' && !input.threadId) {
      return { ok: false, error: 'threadId required for link' }
    }
    threadId = null
    assignmentSource = 'new_thread'
    title = input.title ?? proposal?.proposed_title ?? 'New thread'
    outcome =
      input.action === 'link'
        ? 'link'
        : (input.outcomeOverride ?? 'new_thread')
    if (input.action === 'link') {
      const cand = proposal?.candidates.find((c) => c.thread_id === input.threadId)
      layer1 = cand?.layer1_score ?? null
      layer2 = cand?.layer2_score ?? null
      combined = cand?.combined_score ?? null
    }
  }

  const result = await confirmThreadAssignment({
    supabase: input.supabase,
    userId: input.userId,
    ideaId: input.ideaId,
    captureText: input.captureText,
    captureEmbedding: input.captureEmbedding,
    threadId,
    title,
    assignmentSource,
    confirmedBy,
    layer1Score: layer1,
    layer2Score: layer2,
    combinedScore: combined,
  })

  if (!result.ok) {
    return { ok: false, error: result.error ?? 'confirm failed' }
  }

  if (input.action === 'link') {
    if (!result.threadId || result.assignment !== 'newly_confirmed') {
      return {
        ok: false,
        error:
          result.assignment === 'noop'
            ? 'Cannot link: idea already on a thread'
            : 'link requires a newly created source thread',
      }
    }
    const { error: linkErr } = await input.supabase.from('thread_cross_links').insert({
      user_id: input.userId,
      source_thread_id: result.threadId,
      target_thread_id: input.threadId,
      trigger_idea_id: input.ideaId,
      layer1_score: layer1,
      layer2_score: layer2,
    })
    if (linkErr) {
      console.error('[threads/proposal] cross link insert failed:', linkErr.message)
      return { ok: false, error: linkErr.message }
    }
    await insertNotification(input.supabase, {
      userId: input.userId,
      type: 'cross_thread',
      message: 'A new thread was linked to an existing thread.',
      ideaId: input.ideaId,
      threadId: result.threadId,
      payload: {
        kind: 'link',
        source_thread_id: result.threadId,
        target_thread_id: input.threadId,
      },
    })
  }

  await markProposalOutcome({
    supabase: input.supabase,
    userId: input.userId,
    ideaId: input.ideaId,
    status: 'confirmed',
    outcome,
    proposal,
    resolvedThreadId: result.threadId,
  })

  // Fix 4b / Fix 8: never schedule synthesis on no-op (duplicate confirm race).
  // Link: synthesize the new source thread only — target thread is untouched.
  if (result.assignment === 'newly_confirmed' && result.threadId) {
    scheduleThreadPostConfirm({
      supabase: input.supabase,
      userId: input.userId,
      threadId: result.threadId,
      triggerIdeaId: input.ideaId,
      captureText: input.captureText,
    })
  } else if (result.assignment === 'reassigned' && result.threadId) {
    scheduleThreadPostConfirm({
      supabase: input.supabase,
      userId: input.userId,
      threadId: result.threadId,
      triggerIdeaId: input.ideaId,
      captureText: input.captureText,
    })
    if (result.previousThreadId) {
      scheduleThreadPostConfirm({
        supabase: input.supabase,
        userId: input.userId,
        threadId: result.previousThreadId,
        triggerIdeaId: input.ideaId,
        captureText: input.captureText,
      })
    }
  }

  let threadTitle: string | null = null
  if (result.threadId) {
    const { data: threadRow } = await input.supabase
      .from('threads')
      .select('title')
      .eq('id', result.threadId)
      .maybeSingle()
    threadTitle = (threadRow?.title as string | null) ?? null
  }

  return {
    ok: true,
    threadId: result.threadId,
    previousThreadId: result.previousThreadId ?? null,
    assignment: result.assignment,
    threadTitle,
  }
}
