import type { FinanceLivePack } from './types'
import { computeValuationSnapshot } from './compute-valuation'

export type FinanceValuationBridgeViolationCode = 'scenario_equity_bridge_mismatch' | 'valuation_formula_mismatch'
export type FinanceValuationBridgeViolation = { code: FinanceValuationBridgeViolationCode; severity: 'critical'; message: string }

function number(raw: string): number { return Number(raw.replace(/,/g, '')) }

export function enforceFinanceValuationBridgeContract(input: { text: string; message: string; pack?: FinanceLivePack | null }): { text: string; rewritten: boolean; violations: FinanceValuationBridgeViolation[] } {
  const original = (input.text ?? '').trim(); const pack = input.pack ?? null; const violations: FinanceValuationBridgeViolation[] = []; const out: string[] = []
  const current = pack ? computeValuationSnapshot(pack, input.message) : null
  const sharesCalc = pack?.calcs?.find((c) => c.metric === 'share_count_implied_crore')?.result ?? null
  const netDebt = current?.netDebtCrore ?? null
  for (const line of original.split('\n')) {
    const scenario = line.match(/\b(bear|base|bull)\b[^\n]{0,100}\bEV\b[^₹\n]{0,20}₹\s*([\d,]+(?:\.\d+)?)\s*(?:crore|cr\.?)?[^\n]{0,100}(?:price|share)[^₹\n]{0,30}₹\s*([\d,]+(?:\.\d+)?)/i)
    if (scenario && netDebt != null && sharesCalc != null && sharesCalc > 0) {
      const ev = number(scenario[2]); const claimedPrice = number(scenario[3]); const equity = Math.max(0, ev - netDebt); const expectedPrice = equity / sharesCalc
      if (Math.abs(claimedPrice - expectedPrice) > Math.max(20, expectedPrice * 0.05)) {
        violations.push({ code: 'scenario_equity_bridge_mismatch', severity: 'critical', message: `${scenario[1]} scenario used EV as equity value or otherwise failed the EV-minus-net-debt bridge.` })
        out.push(`${scenario[1][0]!.toUpperCase()}${scenario[1].slice(1).toLowerCase()} scenario: EV ₹${ev.toFixed(0)} crore − net debt ₹${netDebt.toFixed(0)} crore = equity value ₹${equity.toFixed(0)} crore; ÷ ${sharesCalc.toFixed(2)} crore shares = approximately ₹${expectedPrice.toFixed(0)} per share.`)
        continue
      }
    }
    const formula = line.match(/EV[^₹\n]{0,20}₹\s*([\d,]+(?:\.\d+)?)\s*(?:crore|cr\.?)?[^\n]{0,80}EBITDA[^₹\n]{0,20}₹\s*([\d,]+(?:\.\d+)?)\s*(?:crore|cr\.?)?[^\n]{0,50}([\d]+(?:\.\d+)?)\s*[x×]/i)
    if (formula) {
      const ev = number(formula[1]); const ebitda = number(formula[2]); const claimed = number(formula[3]); const implied = ebitda > 0 ? ev / ebitda : NaN
      if (Number.isFinite(implied) && Math.abs(claimed - implied) > 0.5) {
        violations.push({ code: 'valuation_formula_mismatch', severity: 'critical', message: 'Claimed EV/EBITDA did not equal the EV divided by the stated EBITDA denominator.' })
        out.push(`The stated figures imply EV/EBITDA of ${implied.toFixed(1)}× (₹${ev.toFixed(0)} crore ÷ ₹${ebitda.toFixed(0)} crore), not ${claimed.toFixed(1)}×. Confirm whether the EBITDA figure was intended to be ₹${(ebitda / 10).toFixed(0)} crore before using the multiple.`)
        continue
      }
    }
    out.push(line)
  }
  const text = out.join('\n').trim(); return { text, rewritten: text !== original, violations }
}
