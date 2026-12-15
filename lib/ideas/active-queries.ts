/**
 * Single source of truth for pending-delete (grace) filtering on `public.ideas`.
 * Migration: supabase/migrations/019_idea_pending_delete.sql
 *
 * Convention: any read of “live” user ideas for product UX, agents, or similarity
 * should chain `excludePendingDeleteIdeas` (or use fetch helpers in fetch-dashboard-ideas).
 *
 * ## Call order (required)
 * Apply the filter on the **filter builder**, then add terminal methods **after**:
 *
 * ```ts
 * // ✅ Correct
 * await excludePendingDeleteIdeas(
 *   supabase.from('ideas').select('id').eq('user_id', userId)
 * ).single()
 *
 * // ❌ Wrong — .single() before the filter breaks types and query shape
 * await excludePendingDeleteIdeas(
 *   supabase.from('ideas').select('id').eq('user_id', userId).single()
 * )
 * ```
 */

export const IDEAS_PENDING_DELETE_AT = 'deletion_scheduled_at' as const

/** Preserves the full Supabase filter-builder type through `.is()`. */
type FilterChainWithIsNull = {
  is: (column: string, value: null) => FilterChainWithIsNull
}

type FilterChainWithNotIsNull = {
  not: (column: string, op: 'is', value: null) => FilterChainWithNotIsNull
}

/**
 * `WHERE deletion_scheduled_at IS NULL` — live ideas only.
 * Pass the query **before** `.single()`, `.maybeSingle()`, `.order()`, `.limit()`, etc.
 */
export function excludePendingDeleteIdeas<T extends FilterChainWithIsNull>(query: T): T {
  return query.is(IDEAS_PENDING_DELETE_AT, null) as T
}

/**
 * `WHERE deletion_scheduled_at IS NOT NULL` — trash / recently deleted.
 * Pass the query **before** terminal builder methods (same rule as exclude).
 */
export function onlyPendingDeleteIdeas<T extends FilterChainWithNotIsNull>(query: T): T {
  return query.not(IDEAS_PENDING_DELETE_AT, 'is', null) as T
}
