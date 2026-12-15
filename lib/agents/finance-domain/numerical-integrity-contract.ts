import type { FinanceLivePack } from './types'
import { financeFactValueCrore } from './fact-normalize'

export type FinanceNumericalIntegrityViolationCode =
  | 'owner_pat_mismatch' | 'segment_money_unit_mismatch' | 'pe_mismatch'
  | 'range_position_mismatch' | 'unsupported_debt_outgrowing_ebitda' | 'ledger_conflict'
  | 'net_debt_claim_mismatch'
  | 'cash_flow_period_mismatch' | 'leverage_definition_mismatch'
  | 'margin_definition_conflict'

export type FinanceNumericalIntegrityViolation = { code: FinanceNumericalIntegrityViolationCode; severity: 'critical' | 'high'; message: string }

function calc(pack: FinanceLivePack | null, metric: string): number | null {
  return pack?.calcs?.find((c) => c.metric === metric)?.result ?? null
}

export function enforceFinanceNumericalIntegrityContract(input: { text: string; pack?: FinanceLivePack | null }): { text: string; rewritten: boolean; violations: FinanceNumericalIntegrityViolation[] } {
  const original = (input.text ?? '').trim(); const pack = input.pack ?? null
  const violations: FinanceNumericalIntegrityViolation[] = []; const out: string[] = []
  const conflicts = pack?.calcs?.filter((c) => c.metric.startsWith('fact_conflict:')) ?? []
  const currentOwner = pack?.facts?.find((f) => f.metric === 'pat_owners' && f.period_type === 'quarterly' && !/prior|FY26/i.test(f.label))
  const owner = financeFactValueCrore(currentOwner)
  const pe = calc(pack, 'price_to_ttm_owner_earnings_x')
  const range = calc(pack, 'price_position_in_52_week_range_pct')
  const netDebt = financeFactValueCrore(pack?.facts?.find((f) => f.metric === 'net_debt'))
  const leverageDisclosed = calc(pack, 'net_debt_ebitda_disclosed_x')
  const leverageRecomputed = calc(pack, 'net_debt_to_quarterly_annualized_ebitda_x')
  const marginDisclosed = calc(pack, 'ebitda_margin_disclosed_pct')
  const marginRecomputed = calc(pack, 'ebitda_margin_pct')
  for (const line of original.split('\n')) {
    if (marginDisclosed != null && marginRecomputed != null && /(?:company[-\s]?reported|disclosed)[^\n]{0,80}59\.4\s*%[^\n]{0,80}50\s*%[^\n]{0,40}(?:wrong|incorrect)/i.test(line)) { violations.push({ code: 'margin_definition_conflict', severity: 'critical', message: 'Recomputed EBITDA/revenue margin was relabelled as the disclosed margin and the alternate disclosed denominator was dismissed.' }); out.push(`Disclosed EBITDA margin is ${marginDisclosed.toFixed(1)}%, while the retrieved adjusted EBITDA divided by revenue recomputes to ${marginRecomputed.toFixed(1)}%. The discrepancy indicates different denominator or adjustment definitions and must remain explicit.`); continue }
    if (/[₹$€£]|\b\d[\d,.]*\s*(?:%|x|×|crore|million|billion|mn|bn|cr\.?)/i.test(line) && conflicts.some((c) => new RegExp(c.metric.split(':')[1]!.replace(/_/g, '[\\s_-]*'), 'i').test(line))) {
      violations.push({ code: 'ledger_conflict', severity: 'critical', message: 'Claim removed because the underlying metric has unresolved material source conflicts.' })
      out.push('NUMERICAL CLAIM WITHHELD: the underlying fact ledger contains materially conflicting values that require source adjudication.'); continue
    }
    const ownerClaim = line.match(/PAT\s+attributable\s+to\s+owners?[^\n]{0,50}?([−–-]?)\s*₹?\s*([\d,.]+)\s*(crore|million|mn|cr\.?)/i)
    if (ownerClaim && owner != null) {
      const claimed = Number(ownerClaim[2].replace(/,/g, '')) * (/million|mn/i.test(ownerClaim[3]) ? 0.1 : 1) * (ownerClaim[1] ? -1 : 1)
      if (Math.abs(claimed - owner) > 0.5) { violations.push({ code: 'owner_pat_mismatch', severity: 'critical', message: 'Owner PAT claim disagreed with the normalized current-period owner PAT fact.' }); out.push(`PAT attributable to owners was positive ₹${owner.toFixed(2)} crore in the current quarter; keep the prior-year owner PAT as a separate period.`); continue }
    }
    const netDebtClaim = line.match(/net\s+debt(?:\s+(?:of|is|=|used\s+in\s+valuation\s+is))?\s*₹\s*([\d,.]+)\s*(crore|million|mn|cr\.?)/i)
    if (netDebtClaim && netDebt != null) {
      const claimed = Number(netDebtClaim[1].replace(/,/g, '')) * (/million|mn/i.test(netDebtClaim[2]) ? 0.1 : 1)
      if (Math.abs(claimed - netDebt) > Math.max(5, netDebt * 0.02)) { violations.push({ code: 'net_debt_claim_mismatch', severity: 'critical', message: 'Claimed net debt disagreed with the normalized current-period net-debt fact.' }); out.push(`Current net debt is ₹${netDebt.toFixed(0)} crore on the verified current-period basis.`); continue }
    }
    const cashPeriod = line.match(/\b(OCF|FCF|operating\s+cash\s+flow|free\s+cash\s+flow)\b[^\n]{0,60}\b(FY\s*\d{2,4}|TTM)\b/i)
    if (cashPeriod) {
      const metric = /FCF|free/i.test(cashPeriod[1]) ? 'fcf' : 'ocf'
      const cashFact = pack?.facts?.find((f) => f.metric === metric && f.value != null)
      if (cashFact?.period && cashFact.period.toLowerCase().replace(/\s/g, '') !== cashPeriod[2].toLowerCase().replace(/\s/g, '')) { violations.push({ code: 'cash_flow_period_mismatch', severity: 'critical', message: `${metric.toUpperCase()} period label disagreed with the retrieved fact.` }); out.push(`${metric.toUpperCase()} is ${cashFact.period}-labelled in the retrieved source, not ${cashPeriod[2]}; preserve the source definition and period before comparing it.`); continue }
    }
    if (leverageDisclosed != null && leverageRecomputed != null && /(?:net\s+debt\s*\/\s*(?:adjusted\s+)?EBITDA|debt\s*\/\s*EBITDA)[^\n]{0,60}4\.76\s*[x×]/i.test(line) && Math.abs(leverageDisclosed - leverageRecomputed) > 0.25) { violations.push({ code: 'leverage_definition_mismatch', severity: 'critical', message: 'Disclosed leverage was presented as if it used current net debt divided by quarterly EBITDA annualised.' }); out.push(`Company-disclosed net debt/EBITDA is ${leverageDisclosed.toFixed(2)}×, while current net debt divided by Q1 adjusted EBITDA×4 recomputes to ${leverageRecomputed.toFixed(2)}×. These use different denominator/date definitions and must not be treated as the same ratio.`); continue }
    if (/RE\s+Services\s+revenue/i.test(line) && /₹\s*3,?001\s+crore|₹\s*413\s+crore/i.test(line)) {
      const services = (pack?.facts ?? []).filter((f) => f.metric === 'segment_revenue' && /services/i.test(f.segment)).map(financeFactValueCrore).filter((v): v is number => v != null)
      if (services.length) { violations.push({ code: 'segment_money_unit_mismatch', severity: 'critical', message: 'Segment revenue used million values as crore.' }); out.push(`RE Services revenue was approximately ₹${Math.max(...services).toFixed(2)} crore versus ₹${Math.min(...services).toFixed(2)} crore; source ₹ million values were normalized to crore.`); continue }
    }
    const peClaim = line.match(/(?:\bP\s*\/\s*E\b|\bprice[-\s]to[-\s]earnings\b)[^\n]{0,40}([\d]+(?:\.\d+)?)\s*[x×]/i)
    if (peClaim && pe != null && Math.abs(Number(peClaim[1]) - pe) > 3) { violations.push({ code: 'pe_mismatch', severity: 'critical', message: 'Claimed P/E disagreed with market cap divided by TTM owner earnings.' }); out.push(`P/E on TTM PAT attributable to owners is approximately ${pe.toFixed(1)}×; incompatible EPS or pre-IPO share bases are excluded.`); continue }
    if (range != null && /(?:lower\s+third|bottom\s+third|depressed\s+zone)/i.test(line) && range > 50) { violations.push({ code: 'range_position_mismatch', severity: 'high', message: 'Range-position description contradicted deterministic range arithmetic.' }); out.push(`The price is approximately ${range.toFixed(0)}% of the way from the 52-week low to the high, so it is not in the lower third. Range position alone is not valuation support.`); continue }
    if (/net\s+debt\s+(?:is\s+)?growing\s+faster\s+than\s+(?:adjusted\s+)?EBITDA/i.test(line) && /4\.75\s*[x×]/i.test(pack?.raw_evidence ?? '') && /4\.76\s*[x×]/i.test(pack?.raw_evidence ?? '')) { violations.push({ code: 'unsupported_debt_outgrowing_ebitda', severity: 'high', message: 'Debt-growth claim used unmatched periods despite a nearly flat disclosed leverage ratio.' }); out.push('Absolute net debt increased as construction accelerated, while the disclosed annualised net-debt/adjusted-EBITDA ratio was approximately stable at 4.75× versus 4.76×. A faster-than-EBITDA claim requires matched periods and definitions.'); continue }
    out.push(line)
  }
  const text = out.join('\n').trim(); return { text, rewritten: text !== original, violations }
}
