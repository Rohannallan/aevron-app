/**
 * Thread risk flag — computed, not stored.
 * Inputs (each logged every check; thresholds are PLACEHOLDERs):
 *   1. open_tensions age (thread_syntheses history)
 *   2. pivot-to-resolution ratio (centroid_moves + membership judgments)
 *   3. priority decay — priority=high with no recent activity (Phase 3)
 *   4. target_date urgency — close/overdue target_date + low activity (Phase 3)
 *
 * Exact thresholds are PLACEHOLDERs — log raw numbers on every check so
 * real corpus can calibrate later (same discipline as silence / fork gates).
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { THREAD_ACTIVITY_WINDOW_MS } from '@/lib/threads/constants'
import { isThreadsResearchModelEnabled } from '@/lib/threads/research-flags'
import {
  calendarDaysUntil,
  snapshotWorldClock,
  type WorldClock,
} from '@/lib/world-clock'

/**
 * PLACEHOLDER — days an open tension may age before risk fires.
 * Not calibrated. Every check logs raw tensionAgeDays regardless.
 */
export const THREAD_RISK_TENSION_AGE_DAYS_PLACEHOLDER = 14

/**
 * PLACEHOLDER — pivot_count / max(resolved_count, 1) above this → risk.
 * Not calibrated. Every check logs raw pivotToResolutionRatio regardless.
 */
export const THREAD_RISK_PIVOT_RESOLUTION_RATIO_PLACEHOLDER = 2.0

/**
 * PLACEHOLDER — days without activity for priority=high before risk fires.
 * Reuses the activity-brief quiet window (14d) as the starting N — not a
 * calibrated product number; every check logs priority + daysSinceActivity.
 */
export const THREAD_RISK_PRIORITY_DECAY_DAYS_PLACEHOLDER =
  THREAD_ACTIVITY_WINDOW_MS / (24 * 60 * 60 * 1000)

/**
 * PLACEHOLDER — target_date within this many days (or overdue) counts as
 * "close", combined with low recent activity. Same 14d horizon as activity
 * window — logged, not calibrated.
 */
export const THREAD_RISK_TARGET_DATE_WINDOW_DAYS_PLACEHOLDER =
  THREAD_ACTIVITY_WINDOW_MS / (24 * 60 * 60 * 1000)

/**
 * PLACEHOLDER — "low recent activity" for target_date urgency: days since
 * last_activity_at at or above this. Same N as priority decay for v1.
 */
export const THREAD_RISK_TARGET_DATE_STALE_DAYS_PLACEHOLDER =
  THREAD_RISK_PRIORITY_DECAY_DAYS_PLACEHOLDER

export type ThreadRiskInputKind =
  | 'tension_age'
  | 'pivot_ratio'
  | 'priority_decay'
  | 'target_date_urgency'

export type ThreadRiskSignals = {
  threadId: string
  /** Oldest current open-tension age in days (null if none open). */
  tensionAgeDays: number | null
  /** Earliest synthesis timestamp where the oldest open tension appeared. */
  oldestOpenTensionSince: string | null
  openTensionCount: number
  pivotCount: number
  resolvedTensionCount: number
  /** pivots / max(resolutions, 1); null when no pivots and no resolutions. */
  pivotToResolutionRatio: number | null
  /** Raw priority for decay calibration logs. */
  priority: string
  /** Days since last_activity_at (null if missing). */
  daysSinceActivity: number | null
  /** ISO date YYYY-MM-DD or null. */
  targetDate: string | null
  /** Days until target_date (negative if overdue); null if unset. */
  daysUntilTarget: number | null
  /**
   * Which placeholder inputs independently fired (empty if none / excluded).
   * Use this for calibrating the four thresholds separately.
   */
  triggeredInputs: ThreadRiskInputKind[]
  /**
   * True if any placeholder gate fires AND the thread is not in a terminal
   * status (`delivered` / `archived`). Delivered inactivity is intended end
   * state — never a risk signal.
   */
  atRisk: boolean
  /** Which placeholder gates fired (or why risk was suppressed). */
  reasons: string[]
}

/** Terminal statuses: inactivity is intended; never surface as at-risk. */
const RISK_EXCLUDED_STATUSES = new Set(['delivered', 'archived'])

function daysBetween(fromIso: string, toMs = Date.now()): number {
  const from = new Date(fromIso).getTime()
  if (!Number.isFinite(from)) return 0
  return Math.max(0, (toMs - from) / (24 * 60 * 60 * 1000))
}

function daysUntilDate(targetDate: string, clock: WorldClock): number | null {
  return calendarDaysUntil(targetDate, clock.localDate)
}

/**
 * Age of the oldest currently-open tension: earliest thread_syntheses row
 * (chronological) where that tension string appears in open_tensions.
 * Falls back to threads.synthesis_updated_at / created_at when history is thin.
 */
function computeOldestOpenSubproblemAge(
  subproblems: Array<{ created_at: string }>
): { tensionAgeDays: number | null; oldestOpenTensionSince: string | null } {
  if (subproblems.length === 0) {
    return { tensionAgeDays: null, oldestOpenTensionSince: null }
  }
  let oldestSince = subproblems[0]!.created_at
  for (const row of subproblems) {
    if (new Date(row.created_at).getTime() < new Date(oldestSince).getTime()) {
      oldestSince = row.created_at
    }
  }
  return {
    tensionAgeDays: daysBetween(oldestSince),
    oldestOpenTensionSince: oldestSince,
  }
}

function computeOldestOpenTensionAge(args: {
  openTensions: string[]
  synthesisHistory: Array<{ open_tensions: string[] | null; created_at: string }>
  fallbackIso: string | null
}): { tensionAgeDays: number | null; oldestOpenTensionSince: string | null } {
  const open = args.openTensions.map((t) => t.trim()).filter(Boolean)
  if (open.length === 0) {
    return { tensionAgeDays: null, oldestOpenTensionSince: null }
  }

  let oldestSince: string | null = null
  for (const tension of open) {
    let firstSeen: string | null = null
    for (const row of args.synthesisHistory) {
      const list = (row.open_tensions ?? []).map((t) => t.trim())
      if (list.includes(tension)) {
        firstSeen = row.created_at
        break
      }
    }
    if (!firstSeen && args.fallbackIso) firstSeen = args.fallbackIso
    if (
      firstSeen &&
      (!oldestSince || new Date(firstSeen).getTime() < new Date(oldestSince).getTime())
    ) {
      oldestSince = firstSeen
    }
  }

  if (!oldestSince) {
    return { tensionAgeDays: null, oldestOpenTensionSince: null }
  }
  return {
    tensionAgeDays: daysBetween(oldestSince),
    oldestOpenTensionSince: oldestSince,
  }
}

function evaluateRisk(
  signals: Omit<ThreadRiskSignals, 'atRisk' | 'reasons' | 'triggeredInputs'> & {
    status: string | null
  }
): ThreadRiskSignals {
  const reasons: string[] = []
  const triggeredInputs: ThreadRiskInputKind[] = []

  if (
    signals.tensionAgeDays != null &&
    signals.tensionAgeDays >= THREAD_RISK_TENSION_AGE_DAYS_PLACEHOLDER
  ) {
    triggeredInputs.push('tension_age')
    reasons.push(
      `tension_age_days_${signals.tensionAgeDays.toFixed(1)}_ge_${THREAD_RISK_TENSION_AGE_DAYS_PLACEHOLDER}`
    )
  }
  if (
    signals.pivotToResolutionRatio != null &&
    signals.pivotToResolutionRatio >= THREAD_RISK_PIVOT_RESOLUTION_RATIO_PLACEHOLDER &&
    signals.pivotCount > 0
  ) {
    triggeredInputs.push('pivot_ratio')
    reasons.push(
      `pivot_resolution_ratio_${signals.pivotToResolutionRatio.toFixed(2)}_ge_${THREAD_RISK_PIVOT_RESOLUTION_RATIO_PLACEHOLDER}`
    )
  }
  if (
    signals.priority === 'high' &&
    signals.daysSinceActivity != null &&
    signals.daysSinceActivity >= THREAD_RISK_PRIORITY_DECAY_DAYS_PLACEHOLDER
  ) {
    triggeredInputs.push('priority_decay')
    reasons.push(
      `priority_high_stale_days_${signals.daysSinceActivity.toFixed(1)}_ge_${THREAD_RISK_PRIORITY_DECAY_DAYS_PLACEHOLDER}`
    )
  }
  if (
    signals.daysUntilTarget != null &&
    signals.daysUntilTarget <= THREAD_RISK_TARGET_DATE_WINDOW_DAYS_PLACEHOLDER &&
    signals.daysSinceActivity != null &&
    signals.daysSinceActivity >= THREAD_RISK_TARGET_DATE_STALE_DAYS_PLACEHOLDER
  ) {
    triggeredInputs.push('target_date_urgency')
    reasons.push(
      `target_date_days_until_${signals.daysUntilTarget.toFixed(1)}_le_${THREAD_RISK_TARGET_DATE_WINDOW_DAYS_PLACEHOLDER}` +
        `_and_stale_${signals.daysSinceActivity.toFixed(1)}_ge_${THREAD_RISK_TARGET_DATE_STALE_DAYS_PLACEHOLDER}`
    )
  }

  const status = signals.status ?? 'active'
  const excluded = RISK_EXCLUDED_STATUSES.has(status)
  const atRisk = triggeredInputs.length > 0 && !excluded
  if (excluded) {
    reasons.push(`excluded_status_${status}`)
  }

  console.log(
    `[threads/risk] thread=${signals.threadId}` +
      ` status=${status}` +
      ` open=${signals.openTensionCount}` +
      ` tensionAgeDays=${signals.tensionAgeDays ?? 'null'}` +
      ` oldestSince=${signals.oldestOpenTensionSince ?? 'null'}` +
      ` pivots=${signals.pivotCount}` +
      ` resolved=${signals.resolvedTensionCount}` +
      ` ratio=${signals.pivotToResolutionRatio ?? 'null'}` +
      ` priority=${signals.priority}` +
      ` daysSinceActivity=${signals.daysSinceActivity ?? 'null'}` +
      ` targetDate=${signals.targetDate ?? 'null'}` +
      ` daysUntilTarget=${signals.daysUntilTarget ?? 'null'}` +
      ` triggeredInputs=${triggeredInputs.join('+') || 'none'}` +
      ` atRisk=${atRisk}` +
      ` reasons=${reasons.join(',') || 'none'}` +
      ` // PLACEHOLDER thresholds` +
      ` age=${THREAD_RISK_TENSION_AGE_DAYS_PLACEHOLDER}d` +
      ` ratio=${THREAD_RISK_PIVOT_RESOLUTION_RATIO_PLACEHOLDER}` +
      ` priorityDecay=${THREAD_RISK_PRIORITY_DECAY_DAYS_PLACEHOLDER}d` +
      ` targetWindow=${THREAD_RISK_TARGET_DATE_WINDOW_DAYS_PLACEHOLDER}d` +
      ` targetStale=${THREAD_RISK_TARGET_DATE_STALE_DAYS_PLACEHOLDER}d`
  )

  const { status: _status, ...rest } = signals
  void _status
  return { ...rest, triggeredInputs, atRisk, reasons }
}

type ThreadRiskRow = {
  id: string
  status: string | null
  priority: string | null
  target_date: string | null
  open_tensions: string[] | null
  last_activity_at: string | null
  synthesis_updated_at: string | null
  created_at: string | null
}

function signalsFromThreadRow(args: {
  thread: ThreadRiskRow
  synthesisHistory: Array<{ open_tensions: string[] | null; created_at: string }>
  openSubproblems: Array<{ created_at: string }>
  pivotCount: number
  resolvedTensionCount: number
  clock?: WorldClock
}): ThreadRiskSignals {
  const clock = args.clock ?? snapshotWorldClock()
  const nowMs = clock.nowMs
  const openTensions = args.thread.open_tensions ?? []
  const age = isThreadsResearchModelEnabled()
    ? computeOldestOpenSubproblemAge(args.openSubproblems)
    : computeOldestOpenTensionAge({
        openTensions,
        synthesisHistory: args.synthesisHistory,
        fallbackIso:
          args.thread.synthesis_updated_at ?? args.thread.created_at ?? null,
      })
  const openCount = isThreadsResearchModelEnabled()
    ? args.openSubproblems.length
    : openTensions.length
  const pivotCount = args.pivotCount
  const resolvedTensionCount = args.resolvedTensionCount
  const pivotToResolutionRatio =
    pivotCount === 0 && resolvedTensionCount === 0
      ? null
      : pivotCount / Math.max(resolvedTensionCount, 1)

  const lastActivity = args.thread.last_activity_at
  const daysSinceActivity = lastActivity ? daysBetween(lastActivity, nowMs) : null
  const targetDate = args.thread.target_date
  const daysUntilTarget = targetDate ? daysUntilDate(targetDate, clock) : null
  const priority = args.thread.priority ?? 'normal'

  return evaluateRisk({
    threadId: args.thread.id,
    status: args.thread.status ?? 'active',
    tensionAgeDays: age.tensionAgeDays,
    oldestOpenTensionSince: age.oldestOpenTensionSince,
    openTensionCount: openCount,
    pivotCount,
    resolvedTensionCount,
    pivotToResolutionRatio,
    priority,
    daysSinceActivity,
    targetDate,
    daysUntilTarget,
  })
}

export async function computeThreadRisk(
  supabase: SupabaseClient,
  threadId: string,
  clock: WorldClock = snapshotWorldClock()
): Promise<ThreadRiskSignals | null> {
  const { data: thread, error } = await supabase
    .from('threads')
    .select(
      'id, status, priority, target_date, open_tensions, last_activity_at, synthesis_updated_at, created_at'
    )
    .eq('id', threadId)
    .maybeSingle()

  if (error || !thread) return null

  const [{ data: syntheses }, { data: pivots }, { data: judgments }, { data: subproblems }] =
    await Promise.all([
      supabase
        .from('thread_syntheses')
        .select('open_tensions, created_at')
        .eq('thread_id', threadId)
        .order('created_at', { ascending: true }),
      supabase
        .from('thread_centroid_moves')
        .select('id')
        .eq('thread_id', threadId)
        .eq('direction', 'pivot'),
      supabase
        .from('thread_memberships')
        .select('id')
        .eq('thread_id', threadId)
        .not('resolved_tension', 'is', null),
      isThreadsResearchModelEnabled()
        ? supabase
            .from('thread_subproblems')
            .select('created_at')
            .eq('thread_id', threadId)
            .is('closed_at', null)
        : Promise.resolve({ data: [] as Array<{ created_at: string }> }),
    ])

  return signalsFromThreadRow({
    thread: thread as ThreadRiskRow,
    synthesisHistory: (syntheses ?? []).map((s) => ({
      open_tensions: (s.open_tensions as string[] | null) ?? [],
      created_at: s.created_at as string,
    })),
    openSubproblems: (subproblems ?? []).map((s) => ({
      created_at: s.created_at as string,
    })),
    pivotCount: pivots?.length ?? 0,
    resolvedTensionCount: judgments?.length ?? 0,
    clock,
  })
}

/** Batch risk for thread list cards — same signals, one query set. */
export async function computeThreadRiskBatch(
  supabase: SupabaseClient,
  threadIds: string[],
  clock: WorldClock = snapshotWorldClock()
): Promise<Map<string, ThreadRiskSignals>> {
  const out = new Map<string, ThreadRiskSignals>()
  if (threadIds.length === 0) return out

  const researchEnabled = isThreadsResearchModelEnabled()
  const [{ data: threads }, { data: syntheses }, { data: pivots }, { data: judgments }, subproblemsResult] =
    await Promise.all([
      supabase
        .from('threads')
        .select(
          'id, status, priority, target_date, open_tensions, last_activity_at, synthesis_updated_at, created_at'
        )
        .in('id', threadIds),
      supabase
        .from('thread_syntheses')
        .select('thread_id, open_tensions, created_at')
        .in('thread_id', threadIds)
        .order('created_at', { ascending: true }),
      supabase
        .from('thread_centroid_moves')
        .select('thread_id, id')
        .in('thread_id', threadIds)
        .eq('direction', 'pivot'),
      supabase
        .from('thread_memberships')
        .select('thread_id, id')
        .in('thread_id', threadIds)
        .not('resolved_tension', 'is', null),
      researchEnabled
        ? supabase
            .from('thread_subproblems')
            .select('thread_id, created_at')
            .in('thread_id', threadIds)
            .is('closed_at', null)
        : Promise.resolve({ data: [] as Array<{ thread_id: string; created_at: string }> }),
    ])

  const synthByThread = new Map<
    string,
    Array<{ open_tensions: string[] | null; created_at: string }>
  >()
  for (const s of syntheses ?? []) {
    const tid = s.thread_id as string
    const list = synthByThread.get(tid) ?? []
    list.push({
      open_tensions: (s.open_tensions as string[] | null) ?? [],
      created_at: s.created_at as string,
    })
    synthByThread.set(tid, list)
  }

  const pivotCountBy = new Map<string, number>()
  for (const p of pivots ?? []) {
    const tid = p.thread_id as string
    pivotCountBy.set(tid, (pivotCountBy.get(tid) ?? 0) + 1)
  }

  const resolvedCountBy = new Map<string, number>()
  for (const j of judgments ?? []) {
    const tid = j.thread_id as string
    resolvedCountBy.set(tid, (resolvedCountBy.get(tid) ?? 0) + 1)
  }

  const subproblemsByThread = new Map<string, Array<{ created_at: string }>>()
  for (const row of subproblemsResult.data ?? []) {
    const tid = row.thread_id as string
    const list = subproblemsByThread.get(tid) ?? []
    list.push({ created_at: row.created_at as string })
    subproblemsByThread.set(tid, list)
  }

  for (const thread of (threads ?? []) as ThreadRiskRow[]) {
    out.set(
      thread.id,
      signalsFromThreadRow({
        thread,
        synthesisHistory: synthByThread.get(thread.id) ?? [],
        openSubproblems: subproblemsByThread.get(thread.id) ?? [],
        pivotCount: pivotCountBy.get(thread.id) ?? 0,
        resolvedTensionCount: resolvedCountBy.get(thread.id) ?? 0,
        clock,
      })
    )
  }

  return out
}
