/**
 * OS ledger-first injection stack — shared by Explorer + prepareAgentDomainContext.
 * Stages C prompt surface over A+B ledgers + validation + templates + hypotheses.
 */

import type { FinanceLivePack } from './types'
import { formatFinanceFactsBlock } from './fact-extract'
import { formatFinanceCalcLedgerBlock, buildFinanceCalcLedger } from './calc-service'
import {
  buildFinanceClaimLedger,
  formatFinanceClaimLedgerBlock,
  formatFinanceEvidenceStrengthChip,
} from './claim-ledger'
import {
  runFinanceValidationGates,
  formatFinanceValidationGateBlock,
  type FinanceValidationGateResult,
} from './validation-gates'
import {
  resolveFinanceCompanyTemplate,
  formatFinanceCompanyTemplateBlock,
} from './company-templates'
import {
  buildFinanceHypothesisTable,
  formatFinanceHypothesisTableBlock,
} from './hypothesis-table'
import { formatFinanceGraphSuppressBlock } from './graph-suppress'
import { formatCompletenessMissBlock } from './completeness-pass'
import {
  adjudicateFinanceContradictions,
  formatContradictionAdjudicationBlock,
} from './contradiction-adjudicate'
import { isFinancePackThinForAsk } from './thin-pack'
import {
  buildFinanceScenarioTable,
  formatFinanceScenarioTableBlock,
} from './thesis-scenarios'
import {
  buildFinanceForwardValuationForPack,
  formatFinanceForwardValuation,
} from './forward-valuation'
import {
  assessFinanceTableGaps,
  formatFinanceTablesFirstRule,
} from './table-completeness'
import { assessFinanceFy28Sensitivity, formatFinanceFy28SensitivityAssessment } from './fy28-sensitivity-contract'

/** P2 short evolving thesis shape (when pack is not thin). */
export function buildFinanceShortThesisShapeBlock(
  pack: FinanceLivePack | null | undefined,
  message: string
): string | null {
  if (isFinancePackThinForAsk(pack, message)) return null
  return [
    'FINANCE OUTPUT SHAPE — LEDGER-FIRST SHORT THESIS (prefer over long essays)',
    '1) Verified snapshot (5–8 metrics from FACT + CALC ledgers only; period+scope tagged)',
    '2) What changed (≤3 items; use Δpp/YoY from CALC ledger)',
    '3) What it means (1 thesis sentence)',
    '4) Counterargument (required)',
    '5) Unknowns (≤3; only after completeness — type as not_retrieved, never “unpublished”)',
    '6) Measure next (≤3)',
    '7) Connected thought (≤2, impact-gated; no decorative mega-caps)',
    formatFinanceEvidenceStrengthChip(pack),
  ].join('\n')
}

export type FinanceOsInjection = {
  block: string
  validation: FinanceValidationGateResult
  forceThinShape: boolean
}

/**
 * Build ledger-first control plane after pack resolve (facts+calcs should exist).
 */
export function buildFinanceOsInjection(input: {
  message: string
  pack: FinanceLivePack | null | undefined
  completenessStillMissing?: { key: string; reason: string; attempted: string[] }[]
}): FinanceOsInjection {
  const pack = input.pack ?? null
  const validation = runFinanceValidationGates(pack, input.message)

  // Ensure calcs exist for prompt even if pack path skipped attach
  const calcs =
    pack?.calcs?.length ? pack.calcs : pack ? buildFinanceCalcLedger(pack) : []
  const packForLedger = pack ? { ...pack, calcs } : null

  const claims = buildFinanceClaimLedger(packForLedger)
  const template = resolveFinanceCompanyTemplate(input.message, pack)
  const hyps = buildFinanceHypothesisTable(pack)
  const completeness =
    input.completenessStillMissing?.length
      ? formatCompletenessMissBlock({ stillMissing: input.completenessStillMissing })
      : pack?.source_notes?.some((n) => /COMPLETENESS: still/i.test(n))
        ? pack.source_notes.filter((n) => /COMPLETENESS/i.test(n)).join('\n')
        : null

  const shortShape = buildFinanceShortThesisShapeBlock(pack, input.message)
  const contradictions = formatContradictionAdjudicationBlock(
    adjudicateFinanceContradictions(pack)
  )
  const scenarios = formatFinanceScenarioTableBlock(buildFinanceScenarioTable(pack))
  const forwardValuation = pack
    ? buildFinanceForwardValuationForPack(pack, input.message)
    : null
  const tableAssess = assessFinanceTableGaps(pack?.raw_evidence ?? '', {
    message: input.message,
  })
  const tablesFirst = formatFinanceTablesFirstRule(tableAssess)
  const fy28Assessment = /FY\s*28|FY2028/i.test(`${input.message} ${pack?.raw_evidence ?? ''}`)
    ? formatFinanceFy28SensitivityAssessment(assessFinanceFy28Sensitivity(pack))
    : null

  // Stage C authority: facts + calcs bind prose; model may only interpret the ledger.
  const authority = [
    'FINANCE AUTHORITY (hard — Stage A facts + Stage B calcs before any prose):',
    '1) FACT LEDGER and CALC LEDGER are the only sources for asserted numbers, margins, Δpp, NCI, segment rows, net debt, capacity.',
    '2) Do not invent, average, or back into a figure that is not on those ledgers.',
    '3) Narrative interprets verified ledger rows only; never override a verified fact with analogy or prior graph colour.',
    '4) If a metric is missing after deepen / completeness → type not_retrieved; never “unresolved” or guess ranges.',
    pack?.facts?.length || calcs.length
      ? `5) This turn: facts=${pack?.facts?.length ?? 0} calcs=${calcs.length} — open with verified snapshot from ledgers.`
      : '5) Ledgers empty for material P&L — stay thin; no full analysis essay on invented figures.',
  ].join('\n')

  const block = [
    tablesFirst,
    authority,
    pack?.facts?.length
      ? formatFinanceFactsBlock(pack.facts)
      : null,
    formatFinanceCalcLedgerBlock(calcs),
    formatFinanceClaimLedgerBlock(claims),
    formatFinanceValidationGateBlock(validation),
    formatFinanceCompanyTemplateBlock(template),
    formatFinanceHypothesisTableBlock(hyps),
    scenarios,
    forwardValuation ? formatFinanceForwardValuation(forwardValuation) : null,
    fy28Assessment,
    completeness,
    contradictions,
    formatFinanceGraphSuppressBlock(),
    shortShape,
  ]
    .filter(Boolean)
    .join('\n\n')

  return {
    block,
    validation,
    forceThinShape: validation.forceThinShape,
  }
}
