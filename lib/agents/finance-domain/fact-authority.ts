import type { FinanceFact, FinanceSourceQuality } from './types'
import { financeFactValueCrore, financeFactsComparable } from './fact-normalize'

const QUALITY: Record<FinanceSourceQuality, number> = {
  filing: 6, presentation: 5, management: 4, vendor: 3, media: 2, analyst: 1, user: 0, unknown: 0,
}

export function financeFactAuthorityScore(fact: FinanceFact): number {
  return QUALITY[fact.source_quality] + (fact.confidence === 'high' ? 0.3 : fact.confidence === 'medium' ? 0.1 : 0)
}

export function selectAuthoritativeFinanceFact(facts: FinanceFact[]): FinanceFact | null {
  return [...facts].filter((f) => f.value != null).sort((a, b) => financeFactAuthorityScore(b) - financeFactAuthorityScore(a))[0] ?? null
}

export function findSecondaryFinanceFactVariances(facts: FinanceFact[], tolerancePct = 2): Array<{ authoritative: FinanceFact; secondary: FinanceFact; variance_pct: number }> {
  const out: Array<{ authoritative: FinanceFact; secondary: FinanceFact; variance_pct: number }> = []
  for (const fact of facts) {
    const comparable = facts.filter((other) => other !== fact && financeFactsComparable(fact, other))
    if (!comparable.length) continue
    const authoritative = selectAuthoritativeFinanceFact([fact, ...comparable])!
    if (fact === authoritative) continue
    const primary = financeFactValueCrore(authoritative); const secondary = financeFactValueCrore(fact)
    if (primary == null || secondary == null || primary === 0) continue
    const variance = ((secondary - primary) / Math.abs(primary)) * 100
    if (Math.abs(variance) > tolerancePct) out.push({ authoritative, secondary: fact, variance_pct: variance })
  }
  return out
}
