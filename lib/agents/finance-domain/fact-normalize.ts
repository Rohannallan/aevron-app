import type { FinanceFact } from './types'

export function financeFactValueCrore(fact: FinanceFact | null | undefined): number | null {
  if (!fact || fact.value == null || !Number.isFinite(fact.value)) return null
  if (fact.currency !== 'INR' && fact.currency !== 'unknown') return null
  switch (fact.unit) {
    case 'crore': return fact.value
    case 'million': return fact.value / 10
    case 'billion': return fact.value * 100
    case 'lakh': return fact.value / 100
    case 'trillion': return fact.value * 100_000
    default: return null
  }
}

export function financeFactsComparable(a: FinanceFact, b: FinanceFact): boolean {
  const samePeriod = !a.period || !b.period || a.period.toLowerCase() === b.period.toLowerCase()
  const sameScope = a.scope === 'unknown' || b.scope === 'unknown' || a.scope === b.scope
  const sameSegment = a.segment === b.segment
  const sameBasis = a.accounting_type === 'unknown' || b.accounting_type === 'unknown' || a.accounting_type === b.accounting_type
  return a.metric === b.metric && samePeriod && sameScope && sameSegment && sameBasis
}

export function findFinanceFactConflicts(facts: FinanceFact[], tolerancePct = 2): Array<{ metric: string; facts: FinanceFact[] }> {
  const authority = (f: FinanceFact) => ({ filing: 6, presentation: 5, management: 4, vendor: 3, media: 2, analyst: 1, user: 0, unknown: 0 }[f.source_quality])
  const groups: FinanceFact[][] = []
  for (const fact of facts.filter((f) => financeFactValueCrore(f) != null)) {
    const group = groups.find((items) => financeFactsComparable(items[0]!, fact))
    if (group) group.push(fact)
    else groups.push([fact])
  }
  return groups.flatMap((items) => {
    if (items.length < 2) return []
    const topScore = Math.max(...items.map(authority))
    const authoritativeTier = items.filter((f) => authority(f) === topScore)
    const values = authoritativeTier.map((f) => financeFactValueCrore(f)!).filter(Number.isFinite)
    const lo = Math.min(...values)
    const hi = Math.max(...values)
    return lo === 0 ? (hi === 0 ? [] : [{ metric: items[0]!.metric, facts: authoritativeTier }])
      : ((hi - lo) / Math.abs(lo)) * 100 > tolerancePct ? [{ metric: items[0]!.metric, facts: authoritativeTier }] : []
  })
}
