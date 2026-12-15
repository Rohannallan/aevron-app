import type { SupabaseClient } from '@supabase/supabase-js'
import type { ThreadListItem } from '@/lib/threads/types'

/**
 * Exact column list used by app/(main)/threads/page.tsx.
 * Dashboard bootstrap reuses this — do not slim it for first paint.
 */
export const THREAD_LIST_SELECT =
  'id, title, live_question, working_question, open_tensions, resolved_fronts, capture_count, status, priority, target_date, declared, declared_at, last_activity_at, synthesis_updated_at'

/** Same cap as /threads/page.tsx. */
export const THREAD_LIST_LIMIT = 50

const MEMBERSHIP_PAGE_SIZE = 1000

export type ThreadMembershipJoinRow = {
  idea_id: string
  thread_id: string
  position: number
}

export type ThreadListRow = {
  id: string
  title: string
  live_question: string | null
  working_question: string | null
  open_tensions: string[] | null
  resolved_fronts: string[] | null
  capture_count: number | null
  status: string
  priority: string | null
  target_date: string | null
  declared: boolean | null
  declared_at: string | null
  last_activity_at: string
  synthesis_updated_at: string | null
}

/**
 * Map a threads list row onto ThreadListItem.
 *
 * Risk chips (at_risk, tension age, pivot ratio, days_until_target) are left
 * unset on purpose: computeThreadRiskBatch is a fast follow-up once this join
 * is confirmed. Dashboard first paint stays thinner than /threads SSR. Do not
 * treat at_risk=false as "not at risk" in UI until that follow-up lands.
 */
export function mapThreadListItem(row: ThreadListRow): ThreadListItem {
  return {
    id: row.id,
    title: row.title,
    live_question: row.live_question ?? null,
    working_question: row.working_question ?? null,
    open_tensions: row.open_tensions ?? [],
    resolved_fronts: row.resolved_fronts ?? [],
    capture_count: row.capture_count ?? 0,
    status: row.status,
    priority: row.priority ?? 'normal',
    target_date: row.target_date ?? null,
    declared: row.declared === true,
    declared_at: row.declared_at ?? null,
    last_activity_at: row.last_activity_at,
    synthesis_updated_at: row.synthesis_updated_at ?? null,
    at_risk: false,
    risk_tension_age_days: null,
    risk_pivot_ratio: null,
    days_until_target: null,
  }
}

/** idea_id → thread_id. thread_memberships is UNIQUE(idea_id). */
export function threadIdByIdeaMap(
  memberships: ThreadMembershipJoinRow[]
): Map<string, string> {
  const map = new Map<string, string>()
  for (const row of memberships) {
    if (!map.has(row.idea_id)) map.set(row.idea_id, row.thread_id)
  }
  return map
}

export async function fetchThreadMembershipsForUser(
  supabase: SupabaseClient,
  userId: string
): Promise<ThreadMembershipJoinRow[]> {
  const all: ThreadMembershipJoinRow[] = []
  let offset = 0

  for (;;) {
    const { data, error } = await supabase
      .from('thread_memberships')
      .select('idea_id, thread_id, position')
      .eq('user_id', userId)
      .order('idea_id', { ascending: true })
      .range(offset, offset + MEMBERSHIP_PAGE_SIZE - 1)

    if (error) throw new Error(error.message)

    const batch = (data ?? []) as ThreadMembershipJoinRow[]
    all.push(...batch)
    if (batch.length < MEMBERSHIP_PAGE_SIZE) break
    offset += MEMBERSHIP_PAGE_SIZE
  }

  return all
}

/**
 * Same select, status filter, and order as /threads/page.tsx.
 * Does not call GET /api/threads/[id] (deep view stays /threads-only).
 */
export async function fetchThreadListForUser(
  supabase: SupabaseClient,
  userId: string
): Promise<ThreadListItem[]> {
  const { data, error } = await supabase
    .from('threads')
    .select(THREAD_LIST_SELECT)
    .eq('user_id', userId)
    .neq('status', 'archived')
    .neq('status', 'delivered')
    .order('last_activity_at', { ascending: false })
    .limit(THREAD_LIST_LIMIT)

  if (error) throw new Error(error.message)
  return (data ?? []).map((row) => mapThreadListItem(row as ThreadListRow))
}
