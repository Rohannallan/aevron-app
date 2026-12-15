import type { SupabaseClient } from '@supabase/supabase-js'
import {
  THREAD_AMBIGUOUS_SCORE_GAP,
  THREAD_CENTROID_LAMBDA,
  THREAD_COMBINED_LAYER1_WEIGHT,
  THREAD_COMBINED_LAYER2_WEIGHT,
  THREAD_CROSS_LINK_LAYER1_MIN,
  THREAD_CROSS_LINK_LAYER2_MAX,
  THREAD_LAYER1_CANDIDATE_COUNT,
  THREAD_LAYER1_MATCH_FLOOR,
  THREAD_LAYER1_MATCH_FLOOR_MIN_LAYER2,
  THREAD_LAYER1_MIN_SIMILARITY,
  THREAD_NEW_THREAD_COMBINED_FLOOR,
} from '@/lib/threads/constants'
import { insertNotification } from '@/lib/notifications/insert'
import { euclideanDistance, parseEmbedding, weightedCentroid } from '@/lib/threads/math'
import type {
  ThreadAssignmentSource,
  ThreadCandidate,
  ThreadClassification,
  ThreadClassifierState,
  ThreadConfirmedBy,
  ThreadStatus,
} from '@/lib/threads/types'
import {
  extractDomainTerms,
  mergeDomainTerms,
  THREAD_DOMAIN_TERMS_PER_CAPTURE,
  vocabularyOverlapScore,
} from '@/lib/threads/vocabulary'
import { companionIdeaIds } from '@/lib/threads/companions'
import { rebuildThreadSpine } from '@/lib/threads/spine'
import {
  computeThreadDirection,
  loadThreadPriorDeltas,
} from '@/lib/threads/direction'

type MatchRow = {
  id: string
  title: string
  similarity: number
  domain_terms: string[] | null
  live_question: string | null
  working_question: string | null
  open_tensions: string[] | null
  capture_count: number
  status: ThreadStatus
  last_activity_at: string
}

function combinedScore(layer1: number, layer2: number): number {
  return (
    THREAD_COMBINED_LAYER1_WEIGHT * layer1 +
    THREAD_COMBINED_LAYER2_WEIGHT * layer2
  )
}

function proposeTitleFromText(text: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim()
  if (!cleaned) return 'New thread'
  const sentence = cleaned.split(/(?<=[.!?])\s+/)[0] ?? cleaned
  const clipped = sentence.slice(0, 80).trim()
  return clipped.length < sentence.length ? `${clipped}…` : clipped
}

function decideState(
  ranked: ThreadCandidate[]
): { state: ThreadClassifierState; proposed: ThreadCandidate | null } {
  if (!ranked.length) {
    return { state: 'new_thread', proposed: null }
  }

  const top = ranked[0]!
  const second = ranked[1]

  // Semantic hit without shared vocabulary — before the combined floor
  // (floor used to force new_thread and skip this path entirely).
  if (
    top.layer1_score >= THREAD_CROSS_LINK_LAYER1_MIN &&
    top.layer2_score <= THREAD_CROSS_LINK_LAYER2_MAX
  ) {
    return { state: 'cross_thread_link', proposed: top }
  }

  if (top.combined_score < THREAD_NEW_THREAD_COMBINED_FLOOR) {
    if (
      top.layer1_score >= THREAD_LAYER1_MATCH_FLOOR &&
      top.layer2_score >= THREAD_LAYER1_MATCH_FLOOR_MIN_LAYER2
    ) {
      return { state: 'matched', proposed: top }
    }
    return { state: 'new_thread', proposed: null }
  }

  if (
    second &&
    top.combined_score - second.combined_score < THREAD_AMBIGUOUS_SCORE_GAP &&
    second.combined_score >= THREAD_NEW_THREAD_COMBINED_FLOOR
  ) {
    return { state: 'ambiguous', proposed: top }
  }

  return { state: 'matched', proposed: top }
}

/** Layer 1 + Layer 2 classify. Safe if no threads / RPC missing — returns new_thread. */
export async function classifyCaptureForThreads(
  supabase: SupabaseClient,
  userId: string,
  captureText: string,
  captureEmbedding: number[]
): Promise<ThreadClassification> {
  const proposedTitle = proposeTitleFromText(captureText)
  const captureTerms = extractDomainTerms(captureText)

  let rows: MatchRow[] = []
  try {
    const { data, error } = await supabase.rpc('match_thread_centroids', {
      query_embedding: captureEmbedding,
      match_user_id: userId,
      match_count: THREAD_LAYER1_CANDIDATE_COUNT,
      min_similarity: THREAD_LAYER1_MIN_SIMILARITY,
    })
    if (error) {
      console.error('[threads/classify] match_thread_centroids:', error.message)
    } else {
      rows = (data ?? []) as MatchRow[]
    }
  } catch (err) {
    console.error('[threads/classify] RPC failed:', err)
  }

  const candidates: ThreadCandidate[] = rows.map((row) => {
    const domainTerms = row.domain_terms ?? []
    const { score: layer2, matchedTerms } = vocabularyOverlapScore(
      captureTerms,
      domainTerms
    )
    const layer1 = Number(row.similarity) || 0
    return {
      thread_id: row.id,
      title: row.title,
      layer1_score: layer1,
      layer2_score: layer2,
      combined_score: combinedScore(layer1, layer2),
      domain_terms: domainTerms,
      matched_terms: matchedTerms,
      live_question: row.live_question,
      working_question: row.working_question ?? null,
      open_tensions: row.open_tensions ?? [],
      capture_count: row.capture_count,
      status: row.status,
      last_activity_at: row.last_activity_at,
    }
  })

  candidates.sort((a, b) => b.combined_score - a.combined_score)
  // Override list: exclude zero vocabulary overlap
  const forOverride = candidates.filter(
    (c) => c.layer2_score > 0 || c.matched_terms.length > 0
  )
  const ranked = forOverride.length ? forOverride : candidates

  const { state, proposed } = decideState(ranked)
  const secondBest =
    ranked.length >= 2
      ? ranked.find((c) => c.thread_id !== proposed?.thread_id) ?? ranked[1]!
      : null

  return {
    state,
    proposed: state === 'new_thread' ? null : proposed,
    candidates: ranked.slice(0, THREAD_LAYER1_CANDIDATE_COUNT),
    secondBest: state === 'new_thread' ? ranked[0] ?? null : secondBest,
    proposedTitle: state === 'new_thread' ? proposedTitle : proposed?.title ?? proposedTitle,
  }
}

export type ConfirmThreadAssignmentParams = {
  supabase: SupabaseClient
  userId: string
  ideaId: string
  captureText: string
  captureEmbedding: number[]
  threadId?: string | null
  title?: string | null
  assignmentSource: ThreadAssignmentSource
  confirmedBy: ThreadConfirmedBy
  layer1Score?: number | null
  layer2Score?: number | null
  combinedScore?: number | null
  /** When true, do not pull children onto this thread (used while inheriting). */
  skipChildInherit?: boolean
}

export type ConfirmThreadAssignmentOutcome =
  | 'newly_confirmed'
  | 'reassigned'
  | 'noop'

export type ConfirmThreadAssignmentResult = {
  ok: boolean
  threadId: string | null
  /** Set when assignment === 'reassigned' — previous home thread. */
  previousThreadId?: string | null
  position: number | null
  delta: number | null
  assignment: ConfirmThreadAssignmentOutcome
  error?: string
}

/**
 * Confirm idea into a thread (or create thread). Updates centroid with fixed λ,
 * logs δ, refreshes domain_terms. Falls back gracefully on failure.
 *
 * Outcomes:
 * - newly_confirmed — first membership insert
 * - reassigned — moved from an existing thread to params.threadId
 * - noop — already on the requested (or only) thread; no membership change
 */
export async function confirmThreadAssignment(
  params: ConfirmThreadAssignmentParams
): Promise<ConfirmThreadAssignmentResult> {
  const {
    supabase,
    userId,
    ideaId,
    captureText,
    captureEmbedding,
    assignmentSource,
    confirmedBy,
  } = params

  try {
    const { data: existingMembership } = await supabase
      .from('thread_memberships')
      .select('id, thread_id, position')
      .eq('idea_id', ideaId)
      .maybeSingle()

    if (existingMembership) {
      const existingThreadId = existingMembership.thread_id as string
      const requestedThreadId = params.threadId ?? null

      // Real reassignment: destination provided and differs from current home
      if (requestedThreadId && requestedThreadId !== existingThreadId) {
        const { data: target, error: targetErr } = await supabase
          .from('threads')
          .select('id, capture_count')
          .eq('id', requestedThreadId)
          .eq('user_id', userId)
          .maybeSingle()

        if (targetErr || !target) {
          return {
            ok: false,
            threadId: null,
            position: null,
            delta: null,
            assignment: 'noop',
            error: targetErr?.message ?? 'Thread not found',
          }
        }

        const toMove = await companionIdeaIds(
          supabase,
          userId,
          ideaId,
          existingThreadId
        )

        let position = (target.capture_count as number) ?? 0
        const now = new Date().toISOString()

        for (const id of toMove) {
          position += 1
          const { error: moveErr } = await supabase
            .from('thread_memberships')
            .update({
              thread_id: requestedThreadId,
              position,
              assignment_source: assignmentSource,
              confirmed_by: confirmedBy,
              confirmed_at: now,
              layer1_score: id === ideaId ? (params.layer1Score ?? null) : null,
              layer2_score: id === ideaId ? (params.layer2Score ?? null) : null,
              combined_score:
                id === ideaId ? (params.combinedScore ?? null) : null,
            })
            .eq('idea_id', id)
            .eq('user_id', userId)

          if (moveErr) {
            return {
              ok: false,
              threadId: existingThreadId,
              previousThreadId: existingThreadId,
              position: null,
              delta: null,
              assignment: 'noop',
              error: moveErr.message,
            }
          }
        }

        const rebuiltFrom = await rebuildThreadSpine(
          supabase,
          userId,
          existingThreadId
        )
        if (!rebuiltFrom.ok) {
          return {
            ok: false,
            threadId: requestedThreadId,
            previousThreadId: existingThreadId,
            position: null,
            delta: null,
            assignment: 'noop',
            error: rebuiltFrom.error ?? 'Failed to rebuild source thread',
          }
        }

        const rebuiltTo = await rebuildThreadSpine(
          supabase,
          userId,
          requestedThreadId
        )
        if (!rebuiltTo.ok) {
          return {
            ok: false,
            threadId: requestedThreadId,
            previousThreadId: existingThreadId,
            position: null,
            delta: null,
            assignment: 'noop',
            error: rebuiltTo.error ?? 'Failed to rebuild target thread',
          }
        }

        if (!params.skipChildInherit) {
          const { inheritChildrenOntoThread } = await import(
            '@/lib/threads/inherit'
          )
          await inheritChildrenOntoThread({
            supabase,
            userId,
            parentIdeaId: ideaId,
            threadId: requestedThreadId,
            confirmedBy,
          })
        }

        const { data: movedMem } = await supabase
          .from('thread_memberships')
          .select('position')
          .eq('idea_id', ideaId)
          .eq('thread_id', requestedThreadId)
          .maybeSingle()

        return {
          ok: true,
          threadId: requestedThreadId,
          previousThreadId: existingThreadId,
          position: (movedMem?.position as number) ?? position,
          delta: null,
          assignment: 'reassigned',
        }
      }

      // No-op: already on this thread (or no destination requested)
      if (!params.skipChildInherit) {
        const { inheritChildrenOntoThread } = await import('@/lib/threads/inherit')
        await inheritChildrenOntoThread({
          supabase,
          userId,
          parentIdeaId: ideaId,
          threadId: existingThreadId,
          confirmedBy,
        })
      }
      return {
        ok: true,
        threadId: existingThreadId,
        position: existingMembership.position as number,
        delta: null,
        assignment: 'noop',
      }
    }

    let threadId = params.threadId ?? null
    const createdNewThread = !threadId
    let previousCentroid: number[] | null = null
    let captureCount = 0

    if (!threadId) {
      const title = (params.title?.trim() || proposeTitleFromText(captureText)).slice(0, 200)
      const domainTerms = extractDomainTerms(captureText)
      const { data: created, error: createErr } = await supabase
        .from('threads')
        .insert({
          user_id: userId,
          title,
          centroid: captureEmbedding,
          domain_terms: domainTerms,
          capture_count: 0,
          status: 'active',
          last_activity_at: new Date().toISOString(),
        })
        .select('id, capture_count, centroid')
        .single()

      if (createErr || !created) {
        return {
          ok: false,
          threadId: null,
          position: null,
          delta: null,
          assignment: 'noop',
          error: createErr?.message ?? 'Failed to create thread',
        }
      }
      threadId = created.id as string
      previousCentroid = null
      captureCount = 0
    } else {
      const { data: thread, error: threadErr } = await supabase
        .from('threads')
        .select('id, capture_count, centroid, domain_terms')
        .eq('id', threadId)
        .eq('user_id', userId)
        .single()

      if (threadErr || !thread) {
        return {
          ok: false,
          threadId: null,
          position: null,
          delta: null,
          assignment: 'noop',
          error: threadErr?.message ?? 'Thread not found',
        }
      }
      previousCentroid = parseEmbedding(thread.centroid)
      captureCount = (thread.capture_count as number) ?? 0
    }

    const position = captureCount + 1

    const { error: memErr } = await supabase.from('thread_memberships').insert({
      thread_id: threadId,
      idea_id: ideaId,
      user_id: userId,
      position,
      assignment_source: assignmentSource,
      layer1_score: params.layer1Score ?? null,
      layer2_score: params.layer2Score ?? null,
      combined_score: params.combinedScore ?? null,
      confirmed_by: confirmedBy,
      confirmed_at: new Date().toISOString(),
    })

    if (memErr) {
      return {
        ok: false,
        threadId,
        position: null,
        delta: null,
        assignment: 'noop',
        error: memErr.message,
      }
    }

    if (createdNewThread) {
      await insertNotification(supabase, {
        userId,
        type: 'thread_formation',
        message: 'A new thread was formed.',
        ideaId,
        threadId,
        payload: {
          source: assignmentSource,
          confirmed_by: confirmedBy,
        },
      })
    }

    // Embeddings newest-first for weighted centroid
    const { data: members } = await supabase
      .from('thread_memberships')
      .select('idea_id, position')
      .eq('thread_id', threadId)
      .order('position', { ascending: false })

    const ideaIds = (members ?? []).map((m) => m.idea_id as string)
    const embeddingsNewestFirst: number[][] = []

    if (ideaIds.length) {
      const { data: ideas } = await supabase
        .from('ideas')
        .select('id, embedding')
        .in('id', ideaIds)

      const byId = new Map(
        (ideas ?? []).map((row) => [row.id as string, parseEmbedding(row.embedding)])
      )
      for (const id of ideaIds) {
        const emb = byId.get(id)
        if (emb) embeddingsNewestFirst.push(emb)
      }
    }

    if (!embeddingsNewestFirst.length && captureEmbedding.length) {
      embeddingsNewestFirst.push(captureEmbedding)
    }

    const nextCentroid = weightedCentroid(
      embeddingsNewestFirst,
      THREAD_CENTROID_LAMBDA
    )

    let delta: number | null = null
    if (nextCentroid && previousCentroid) {
      delta = euclideanDistance(nextCentroid, previousCentroid)
      if (!Number.isFinite(delta)) delta = null
    } else if (nextCentroid && !previousCentroid) {
      delta = 0
    }

    const { data: threadForVocab } = await supabase
      .from('threads')
      .select('domain_terms')
      .eq('id', threadId)
      .single()

    // Cap per-capture contribution so one long capture cannot wipe early vocab.
    // Classification still uses full extractDomainTerms(captureText) above.
    const nextTerms = mergeDomainTerms(
      (threadForVocab?.domain_terms as string[] | null) ?? [],
      extractDomainTerms(captureText, THREAD_DOMAIN_TERMS_PER_CAPTURE)
    )

    await supabase
      .from('threads')
      .update({
        centroid: nextCentroid,
        domain_terms: nextTerms,
        capture_count: position,
        status: 'active',
        last_activity_at: new Date().toISOString(),
      })
      .eq('id', threadId)
      .eq('user_id', userId)

    if (delta !== null) {
      // Decision C at confirm time — same inputs as the old packet-load path,
      // now persisted on the move row for forking + consistent packet reads.
      const priorDeltas = await loadThreadPriorDeltas(supabase, threadId)
      const directionResult = computeThreadDirection(delta, priorDeltas)
      const { error: deltaErr } = await supabase.from('thread_centroid_moves').insert({
        thread_id: threadId,
        user_id: userId,
        idea_id: ideaId,
        delta,
        capture_count_after: position,
        direction: directionResult.direction,
      })
      if (deltaErr) {
        console.error('[threads/confirm] δ log failed:', deltaErr.message)
      } else {
        console.log(
          `[threads/direction] persisted thread=${threadId} idea=${ideaId} direction=${directionResult.direction} delta=${delta.toFixed(4)} ratio=${directionResult.ratio?.toFixed(4) ?? 'null'} reason=${directionResult.reason}`
        )
        if (directionResult.direction === 'pivot') {
          // Dynamic import avoids classify ↔ manage circulars; fork does not import classify.
          const { maybeProposeThreadFork } = await import('@/lib/threads/fork')
          try {
            await maybeProposeThreadFork({
              supabase,
              userId,
              threadId,
            })
          } catch (forkErr) {
            console.error(
              '[threads/fork] propose after pivot failed:',
              forkErr instanceof Error ? forkErr.message : forkErr
            )
          }
        }
      }
    }

    if (!params.skipChildInherit) {
      const { inheritChildrenOntoThread } = await import('@/lib/threads/inherit')
      await inheritChildrenOntoThread({
        supabase,
        userId,
        parentIdeaId: ideaId,
        threadId,
        confirmedBy,
      })
    }

    return {
      ok: true,
      threadId,
      position,
      delta,
      assignment: 'newly_confirmed',
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'confirm failed'
    console.error('[threads/confirm]', message)
    return {
      ok: false,
      threadId: null,
      position: null,
      delta: null,
      assignment: 'noop',
      error: message,
    }
  }
}
