import type { FinanceLivePack } from './types'
import { computeValuationSnapshot } from './compute-valuation'

export type FinanceMetricIdentityViolationCode =
  | 'ev_ebitda_identity_mismatch'
  | 'capacity_scope_label_mismatch'
  | 'finance_cost_as_debt'
  | 'sga_denominator_mismatch'

export type FinanceMetricIdentityViolation = {
  code: FinanceMetricIdentityViolationCode
  severity: 'critical' | 'high'
  message: string
}

function claimedMultiple(line: string): number | null {
  const after = line.match(/EV\s*\/\s*EBITDA[^\d\n]{0,40}([\d]+(?:\.\d+)?)\s*[x×]/i)
  const before = line.match(/([\d]+(?:\.\d+)?)\s*[x×][^\n]{0,40}EV\s*\/\s*EBITDA/i)
  const value = Number(after?.[1] ?? before?.[1])
  return Number.isFinite(value) ? value : null
}

export function enforceFinanceMetricIdentityContract(input: {
  text: string
  message: string
  pack?: FinanceLivePack | null
}): { text: string; rewritten: boolean; violations: FinanceMetricIdentityViolation[] } {
  const original = (input.text ?? '').trim()
  const pack = input.pack ?? null
  const valuation = pack ? computeValuationSnapshot(pack, input.message) : null
  const violations: FinanceMetricIdentityViolation[] = []
  const out: string[] = []

  const powerCapacity = pack?.facts?.find(
    (fact) => fact.metric === 'capacity_mw' && /power\s+sales/i.test(fact.segment) && fact.value != null
  )
  const servicesCapacity = pack?.facts?.find(
    (fact) => fact.metric === 'capacity_mw' && /services/i.test(fact.segment) && fact.value != null
  )

  for (const line of original.split('\n')) {
    const multiple = claimedMultiple(line)
    if (
      multiple != null &&
      valuation?.impliedEvEbitda != null &&
      Math.abs(multiple - valuation.impliedEvEbitda) > 0.35
    ) {
      violations.push({
        code: 'ev_ebitda_identity_mismatch',
        severity: 'critical',
        message: `Claimed EV/EBITDA ${multiple.toFixed(1)}× does not match deterministic ${(valuation.impliedEvEbitda).toFixed(1)}×.`,
      })
      const ev = valuation.enterpriseValueCrore
      const denominator =
        valuation.ebitdaAnnualizedRunRateCrore ?? valuation.ebitdaCrore
      const marketCapMultiple =
        valuation.marketCapCrore != null && denominator != null && denominator > 0
          ? valuation.marketCapCrore / denominator
          : null
      out.push(
        `Current enterprise value is approximately ₹${ev?.toFixed(0) ?? '?'} crore (market capitalisation ₹${valuation.marketCapCrore?.toFixed(0) ?? '?'} crore plus net debt ₹${valuation.netDebtCrore?.toFixed(0) ?? '?'} crore). EV/annualised EBITDA is approximately ${valuation.impliedEvEbitda.toFixed(1)}×.${marketCapMultiple != null ? ` Market-cap/EBITDA is ${marketCapMultiple.toFixed(1)}× and must not be labelled EV/EBITDA.` : ''}`
      )
      continue
    }

    if (
      powerCapacity?.value != null &&
      servicesCapacity?.value != null &&
      new RegExp(`(?:total|overall)\\s+(?:operational\\s+)?(?:capacity|portfolio)[^\\n]{0,40}3[,.]?493|3[,.]?493\\s*MW[^\\n]{0,40}(?:total|overall)`, 'i').test(line)
    ) {
      violations.push({
        code: 'capacity_scope_label_mismatch',
        severity: 'critical',
        message: 'Power Sales capacity was labelled total operational capacity.',
      })
      out.push(`Operational RE Power Sales capacity is ${powerCapacity.value.toFixed(0)} MW and RE Services capacity is ${servicesCapacity.value.toFixed(0)} MW; total operational portfolio is approximately ${(powerCapacity.value + servicesCapacity.value).toFixed(0)} MW.`)
      continue
    }

    if (/₹?\s*2[,.]?547\s+crore[^.\n]{0,60}\b(?:annualised\s+)?project\s+debt\b/i.test(line)) {
      violations.push({ code: 'finance_cost_as_debt', severity: 'critical', message: 'Quarterly finance cost was misclassified as annualised project debt.' })
      out.push('₹2,547 million (approximately ₹254.7 crore) is quarterly finance cost, not annualised project debt.')
      continue
    }

    if (/SG&A[^\n]{0,80}(?:22\.75\s*%|12\.58\s*%)[^\n]{0,80}(?:total\s+income|revenue)/i.test(line)) {
      violations.push({ code: 'sga_denominator_mismatch', severity: 'high', message: 'Cash SG&A/adjusted EBITDA was labelled SG&A/total income.' })
      out.push('The 22.75% to 12.58% comparison is cash SG&A divided by adjusted EBITDA, not SG&A divided by total income. Power Sales SG&A/total income is a separate metric and period series.')
      continue
    }
    out.push(line)
  }

  const text = out.join('\n').trim()
  return { text, rewritten: text !== original, violations }
}
