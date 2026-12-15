import type { SupabaseClient } from '@supabase/supabase-js'
import { THREAD_DRIFT_BASELINE_K } from '@/lib/threads/constants'
import type { ThreadDirection } from '@/lib/threads/types'

/**
 * Phase 4 Decision C — cutoffs from Part A investigation (2026-08-07).
 *
 * Real corpus at investigation time: 38 δ rows, 3 threads with ≥5 moves,
 * 7 computable δ/δ_baseline ratios under K=5. Organic ratios clustered in
 * ~0.51–1.11 (exploratory ≥3-prior max ~1.18).
 *
 * Follow-up measurement: an intentional sharp off-topic confirm onto the
 * mature Nvidia arc (sourdough vs semiconductors) produced ratio ≈ 1.205
 * under fixed λ=0.12 — centroid damping caps how large a single-capture
 * ratio can get. Therefore pivot cannot sit at abstract 1.5/1.75 (would
 * never fire). Cutoffs below are grounded in that measured separation.
 *
 * Revisit once more δ history accumulates and/or drift-proportional λ ships.
 */
export const THREAD_DIRECTION_BASELINE_K = THREAD_DRIFT_BASELINE_K

/** Require a full K-window of priors before computing a baseline. */
export const THREAD_DIRECTION_MIN_PRIORS = THREAD_DIRECTION_BASELINE_K

/**
 * Pivot if δ/δ_baseline ≥ this.
 * Organic historical max ≈ 1.11; intentional off-topic confirm ≈ 1.205.
 * 1.15 sits in the measured gap.
 */
export const THREAD_DIRECTION_PIVOT_RATIO = 1.15

/**
 * Consolidation if δ/δ_baseline ≤ this. Observed historical min ≈ 0.51;
 * 0.35 is below that floor so normal late-arc settle stays forward_move.
 */
export const THREAD_DIRECTION_CONSOLIDATION_RATIO = 0.35

export type ThreadDirectionComputation = {
  direction: ThreadDirection
  delta: number
  baseline: number | null
  ratio: number | null
  priorCount: number
  reason: string
}

/**
 * Pure direction classifier from current δ + prior δ list (oldest→newest).
 * Does not fetch — testable without DB.
 */
export function computeThreadDirection(
  delta: number,
  priorDeltasOldestFirst: number[]
): ThreadDirectionComputation {
  const priorCount = priorDeltasOldestFirst.length

  if (!Number.isFinite(delta)) {
    return {
      direction: 'forward_move',
      delta: 0,
      baseline: null,
      ratio: null,
      priorCount,
      reason: 'non_finite_delta',
    }
  }

  if (priorCount < THREAD_DIRECTION_MIN_PRIORS) {
    return {
      direction: 'forward_move',
      delta,
      baseline: null,
      ratio: null,
      priorCount,
      reason: `insufficient_priors_${priorCount}_lt_${THREAD_DIRECTION_MIN_PRIORS}`,
    }
  }

  const window = priorDeltasOldestFirst.slice(-THREAD_DIRECTION_BASELINE_K)
  const baseline = window.reduce((a, b) => a + b, 0) / window.length

  if (!Number.isFinite(baseline) || baseline <= 0) {
    // All-zero / degenerate baseline — no meaningful ratio yet
    return {
      direction: 'forward_move',
      delta,
      baseline: Number.isFinite(baseline) ? baseline : null,
      ratio: null,
      priorCount,
      reason: 'degenerate_baseline',
    }
  }

  const ratio = delta / baseline

  if (ratio >= THREAD_DIRECTION_PIVOT_RATIO) {
    return {
      direction: 'pivot',
      delta,
      baseline,
      ratio,
      priorCount,
      reason: 'ratio_ge_pivot',
    }
  }

  if (ratio <= THREAD_DIRECTION_CONSOLIDATION_RATIO) {
    return {
      direction: 'consolidation',
      delta,
      baseline,
      ratio,
      priorCount,
      reason: 'ratio_le_consolidation',
    }
  }

  return {
    direction: 'forward_move',
    delta,
    baseline,
    ratio,
    priorCount,
    reason: 'within_normal_band',
  }
}

/**
 * Resolve direction for a confirmed membership.
 *
 * Phase 8: prefer the `direction` column persisted at confirm time (same
 * Decision C inputs, durable). Fall back to recomputing for pre-migration rows
 * where direction is null.
 */
export async function resolveThreadDirectionForIdea(
  supabase: SupabaseClient,
  threadId: string,
  ideaId: string
): Promise<ThreadDirectionComputation> {
  const { data, error } = await supabase
    .from('thread_centroid_moves')
    .select('idea_id, delta, direction, created_at')
    .eq('thread_id', threadId)
    .order('created_at', { ascending: true })

  if (error) {
    console.error('[threads/direction]', error.message)
    return {
      direction: 'forward_move',
      delta: 0,
      baseline: null,
      ratio: null,
      priorCount: 0,
      reason: 'fetch_failed',
    }
  }

  const rows = data ?? []
  if (!rows.length) {
    return {
      direction: 'forward_move',
      delta: 0,
      baseline: null,
      ratio: null,
      priorCount: 0,
      reason: 'no_moves',
    }
  }

  let currentIdx = rows.findIndex((r) => r.idea_id === ideaId)
  if (currentIdx < 0) {
    // Membership exists but δ row missing / race — use latest move
    currentIdx = rows.length - 1
  }

  const current = rows[currentIdx]!
  const delta = Number(current.delta)
  const priors = rows
    .slice(0, currentIdx)
    .map((r) => Number(r.delta))
    .filter((d) => Number.isFinite(d))

  const persisted = current.direction
  if (
    persisted === 'forward_move' ||
    persisted === 'pivot' ||
    persisted === 'consolidation'
  ) {
    // Same classifier inputs as confirm-time — recompute ratio/baseline for
    // diagnostics, but trust the persisted direction as source of truth.
    const computed = computeThreadDirection(
      Number.isFinite(delta) ? delta : 0,
      priors
    )
    return {
      ...computed,
      direction: persisted,
      reason:
        computed.direction === persisted
          ? `persisted_${computed.reason}`
          : `persisted_${persisted}_computed_${computed.direction}`,
    }
  }

  return computeThreadDirection(Number.isFinite(delta) ? delta : 0, priors)
}

const STORED_THREAD_DIRECTIONS = new Set<ThreadDirection>([
  'forward_move',
  'pivot',
  'consolidation',
])

/**
 * Latest persisted confirm-time direction per thread. Read-only — does not
 * recompute Decision C, does not fall back through computeThreadDirection.
 * Threads with no stored direction are omitted from the map.
 */
export async function loadLatestStoredThreadDirections(
  supabase: SupabaseClient,
  threadIds: string[]
): Promise<Map<string, ThreadDirection>> {
  const out = new Map<string, ThreadDirection>()
  if (threadIds.length === 0) return out

  const { data, error } = await supabase
    .from('thread_centroid_moves')
    .select('thread_id, direction, created_at')
    .in('thread_id', threadIds)
    .in('direction', ['forward_move', 'pivot', 'consolidation'])
    .order('created_at', { ascending: false })

  if (error) {
    console.error('[threads/direction] latest stored load failed:', error.message)
    return out
  }

  for (const row of data ?? []) {
    const threadId = row.thread_id as string
    if (!threadId || out.has(threadId)) continue
    const direction = row.direction as string
    if (STORED_THREAD_DIRECTIONS.has(direction as ThreadDirection)) {
      out.set(threadId, direction as ThreadDirection)
    }
  }
  return out
}

/**
 * Load prior δ values for a thread (oldest→newest) for confirm-time classification.
 * Call before inserting the new move row.
 */
export async function loadThreadPriorDeltas(
  supabase: SupabaseClient,
  threadId: string
): Promise<number[]> {
  const { data, error } = await supabase
    .from('thread_centroid_moves')
    .select('delta')
    .eq('thread_id', threadId)
    .order('created_at', { ascending: true })

  if (error) {
    console.error('[threads/direction] prior deltas:', error.message)
    return []
  }
  return (data ?? [])
    .map((r) => Number(r.delta))
    .filter((d) => Number.isFinite(d))
}
