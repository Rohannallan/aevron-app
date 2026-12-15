/**
 * PR1 — short TTL quote cache so Explorer/capture don't re-hit Yahoo every turn.
 * Process-local Map (warm Fluid instances). Failures are never cached as prices.
 */

import type { FinanceQuoteSnapshot } from './market-data'

const DEFAULT_TTL_MS = 10 * 60 * 1000 // 10 minutes

type CacheEntry = {
  snapshot: FinanceQuoteSnapshot
  expiresAt: number
}

const cache = new Map<string, CacheEntry>()

export function quoteCacheKey(candidates: string[]): string {
  return candidates
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean)
    .join('|')
}

export function getCachedQuote(
  key: string,
  now = Date.now()
): FinanceQuoteSnapshot | null {
  if (!key) return null
  const hit = cache.get(key)
  if (!hit) return null
  if (hit.expiresAt <= now) {
    cache.delete(key)
    return null
  }
  if (hit.snapshot.last_price == null || hit.snapshot.source === 'unavailable') {
    return null
  }
  return { ...hit.snapshot, raw_note: `${hit.snapshot.raw_note ?? ''} (cache)`.trim() }
}

export function setCachedQuote(
  key: string,
  snapshot: FinanceQuoteSnapshot,
  ttlMs = DEFAULT_TTL_MS,
  now = Date.now()
): void {
  if (!key) return
  if (snapshot.last_price == null || snapshot.source === 'unavailable') return
  cache.set(key, { snapshot: { ...snapshot }, expiresAt: now + ttlMs })
}

/** Test helper — clear process cache. */
export function clearQuoteCache(): void {
  cache.clear()
}

export function quoteCacheSize(): number {
  return cache.size
}
