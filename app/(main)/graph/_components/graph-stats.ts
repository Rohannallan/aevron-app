/**
 * Percentile-rank helpers used to calibrate edge-strength tiers and node
 * radius against the currently-loaded graph's own distribution, rather than
 * fixed absolute `strength_score`/connection-count cutoffs (that distribution
 * varies per account). Computed once per `buildGraph()` call, never per-frame.
 */

export type StrengthTier = 'weak' | 'medium' | 'strong'

/**
 * Linear-interpolated percentile of a value already sorted ascending
 * (nearest-rank interpolation between the two bracketing indices).
 */
export function percentile(sortedAsc: number[], p: number): number {
  if (sortedAsc.length === 0) return 0
  if (sortedAsc.length === 1) return sortedAsc[0]
  const idx = (p / 100) * (sortedAsc.length - 1)
  const lo = Math.floor(idx)
  const hi = Math.ceil(idx)
  if (lo === hi) return sortedAsc[lo]
  const frac = idx - lo
  return sortedAsc[lo] + (sortedAsc[hi] - sortedAsc[lo]) * frac
}

/**
 * Tiers an edge's strength against the graph's own percentile cutoffs.
 * Calibrated for a dense, mostly-visible mesh (matching the production
 * reference look) rather than a stark few-bright/rest-invisible split:
 * roughly the bottom half is `weak`, the next third `medium`, the top ~15%
 * `strong`.
 */
export function computeStrengthTier(
  strength: number,
  lowCut: number,
  highCut: number
): StrengthTier {
  if (strength >= highCut) return 'strong'
  if (strength >= lowCut) return 'medium'
  return 'weak'
}
