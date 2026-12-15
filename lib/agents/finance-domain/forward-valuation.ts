import type { FinanceLivePack } from './types'
import { computeValuationSnapshot } from './compute-valuation'
import { financeSourceClass } from './retrieval-run'

export type FinanceComparable = {
  company: string
  ev_ebitda: number
  period: string
  as_of: string
  source_url: string
  source_class: 'exchange_or_regulator' | 'official_ir' | 'market_data'
}

export type FinanceForwardScenarioInput = {
  name: 'bear' | 'base' | 'bull'
  ebitda_crore: number
  net_debt_crore: number
  ev_ebitda: number
  rationale: string[]
}

export type FinanceForwardScenarioResult = FinanceForwardScenarioInput & {
  enterprise_value_crore: number
  equity_value_crore: number
  upside_downside_pct: number | null
  implied_share_price: number | null
}

export type FinanceForwardValuation = {
  eligible: boolean
  missing: string[]
  current_market_cap_crore: number | null
  current_share_price: number | null
  shares_crore: number | null
  peer_median_ev_ebitda: number | null
  scenarios: FinanceForwardScenarioResult[]
}

function median(values: number[]): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

function validComparable(peer: FinanceComparable): boolean {
  if (!peer.company.trim() || !peer.period.trim() || !peer.as_of.trim()) return false
  if (!Number.isFinite(peer.ev_ebitda) || peer.ev_ebitda <= 0 || peer.ev_ebitda > 100) return false
  try {
    const url = new URL(peer.source_url)
    return url.protocol === 'https:'
  } catch {
    return false
  }
}

export function extractVerifiedFinanceComparables(evidence: string): FinanceComparable[] {
  const out: FinanceComparable[] = []
  const re = /(?:peer|comparable)\s*:\s*([^;\n]{2,60});[^\n]{0,80}?EV\s*\/\s*EBITDA\s*[:=]\s*([\d.]+)\s*[x×];[^\n]{0,80}?period\s*[:=]\s*([^;\n]+);[^\n]{0,80}?as[_\s-]*of\s*[:=]\s*([^;\n]+);[^\n]{0,80}?source\s*[:=]\s*(https:\/\/\S+)/gi
  let match: RegExpExecArray | null
  while ((match = re.exec(evidence)) !== null) {
    const source = match[5]!.replace(/[),.]+$/, '')
    const sourceClass = financeSourceClass(source)
    if (!['exchange_or_regulator', 'official_ir', 'market_data'].includes(sourceClass)) continue
    const peer: FinanceComparable = {
      company: match[1]!.trim(),
      ev_ebitda: Number(match[2]),
      period: match[3]!.trim(),
      as_of: match[4]!.trim(),
      source_url: source,
      source_class: sourceClass as FinanceComparable['source_class'],
    }
    if (validComparable(peer)) out.push(peer)
  }
  return out
}

export function computeFinanceForwardValuation(input: {
  pack: FinanceLivePack
  message?: string
  scenarios: FinanceForwardScenarioInput[]
  comparables?: FinanceComparable[]
}): FinanceForwardValuation {
  const current = computeValuationSnapshot(input.pack, input.message)
  const sharesField = input.pack.fields.find((field) => field.key === 'shares_outstanding')
  const sharesMatch = sharesField?.value?.replace(/,/g, '').match(/([\d.]+)\s*(crore|cr)?/i)
  const sharesCrore = sharesMatch ? Number(sharesMatch[1]) : null
  const peers = (input.comparables ?? []).filter(validComparable)
  const peerMedian = median(peers.map((peer) => peer.ev_ebitda))
  const missing: string[] = []
  if (current.marketCapCrore == null) missing.push('current market capitalisation')
  if (!input.scenarios.length) missing.push('forward scenarios')
  if (!peers.length) missing.push('verified comparable-company observations')

  const scenarios = input.scenarios.map((scenario) => {
    const enterpriseValue = scenario.ebitda_crore * scenario.ev_ebitda
    const equityValue = Math.max(0, enterpriseValue - scenario.net_debt_crore)
    return {
      ...scenario,
      enterprise_value_crore: enterpriseValue,
      equity_value_crore: equityValue,
      upside_downside_pct:
        current.marketCapCrore != null && current.marketCapCrore > 0
          ? ((equityValue / current.marketCapCrore) - 1) * 100
          : null,
      implied_share_price:
        sharesCrore != null && sharesCrore > 0 ? equityValue / sharesCrore : null,
    }
  })

  return {
    eligible: missing.length === 0 && scenarios.some((s) => s.name === 'bear') && scenarios.some((s) => s.name === 'base') && scenarios.some((s) => s.name === 'bull'),
    missing,
    current_market_cap_crore: current.marketCapCrore,
    current_share_price: current.mark.value,
    shares_crore: sharesCrore,
    peer_median_ev_ebitda: peerMedian,
    scenarios,
  }
}

export function buildFinanceForwardValuationForPack(
  pack: FinanceLivePack,
  message?: string
): FinanceForwardValuation | null {
  const current = computeValuationSnapshot(pack, message)
  const ebitdaGuidance = pack.facts?.find((fact) => fact.metric === 'ebitda_guidance')?.value
  const debtGuidance = pack.facts?.find((fact) => fact.metric === 'net_debt_guidance')?.value
  if (
    ebitdaGuidance == null ||
    debtGuidance == null ||
    current.impliedEvEbitda == null
  ) return null
  const multiple = current.impliedEvEbitda
  return computeFinanceForwardValuation({
    pack,
    message,
    scenarios: [
      {
        name: 'bear',
        ebitda_crore: ebitdaGuidance * 0.85,
        net_debt_crore: debtGuidance * 1.1,
        ev_ebitda: multiple * 0.8,
        rationale: ['15% EBITDA shortfall', '10% net-debt overshoot', '20% multiple compression'],
      },
      {
        name: 'base',
        ebitda_crore: ebitdaGuidance,
        net_debt_crore: debtGuidance,
        ev_ebitda: multiple,
        rationale: ['management guidance achieved', 'current indicative multiple holds'],
      },
      {
        name: 'bull',
        ebitda_crore: ebitdaGuidance * 1.15,
        net_debt_crore: debtGuidance * 0.9,
        ev_ebitda: multiple * 1.2,
        rationale: ['15% EBITDA outperformance', '10% lower net debt', '20% multiple expansion'],
      },
    ],
    comparables: extractVerifiedFinanceComparables(pack.raw_evidence),
  })
}

export function formatFinanceForwardValuation(result: FinanceForwardValuation): string {
  const lines = ['FORWARD EQUITY VALUE (deterministic labelled scenarios)']
  for (const scenario of result.scenarios) {
    lines.push(
      `- ${scenario.name}: EBITDA ₹${scenario.ebitda_crore.toFixed(0)} Cr × ${scenario.ev_ebitda.toFixed(1)}× = EV ₹${scenario.enterprise_value_crore.toFixed(0)} Cr; less net debt ₹${scenario.net_debt_crore.toFixed(0)} Cr = equity ₹${scenario.equity_value_crore.toFixed(0)} Cr` +
        (scenario.upside_downside_pct == null ? '' : ` (${scenario.upside_downside_pct >= 0 ? '+' : ''}${scenario.upside_downside_pct.toFixed(1)}%)`) +
        ` — ${scenario.rationale.join('; ')}`
    )
  }
  if (result.peer_median_ev_ebitda != null) {
    lines.push(`Verified comparable median: ${result.peer_median_ev_ebitda.toFixed(1)}× EV/EBITDA.`)
  } else {
    lines.push('Comparable median: not_retrieved; scenario multiples must be independently justified.')
  }
  if (!result.eligible) lines.push(`Decision valuation incomplete: ${result.missing.join(', ')}.`)
  return lines.join('\n')
}
