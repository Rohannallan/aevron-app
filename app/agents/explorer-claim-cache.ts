import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * web_claim_cache read/write (Phase 1 — Decision 1/4).
 *
 * Phase 1 has no structured entity/metric/period tuple yet (that's Phase 2's
 * `groundings` schema, once Sonnet emits it directly). Until then, callers
 * key these functions with the FORCE_VERIFY-matched claim's plain text
 * passed as `metric`, and an empty `entity`/`period`. Do NOT mistake this for
 * the final keying scheme — see app/agents/explorer-research-floor.ts.
 */

export type ClaimFreshnessCategory =
  | 'live_volatile'
  | 'semi_volatile'
  | 'stable_updatable'
  | 'research_historical'

export type CachedClaim = {
  results: unknown
  retrieved_at: string
  freshness_category: ClaimFreshnessCategory
}

const TTL_MS: Record<ClaimFreshnessCategory, number | null> = {
  live_volatile: 30 * 60 * 1000,
  semi_volatile: 24 * 60 * 60 * 1000,
  stable_updatable: 7 * 24 * 60 * 60 * 1000,
  research_historical: null, // never expires
}

// Postgres unique indexes treat NULL as distinct across rows, so an
// (user_id, entity, metric, period) upsert with period = NULL never hits the
// ON CONFLICT target — every write would silently insert a fresh row instead
// of updating, breaking cache hits on re-ask. Phase 1's temp-key usage has no
// real period, so normalize null/undefined to '' here rather than passing
// NULL through the query/upsert.
function normalizePeriod(period: string | null | undefined): string {
  return period?.trim() ?? ''
}

export async function getCachedClaim(
  supabase: SupabaseClient,
  userId: string,
  entity: string,
  metric: string,
  period: string | null
): Promise<CachedClaim | null> {
  const normalizedPeriod = normalizePeriod(period)
  try {
    const { data, error } = await supabase
      .from('web_claim_cache')
      .select('results, retrieved_at, freshness_category')
      .eq('user_id', userId)
      .eq('entity', entity)
      .eq('metric', metric)
      .eq('period', normalizedPeriod)
      .maybeSingle()

    if (error) {
      console.error('[explorer-claim-cache] read failed:', error.message)
      return null
    }
    if (!data) {
      console.log(`[explorer-claim-cache] miss entity="${entity}" metric="${metric.slice(0, 80)}"`)
      return null
    }

    const category = data.freshness_category as ClaimFreshnessCategory
    const ttl = TTL_MS[category]
    const ageMs = Date.now() - new Date(data.retrieved_at as string).getTime()
    if (ttl !== null && ageMs > ttl) {
      console.log(
        `[explorer-claim-cache] stale entity="${entity}" metric="${metric.slice(0, 80)}" age_ms=${ageMs} ttl_ms=${ttl}`
      )
      return null
    }

    console.log(`[explorer-claim-cache] hit entity="${entity}" metric="${metric.slice(0, 80)}" age_ms=${ageMs}`)
    return data as CachedClaim
  } catch (error) {
    console.error('[explorer-claim-cache] read failed:', error)
    return null
  }
}

export async function setCachedClaim(
  supabase: SupabaseClient,
  userId: string,
  entity: string,
  metric: string,
  period: string | null,
  freshnessCategory: ClaimFreshnessCategory,
  results: unknown
): Promise<void> {
  const normalizedPeriod = normalizePeriod(period)
  try {
    const { error } = await supabase.from('web_claim_cache').upsert(
      {
        user_id: userId,
        entity,
        metric,
        period: normalizedPeriod,
        freshness_category: freshnessCategory,
        results,
        retrieved_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,entity,metric,period' }
    )
    if (error) {
      console.error('[explorer-claim-cache] write failed:', error.message)
      return
    }
    console.log(
      `[explorer-claim-cache] write entity="${entity}" metric="${metric.slice(0, 80)}" freshness=${freshnessCategory}`
    )
  } catch (error) {
    console.error('[explorer-claim-cache] write failed:', error)
  }
}

/**
 * Formats a cache hit for injection into turn_instructions. Native
 * `web_search` results carry no excerpt/snippet field — only
 * title/url/page_age — so this is deliberately terse; it cannot reuse
 * serializeSearchResults() (explorer-search.ts), which requires a real
 * excerpt string.
 */
export function formatCachedClaimInstruction(cached: CachedClaim): string {
  const rows = Array.isArray(cached.results)
    ? (cached.results as Array<{ title?: string; url?: string; page_age?: string | null }>)
    : []
  const lines = rows.map(
    (r, i) => `${i + 1}. ${r.title ?? 'untitled'} — ${r.url ?? ''}${r.page_age ? ` (published ${r.page_age})` : ''}`
  )
  return [
    'CACHED VERIFICATION (already searched this turn window — do not call web_search again for this claim):',
    `Verified ${cached.retrieved_at}, still within its freshness window.`,
    ...lines,
  ].join('\n')
}
