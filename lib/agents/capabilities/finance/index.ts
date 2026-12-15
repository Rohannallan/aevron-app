import type { CapabilityContext, CapabilityModuleResult } from '../types'
import { computeFinanceMetrics } from './compute-metrics'
import {
  detectFinanceMode,
  buildFinanceConceptBlock,
  formatLiveFieldChecklist,
} from '@/lib/agents/finance-domain'

export function runFinanceCapability(ctx: CapabilityContext): CapabilityModuleResult {
  const supplemental =
    ctx.supplementalContent?.trim() ||
    (ctx.financeChecklist
      ? typeof ctx.financeChecklist === 'string'
        ? ctx.financeChecklist
        : JSON.stringify(ctx.financeChecklist)
      : null)

  const computed = computeFinanceMetrics(ctx.captureContent, {
    supplementalContent: supplemental,
  })

  const mode = ctx.financeMode ?? detectFinanceMode(ctx.captureContent).mode

  const promptBlock = [
    computed.computedBlock,
    '',
    formatLiveFieldChecklist(mode),
    '',
    buildFinanceConceptBlock(mode),
    '',
    'FINANCE METHOD GATES:',
    '- Profitability analysis and cash-flow analysis are separate sections/thoughts.',
    '- Steelman: revenue/delivery growth, cash reserves, segment mix, investment timing, one-quarter noise.',
    '- Valuation conclusions require comps, SOTP, or DCF assumptions — or use the allowed soft language.',
    '- Speculative scenarios must be labeled speculative_scenario.',
    '- Label every multiple with its earnings/EBITDA period base (quarterly / annualised / TTM / forward).',
    '',
    'PERIOD / MULTIPLE ARITHMETIC (hard):',
    '- Trailing P/E = marketCap ÷ TTM or annualised earnings — NEVER marketCap ÷ one quarter of PAT as trailing.',
    '- Annualise quarterly EBITDA before EV/EBITDA or growth-to-annual-target multiples.',
    '- Forbidden: annual target ÷ quarterly EBITDA as "Nx current run-rate".',
    '',
    'STORE / UNIT ECONOMICS:',
    '- EBITDA ÷ ending store count = portfolio average only — not incremental ROCE.',
    '- Guided capex/store applies to new cohort unless disclosed.',
    '',
    'CASH VS PROFIT:',
    '- PAT ≠ funding capacity. Prefer OCF/FCF/cash+investments.',
    '- Never claim OCF unavailable/not disclosed if filings or checklist show cash from operations — quote it.',
    '- Never compare PAT to inventory loss as if same P&L layer.',
    '',
    'LISTING / VALUATION (hard):',
    '- Obey LISTING FACT + VALUATION COMPUTE when injected. Unknown ≠ unlisted. Listed ≠ claim no live quote.',
    '- Forbidden: invent EV/EBITDA or peer × bands when compute refuses or peers not_retrieved.',
    '- User-stated mark: use it; do not ask them to restate. Q×4 and FY targets only as labeled scenarios.',
    '- Analysis (stretched/fair) ≠ hold/add/sell essay unless decision language.',
    '',
    'WORKING CAPITAL HORIZON:',
    '- One-quarter ΔNWC / inventory build = period cash use, not structural funding failure, unless multi-period OCF says otherwise.',
    '',
    'EXPENSE READING:',
    '- Quote OpEx/R&D with period tags and units (mn/bn/crore). Never invent absolute OpEx from YoY % alone.',
    '- Do not mix quarterly and FY expense lines in one ratio.',
    '',
    'P&L LAYERING — INVENTORY (hard):',
    '- Default: inventory loss inside COGS → EBITDA. Forbidden: EBITDA − loss as additive cash drag.',
    '- Allowed: "EBITDA despite inventory loss of Y% of NOV" — margin constraint.',
    '',
    'CROSS-SUBSIDY:',
    '- Segment EBITDA mix ≠ proven internal funding. Need segment OCF/capex/WC or label hypothesis.',
    '',
    'MARGIN CEILINGS & FALSE PRECISION:',
    '- No invented structural ceilings or multi-quarter timelines without peers/guidance/model.',
    '',
    'TEST MANAGEMENT CLAIMS:',
    '- Test ROCE definition (numerator, denominator, cohort) before accepting.',
    '',
    'CAPITAL ALLOCATION — BUYBACKS:',
    '- AUTHORIZATION ≠ executed spend. No "forecloses investment" without evidence. No "leveraged bet" without debt funding.',
    '',
    'CUSTOMER CONCENTRATION:',
    '- If checklist has concentration status=found, use it.',
    '',
    'ANALOGY DISCIPLINE:',
    '- Graph analogies must not overpower company-specific arithmetic.',
  ].join('\n')

  return {
    moduleId: 'finance',
    promptBlock,
    artifacts: {
      finance_computed: {
        extracted: computed.extracted,
        derived: computed.derived,
        warnings: computed.warnings,
      },
      finance_mode: mode,
    },
  }
}
