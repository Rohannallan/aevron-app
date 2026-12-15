import type { SupabaseClient } from '@supabase/supabase-js'
import {
  THREAD_DEFAULT_ACCEPT_ACCURACY_GATE,
} from '@/lib/threads/constants'

/** Minimum scored outcomes before enabling default-accept (avoid 1/1 luck). */
export const THREAD_DEFAULT_ACCEPT_MIN_SAMPLES = 10

/** Look back this many recent scored proposals per user. */
export const THREAD_ACCURACY_SAMPLE_WINDOW = 50

export type ThreadRoutingAccuracy = {
  sampleSize: number
  correct: number
  accuracy: number | null
  gate: number
  minSamples: number
  defaultAcceptEnabled: boolean
  reason: string
}

/**
 * First-attempt routing accuracy from resolved proposals.
 * Scored rows: first_attempt_correct IS NOT NULL.
 */
export async function computeThreadRoutingAccuracy(
  supabase: SupabaseClient,
  userId: string
): Promise<ThreadRoutingAccuracy> {
  const gate = THREAD_DEFAULT_ACCEPT_ACCURACY_GATE
  const minSamples = THREAD_DEFAULT_ACCEPT_MIN_SAMPLES

  const forced = process.env.THREADS_FORCE_DEFAULT_ACCEPT
  if (forced === 'true') {
    return {
      sampleSize: minSamples,
      correct: minSamples,
      accuracy: 1,
      gate,
      minSamples,
      defaultAcceptEnabled: true,
      reason: 'THREADS_FORCE_DEFAULT_ACCEPT=true',
    }
  }
  if (forced === 'false') {
    return {
      sampleSize: 0,
      correct: 0,
      accuracy: null,
      gate,
      minSamples,
      defaultAcceptEnabled: false,
      reason: 'THREADS_FORCE_DEFAULT_ACCEPT=false',
    }
  }

  try {
    const { data, error } = await supabase
      .from('thread_routing_proposals')
      .select('first_attempt_correct')
      .eq('user_id', userId)
      .not('first_attempt_correct', 'is', null)
      .order('resolved_at', { ascending: false })
      .limit(THREAD_ACCURACY_SAMPLE_WINDOW)

    if (error) {
      console.error('[threads/accuracy]', error.message)
      return {
        sampleSize: 0,
        correct: 0,
        accuracy: null,
        gate,
        minSamples,
        defaultAcceptEnabled: false,
        reason: 'accuracy query failed — keep explicit confirm',
      }
    }

    const rows = data ?? []
    const sampleSize = rows.length
    const correct = rows.filter((r) => r.first_attempt_correct === true).length
    const accuracy = sampleSize > 0 ? correct / sampleSize : null

    if (sampleSize < minSamples) {
      return {
        sampleSize,
        correct,
        accuracy,
        gate,
        minSamples,
        defaultAcceptEnabled: false,
        reason: `need ${minSamples} scored outcomes (have ${sampleSize})`,
      }
    }

    if (accuracy == null || accuracy < gate) {
      return {
        sampleSize,
        correct,
        accuracy,
        gate,
        minSamples,
        defaultAcceptEnabled: false,
        reason: `accuracy ${(accuracy ?? 0).toFixed(2)} < ${gate}`,
      }
    }

    return {
      sampleSize,
      correct,
      accuracy,
      gate,
      minSamples,
      defaultAcceptEnabled: true,
      reason: `accuracy ${accuracy.toFixed(2)} ≥ ${gate} (n=${sampleSize})`,
    }
  } catch (err) {
    console.error('[threads/accuracy]', err)
    return {
      sampleSize: 0,
      correct: 0,
      accuracy: null,
      gate,
      minSamples,
      defaultAcceptEnabled: false,
      reason: 'accuracy exception — keep explicit confirm',
    }
  }
}

export type ProposalOutcome =
  | 'accept'
  | 'override'
  | 'new_thread'
  | 'link'
  | 'dismiss'
  | 'timeout_accept'
  | 'expired'

/** Derive first_attempt_correct from classifier proposal vs thinker action. */
export function scoreFirstAttempt(args: {
  classifierState: string
  classifierProposedThreadId: string | null
  outcome: ProposalOutcome
  resolvedThreadId: string | null
}): boolean | null {
  const { classifierState, classifierProposedThreadId, outcome, resolvedThreadId } =
    args

  if (outcome === 'dismiss' || outcome === 'expired') return null

  if (outcome === 'accept' || outcome === 'timeout_accept') {
    if (classifierState === 'new_thread') {
      // Accepted creating a new thread as proposed
      return true
    }
    if (classifierProposedThreadId && resolvedThreadId) {
      return classifierProposedThreadId === resolvedThreadId
    }
    // Accepted new thread when classifier had no match id
    return classifierState === 'new_thread' || !classifierProposedThreadId
  }

  if (outcome === 'override') {
    if (!classifierProposedThreadId) return false
    return resolvedThreadId === classifierProposedThreadId ? true : false
  }

  if (outcome === 'new_thread') {
    // Thinker chose new thread
    return classifierState === 'new_thread'
  }

  if (outcome === 'link') {
    // Intended confirm for cross_thread_link: new thread + edge, not force-route
    return classifierState === 'cross_thread_link'
  }

  return null
}
