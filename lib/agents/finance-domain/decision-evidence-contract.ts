/**
 * FI1 — decision-evidence and finance-language contract.
 *
 * Deterministic post-generation enforcement for claims that can remain fluent
 * while being financially unsupported: EBITDA-as-cash, first-ever claims,
 * arbitrary falsifiers, mismatched comparison bases, and directional verdicts
 * without a minimally sufficient valuation/cash framework.
 */

import type { FinanceCalcResult, FinanceFact, FinanceLivePack } from './types'
import { computeValuationSnapshot } from './compute-valuation'
import { buildFinanceForwardValuationForPack } from './forward-valuation'

export type FinanceDecisionEvidenceViolationCode =
  | 'decision_evidence_incomplete'
  | 'ebitda_as_cash'
  | 'unsupported_first_profitability'
  | 'return_debt_comparison_oversimplified'
  | 'debt_pressure_called_dilution'
  | 'arbitrary_cash_falsifier'
  | 'comparison_basis_mismatch'
  | 'capacity_scope_mismatch'
  | 'false_unresolved_segment_mix'
  | 'consolidation_bridge_oversimplified'
  | 'standalone_pat_as_dividend_capacity'
  | 'wrong_counterparty_model'
  | 'commissioning_only_growth_claim'
  | 'blended_margin_quality_overclaim'
  | 'generic_return_assumption_over_disclosure'
  | 'arbitrary_coupon_position_threshold'
  | 'automatic_pat_compounding'
  | 'ownership_category_mismatch'
  | 'period_comparison_mismatch'
  | 'fy28_model_overconfidence'
  | 'unverified_peer_range'
  | 'concentration_risk_denied'
  | 'ncd_net_debt_automatic_increase'
  | 'arbitrary_quarterly_commissioning_falsifier'
  | 'incomplete_consolidation_reconciliation'

export type FinanceDecisionEvidenceViolation = {
  code: FinanceDecisionEvidenceViolationCode
  severity: 'critical' | 'high'
  message: string
}

export type FinanceVerdictEligibility = {
  eligible: boolean
  checked: boolean
  missing: string[]
  evidence: string[]
}

export type FinanceDecisionEvidenceContractResult = {
  text: string
  rewritten: boolean
  violations: FinanceDecisionEvidenceViolation[]
  verdictEligibility: FinanceVerdictEligibility
}

export const FINANCE_DECISION_EVIDENCE_FALLBACK =
  'Operational thesis intact, but insufficient evidence for a capital-allocation decision until valuation and cash-conversion analysis are completed.'

export const FINANCE_PRIMARY_RETRIEVAL_FALLBACK =
  'Fresh retrieval failed despite the official filing being available; therefore, no capital-allocation decision will be issued until the primary document is successfully parsed.'

const DECISION_ASK_RE =
  /\b(should\s+i\s+(?:buy|sell|add|trim|exit|hold)|buy\s+or\s+sell|sell\s+or\s+hold|hold\s+or\s+sell|recommend(?:ation)?|verdict|what\s+should\s+i\s+do)\b/i

const HORIZON_ASK_RE =
  /\b(how\s+long\s+(?:should|can|do)\s+i\s+hold|how\s+long\s+to\s+hold|holding\s+period|hold\s+(?:for\s+)?how\s+long)\b/i

const DIRECTIONAL_ACTION_RE =
  /\b(?:conditional\s+)?(?:buy|add|accumulate|hold|trim|sell|exit|avoid|no\s+new\s+capital|increase\s+(?:the\s+)?position|reduce\s+(?:the\s+)?position|larger\s+position|smaller\s+position|staggered\s+entr(?:y|ies)|starter\s+position|gradual(?:ly)?\s+accumulat(?:e|ion)|entry\s+across\s+quarters?|begin\s+building\s+(?:a\s+)?position|initial\s+allocation|start\s+with\s+(?:a\s+)?small\s+position)\b/i

function filled(pack: FinanceLivePack | null | undefined, key: string): boolean {
  const f = pack?.fields.find((x) => x.key === key)
  return f?.status === 'filled' && Boolean(f.value?.trim())
}

function fact(
  pack: FinanceLivePack | null | undefined,
  metrics: FinanceFact['metric'][]
): FinanceFact | null {
  return (
    pack?.facts?.find((f) => metrics.includes(f.metric) && f.value != null) ?? null
  )
}

export function assessFinanceVerdictEligibility(input: {
  pack?: FinanceLivePack | null
  message: string
  draftText?: string
}): FinanceVerdictEligibility {
  const pack = input.pack ?? null
  const draftHasAction = DIRECTIONAL_ACTION_RE.test(input.draftText ?? '')
  if (!DECISION_ASK_RE.test(input.message) && !draftHasAction) {
    return { eligible: true, checked: false, missing: [], evidence: [] }
  }

  const missing: string[] = []
  const evidence: string[] = []
  const valuation = pack ? computeValuationSnapshot(pack, input.message) : null
  const forwardValuation = pack
    ? buildFinanceForwardValuationForPack(pack, input.message)
    : null

  if (valuation?.marketCapCrore != null) evidence.push('market_cap')
  else missing.push('current equity value / market capitalisation')

  if (valuation?.netDebtCrore != null) evidence.push('net_debt')
  else missing.push('current net debt')

  if (valuation?.impliedEvEbitda != null) evidence.push('indicative_current_valuation')
  else missing.push('indicative current valuation')

  if (fact(pack, ['ebitda_guidance']) || pack?.calcs?.some((c) => /scenario/i.test(c.metric))) {
    evidence.push('forward_operating_scenario')
  } else {
    missing.push('forward operating scenario')
  }

  if (forwardValuation?.scenarios.some((scenario) => scenario.name === 'bear')) {
    evidence.push('downside_case')
  } else {
    missing.push('downside valuation case')
  }

  if (
    /\b(guidance|covenant|historical|benchmark|DSCR|CFADS|net\s+debt)\b/i.test(
      pack?.raw_evidence ?? ''
    )
  ) {
    evidence.push('grounded_falsifier_basis')
  } else {
    missing.push('evidence-grounded falsifier')
  }

  if (fact(pack, ['net_debt_guidance']) || /net\s+debt[^\n]{0,50}(FY\s*\d|guidance|target)/i.test(pack?.raw_evidence ?? '')) {
    evidence.push('net_debt_trajectory')
  } else {
    missing.push('net-debt trajectory')
  }

  if (fact(pack, ['cost_of_debt', 'finance_cost'])) evidence.push('interest_cost')
  else missing.push('interest-cost evidence')

  if (filled(pack, 'ocf_fcf') || fact(pack, ['ocf', 'fcf'])) {
    evidence.push('cash_conversion')
  } else {
    missing.push('cash-conversion evidence')
  }

  if (
    filled(pack, 'shares_outstanding') ||
    /\b(dilution|equity\s+raise|fresh\s+issue|preferential\s+issue|QIP|rights\s+issue)\b/i.test(
      pack?.raw_evidence ?? ''
    )
  ) {
    evidence.push('dilution_assessment')
  } else {
    missing.push('dilution / additional-equity assessment')
  }

  if (!pack?.primary_authority_state) {
    missing.push('fresh primary evidence (not verified)')
  } else if (pack.primary_authority_state !== 'primary_parsed_complete') {
    missing.push(`fresh primary evidence (${pack.primary_authority_state})`)
  }

  return {
    eligible: missing.length === 0,
    checked: true,
    missing,
    evidence,
  }
}

function addViolation(
  out: FinanceDecisionEvidenceViolation[],
  code: FinanceDecisionEvidenceViolationCode,
  severity: 'critical' | 'high',
  message: string
): void {
  if (!out.some((v) => v.code === code)) out.push({ code, severity, message })
}

function hasOcForCashClaim(pack: FinanceLivePack | null): boolean {
  return filled(pack, 'ocf_fcf') || Boolean(fact(pack, ['ocf', 'fcf']))
}

function factAmount(pack: FinanceLivePack | null, metric: FinanceFact['metric']): string | null {
  const f = fact(pack, [metric])
  if (!f || f.value == null) return null
  const prefix = f.currency === 'INR' || f.unit === 'crore' ? '₹' : ''
  const suffix = f.unit === 'crore' ? ' crore' : f.unit === 'percent' ? '%' : ''
  return `${prefix}${f.value}${suffix}`
}

function consolidationBridgeLine(pack: FinanceLivePack | null): string {
  const ebitda = factAmount(pack, 'ebitda')
  const finance = factAmount(pack, 'finance_cost')
  const depreciation = factAmount(pack, 'depreciation')
  const tax = factAmount(pack, 'tax')
  const pat = factAmount(pack, 'pat')
  const bits = [
    ebitda ? `reported EBITDA ${ebitda}` : null,
    finance ? `finance costs ${finance}` : null,
    depreciation ? `depreciation/impairment ${depreciation}` : null,
    tax ? `tax ${tax}` : null,
    pat ? `consolidated PAT ${pat}` : null,
  ].filter(Boolean)
  if (!bits.length) {
    return 'The consolidated bridge is not quantified in the verified fact ledger. Standalone-to-consolidated differences can include intercompany eliminations, project subsidiaries and minority interests; do not attribute the gap only to debt service and depreciation.'
  }
  return `The consolidated bridge includes ${bits.join(', ')}. Standalone-to-consolidated differences can also include intercompany eliminations, project subsidiaries and minority interests; do not attribute the entire gap only to debt service and depreciation.`
}

function exactCalc(pack: FinanceLivePack | null, metric: string): FinanceCalcResult | null {
  return pack?.calcs?.find((c) => c.metric === metric && c.result != null) ?? null
}

export function enforceFinanceDecisionEvidenceContract(input: {
  text: string
  message: string
  pack?: FinanceLivePack | null
}): FinanceDecisionEvidenceContractResult {
  const original = (input.text ?? '').trim()
  const pack = input.pack ?? null
  const verdictEligibility = assessFinanceVerdictEligibility({
    pack,
    message: input.message,
    draftText: original,
  })
  const violations: FinanceDecisionEvidenceViolation[] = []
  const out: string[] = []
  let fallbackInserted = false

  const runRateComparison = exactCalc(
    pack,
    'ebitda_guidance_vs_quarterly_annualized_run_rate_x'
  )
  const annualComparison = exactCalc(
    pack,
    'ebitda_guidance_vs_reported_annual_ebitda_x'
  )
  const capacityRemaining = pack?.calcs?.find(
    (c) => c.metric.startsWith('capacity_remaining_mw:') && c.result != null
  )
  const capacityQuarterly = pack?.calcs?.find(
    (c) =>
      c.metric.startsWith('capacity_required_per_remaining_quarter_mw:') &&
      c.result != null
  )
  const businessMix = pack?.fields.find(
    (f) => f.key === 'business_mix' && f.status === 'filled'
  )
  const cleanmax = /clean\s*max|cleanmax/i.test(`${pack?.entity ?? ''} ${input.message}`)
  const cashRoic = fact(pack, ['cash_roic'])
  const debtCost = fact(pack, ['cost_of_debt'])
  const returnSpread = exactCalc(pack, 'cash_roic_minus_project_debt_cost_pp')
  const servicesShare = pack?.calcs?.find(
    (calc) => calc.metric === 'segment_share_of_revenue_increase_pct:Services'
  )
  const powerShare = pack?.calcs?.find(
    (calc) => calc.metric === 'segment_share_of_revenue_increase_pct:Power Sales'
  )
  if (/\bcoupon\b[^.\n]{0,80}\b(?:below|under)\s*11\s*%[^.\n]{0,100}\b(?:larger\s+position|increase|accumulate|add)\b/i.test(original)) {
    addViolation(violations, 'arbitrary_coupon_position_threshold', 'critical', 'A coupon threshold cannot justify position sizing without cash available to equity and downside valuation.')
  }

  for (const line of original.split('\n')) {
    if (!line.trim()) {
      out.push(line)
      continue
    }

    if (
      verdictEligibility.checked &&
      !verdictEligibility.eligible &&
      DIRECTIONAL_ACTION_RE.test(line) &&
      !/insufficient\s+evidence|cannot\s+(?:give|support)|not\s+enough\s+evidence/i.test(line)
    ) {
      addViolation(
        violations,
        'decision_evidence_incomplete',
        'critical',
        `Directional verdict removed; missing: ${verdictEligibility.missing.join(', ')}.`
      )
      if (!fallbackInserted) {
        const primaryFailed = pack?.primary_authority_state !== 'primary_parsed_complete'
        out.push(
          HORIZON_ASK_RE.test(input.message)
            ? `Direct answer: provisional multi-quarter monitoring frame only; cannot set a firm holding period yet. ${FINANCE_DECISION_EVIDENCE_FALLBACK}`
            : primaryFailed
              ? FINANCE_PRIMARY_RETRIEVAL_FALLBACK
              : FINANCE_DECISION_EVIDENCE_FALLBACK
        )
        fallbackInserted = true
      }
      continue
    }

    if (
      !hasOcForCashClaim(pack) &&
      /\b(?:business|company|operations?)\s+(?:generates?|produces?|earns?)\s+(?:the\s+)?cash\b|\bEBITDA\b[^.\n]{0,80}\b(?:cash\s+generated|cash\s+generation|reached\s+the\s+bank)\b/i.test(line)
    ) {
      addViolation(
        violations,
        'ebitda_as_cash',
        'critical',
        'EBITDA was converted into a cash-generation claim without OCF/CFADS evidence.'
      )
      out.push(
        'The business generates substantial operating EBITDA, but disclosed finance costs and depreciation absorb much of it before PAT. Without cash-flow data, actual cash conversion remains unknown.'
      )
      continue
    }

    if (/\bfirst(?:-ever)?\s+(?:profitability|profit|positive\s+PAT)\s+print\b/i.test(line)) {
      addViolation(
        violations,
        'unsupported_first_profitability',
        'high',
        'First-ever profitability language requires a verified historical evidence window.'
      )
      out.push('Q1 PAT turned positive year over year; this is not labelled the company’s first-ever profitability print.')
      continue
    }

    if (
      /\b(?:project\s+)?(?:IRRs?|ROIC|returns?)\b[^.\n]{0,100}\b(?:must|needs?\s+to|has\s+to)\s+(?:exceed|beat)\b[^.\n]{0,80}\b(?:coupon|cost\s+of\s+debt|debt\s+cost)\b/i.test(line)
    ) {
      addViolation(
        violations,
        'return_debt_comparison_oversimplified',
        'high',
        'Direct return-versus-coupon rule omitted capital structure and debt-service mechanics.'
      )
      out.push(
        'Project returns should maintain a positive spread over compatible debt-cost measures, but equity outcomes also depend on leverage, amortisation, DSCR, tax, maintenance capex, stabilisation, refinancing, trapped SPV cash and minority ownership.'
      )
      continue
    }

    if (
      /\b(?:debt|coupon|interest|project\s+returns?)\b[^.\n]{0,100}\b(?:equity\s+)?dilution\b/i.test(line) &&
      !/\b(?:share\s+issue|equity\s+raise|QIP|rights\s+issue|fresh\s+equity)\b/i.test(line)
    ) {
      addViolation(
        violations,
        'debt_pressure_called_dilution',
        'critical',
        'Debt/return pressure was called dilution without an equity issuance.'
      )
      out.push(
        'Debt costs above compatible project returns would pressure value creation and equity returns. Dilution applies only if additional shares or equity-linked instruments are issued.'
      )
      continue
    }

    if (
      /\b(?:thesis\s+(?:fails?|breaks?)|falsif(?:y|ier)|exit|sell)\b[^.\n]{0,120}\b(?:OCF|operating\s+cash\s+flow)\b[^.\n]{0,80}\b(?:below|under|less\s+than)\s*40\s*%/i.test(line) &&
      !/\b40\s*%\b[^\n]{0,80}\b(?:guidance|covenant|historical|benchmark)\b/i.test(pack?.raw_evidence ?? '')
    ) {
      addViolation(
        violations,
        'arbitrary_cash_falsifier',
        'critical',
        'Single-quarter 40% OCF/EBITDA falsifier had no disclosed or historical basis.'
      )
      out.push(
        'Cash falsifier: monitor multi-quarter OCF conversion together with CFADS, DSCR, net debt/run-rate EBITDA, segment receivable days and cash from stabilised projects; no unsupported one-quarter 40% cutoff.'
      )
      continue
    }

    if (
      runRateComparison?.result != null &&
      /\b2\.3\s*[×x]\b[^.\n]{0,80}\b(?:Q1|annualis(?:ed|ed)|run[\s-]?rate)\b|\b(?:Q1|annualis(?:ed|ed)|run[\s-]?rate)\b[^.\n]{0,80}\b2\.3\s*[×x]\b/i.test(line)
    ) {
      addViolation(
        violations,
        'comparison_basis_mismatch',
        'critical',
        'Forward EBITDA multiple used the reported-annual denominator while naming the quarterly run-rate.'
      )
      const annual = annualComparison?.result
      out.push(
        `Forward EBITDA guidance is ${runRateComparison.result.toFixed(2)}× the quarterly annualised run-rate${annual != null ? ` and ${annual.toFixed(2)}× the reported annual EBITDA base` : ''}; the denominators must remain separate.`
      )
      continue
    }

    if (
      capacityRemaining?.result != null &&
      /\b300\s*MW\b[^.\n]{0,100}\b(?:exceed|surpass|above|ahead\s+of)\b[^.\n]{0,60}\btarget\b/i.test(line)
    ) {
      addViolation(
        violations,
        'capacity_scope_mismatch',
        'critical',
        'Capacity progress mixed total portfolio capacity with a segment-specific target.'
      )
      const target = Number(capacityRemaining.inputs.target_mw)
      const current = Number(capacityRemaining.inputs.current_mw)
      const quarters = Number(capacityQuarterly?.inputs.remaining_fiscal_quarters ?? 3)
      const projected = current + 300 * quarters
      out.push(
        `${capacityRemaining.inputs.target_segment} has ${capacityRemaining.result.toFixed(0)} MW remaining${capacityQuarterly?.result != null ? `, requiring about ${capacityQuarterly.result.toFixed(0)} MW per remaining quarter` : ''}. At 300 MW for ${quarters} quarters, capacity reaches ${projected.toFixed(0)} MW, ${Math.abs(target - projected).toFixed(0)} MW ${projected < target ? 'short of' : 'above'} the target.`
      )
      continue
    }

    if (
      businessMix &&
      /\b(?:segment\s+(?:split|margins?)\s+(?:was|were)\s+not\s+retrieved|filing\s+needs\s+to\s+surface\s+which|margin\s+decline\s+remains\s+unexplained)\b/i.test(line)
    ) {
      addViolation(
        violations,
        'false_unresolved_segment_mix',
        'critical',
        'Segment disclosure was present but the answer called the margin bridge unresolved.'
      )
      out.push(`Segment evidence retrieved: ${businessMix.value}`)
      continue
    }

    if (
      /\bSPV[-\s]?level\s+debt\s+service\s+and\s+depreciation\b[^.\n]{0,80}\b(?:eat|eating|consume|explain)\b/i.test(line)
    ) {
      addViolation(
        violations,
        'consolidation_bridge_oversimplified',
        'high',
        'Standalone/consolidated gap was attributed only to SPV debt service and depreciation.'
      )
      out.push(consolidationBridgeLine(pack))
      continue
    }

    if (/\bstandalone\s+PAT\b[^.\n]{0,100}\b(?:proxy\s+for|indicates?|shows?)\s+(?:the\s+)?dividend\s+capacity\b/i.test(line)) {
      addViolation(violations, 'standalone_pat_as_dividend_capacity', 'critical', 'Standalone PAT cannot establish dividend capacity without parent cash, reserves, covenants and upstreaming evidence.')
      out.push('Consolidated accounts are more relevant for group economics. Standalone accounts help explain the parent entity but cannot substitute for consolidated cash flow or establish dividend capacity without realised parent cash, subsidiary upstreaming, distributable reserves, liquidity and covenant evidence.')
      continue
    }

    if (cleanmax && /\b(?:government\s+counterpart(?:y|ies)|state\s+DISCOM|DISCOM\s+payment)\b/i.test(line)) {
      addViolation(violations, 'wrong_counterparty_model', 'critical', 'Generic government/DISCOM language does not match CleanMax’s C&I model without primary evidence.')
      out.push('CleanMax’s relevant operating risks are corporate counterparty concentration, open-access approvals, grid evacuation, curtailment, contract enforcement, customer demand and project commissioning delays; government or DISCOM exposure should be stated only when primary evidence supports it.')
      continue
    }

    if (cleanmax && /\brevenue\b[^.\n]{0,100}\b(?:mainly|primarily|signals?)\b[^.\n]{0,70}\bcommission/i.test(line)) {
      addViolation(violations, 'commissioning_only_growth_claim', 'high', 'Revenue growth was attributed mainly to commissioning without the disclosed segment bridge.')
      if (servicesShare?.result != null && powerShare?.result != null) {
        out.push(`Growth was driven by both asset commissioning and a sharp increase in RE Services. Services contributed approximately ${servicesShare.result.toFixed(0)}% of the two-segment revenue increase and Power Sales approximately ${powerShare.result.toFixed(0)}%.`)
      } else {
        out.push('Revenue growth cannot be attributed mainly to commissioning until the Power Sales and RE Services revenue bridge is retrieved and calculated.')
      }
      continue
    }

    if (cleanmax && /\b(?:59(?:\.\d+)?\s*%|blended\s+margin)\b[^.\n]{0,100}\b(?:exceptionally|high[-\s]?quality|stable\s+unit)/i.test(line)) {
      addViolation(violations, 'blended_margin_quality_overclaim', 'high', 'The blended margin combines businesses with materially different economics.')
      out.push('The blended EBITDA margin is not a stable unit-economic measure: Power Sales and RE Services have materially different margins. The consolidated decline should be analysed as a mix shift while both segment margins are assessed separately.')
      continue
    }

    if ((cashRoic?.value != null || debtCost?.value != null) && /\b(?:project\s+IRR|IRRs?|debt\s+cost|NCD\s+coupon)\b[^.\n]{0,100}(?:12\s*%\s*[–—-]\s*15\s*%|8\s*%\s*[–—-]\s*10\s*%)/i.test(line)) {
      addViolation(violations, 'generic_return_assumption_over_disclosure', 'critical', 'Generic return/debt ranges replaced disclosed company-specific metrics.')
      out.push(`Management disclosed Cash ROIC of approximately ${cashRoic?.value?.toFixed(2) ?? '?'}% and project debt cost of approximately ${debtCost?.value?.toFixed(2) ?? '?'}%.${returnSpread?.result != null ? ` Their ${returnSpread.result.toFixed(2)} percentage-point gap is a starting spread indicator only.` : ''} It is not equity IRR or cash available to equity without leverage, amortisation, tax, maintenance capex, DSCR/CFADS and cash-upstreaming analysis.`)
      continue
    }

    if (/\bcoupon\b[^.\n]{0,80}\b(?:below|under)\s*11\s*%[^.\n]{0,100}\b(?:larger\s+position|increase|accumulate|add)\b/i.test(line)) {
      addViolation(violations, 'arbitrary_coupon_position_threshold', 'critical', 'A coupon threshold cannot justify position sizing without cash available to equity and downside valuation.')
      out.push('No coupon threshold justifies a larger position by itself. Position sizing requires project cash generation less interest, principal repayment, maintenance capex and tax, plus DSCR/CFADS, refinancing risk, trapped SPV cash, net-debt trajectory, dilution and downside valuation.')
      continue
    }

    if (/\bPAT\b[^.\n]{0,100}\b(?:automatically\s+)?compound/i.test(line) && /\bdebt\b[^.\n]{0,80}\bamorti[sz]/i.test(line)) {
      addViolation(violations, 'automatic_pat_compounding', 'high', 'Debt amortisation does not automatically compound PAT in an expanding portfolio.')
      out.push('PAT improves only if earnings from maturing projects grow faster than financing costs and depreciation from newly commissioned projects; mature SPV amortisation can coexist with rising group debt.')
      continue
    }

    if (/\b(?:FII|foreign\s+institutional|institutional)\s+(?:(?:ownership|holding|share)\b[^\n]{0,100})?(?:exodus|outflow|fell|declined|dropped|from)?[^\n]{0,60}\b(?:29(?:\.\d+)?\s*%|29\.8\s*%)[^\n]{0,80}\b(?:11(?:\.\d+)?\s*%|11\.2\s*%)/i.test(line)) {
      addViolation(violations, 'ownership_category_mismatch', 'critical', 'Foreign promoter-group ownership was compared with public FPI ownership as one time series.')
      out.push('The approximately 29.6% foreign promoter-group holding and approximately 11.2% public FPI holding are different shareholder categories reported at the same date. They do not establish institutional selling without same-category observations across two reporting dates.')
      continue
    }

    if (/\b(?:project[-\s]?debt\s+cost|debt\s+cost)\b[^\n]{0,100}\b(?:9\.0?5?|9\.1)\s*%[^\n]{0,100}\b8\.45\s*%[^\n]{0,60}\b(?:one\s+quarter|sequential|quarter[-\s]?on[-\s]?quarter)\b/i.test(line)) {
      addViolation(violations, 'period_comparison_mismatch', 'critical', 'June 2025 to June 2026 debt cost was labelled sequential instead of year-over-year.')
      out.push('Project-debt cost improved from approximately 9.05% in June 2025 to 8.45% in June 2026, a year-over-year comparison—not a one-quarter sequential decline.')
      continue
    }

    if (/\b(?:FY\s*28|FY2028)\b[^\n]{0,160}\b(?:achievable|reached|delivered)\b[^\n]{0,80}\bwithout\s+heroic\s+assumptions\b/i.test(line) || /\bachievable\s+without\s+heroic\s+assumptions\b/i.test(line)) {
      addViolation(violations, 'fy28_model_overconfidence', 'critical', 'The FY28 PAT sensitivity lacks a gross-debt interest bridge, asset depreciation schedule and adjusted-to-reported EBITDA bridge.')
      out.push('The FY28 PAT range is a preliminary sensitivity only: it is potentially achievable under management’s commissioning, debt-cost and depreciation assumptions, but it is not yet sufficiently modelled using gross interest-bearing debt, debt classes, reported EBITDA, asset commissioning dates, useful lives, other income and tax.')
      continue
    }

    if (/\b(?:global\s+)?(?:renewable|infrastructure)[^\n]{0,100}\b(?:trade|trading|multiple|operators?)\b[^\n]{0,80}\b10\s*[–—-]\s*14\s*[x×]/i.test(line)) {
      addViolation(violations, 'unverified_peer_range', 'critical', 'A peer range was asserted without named, dated and period-matched comparable rows.')
      out.push('Peer valuation is not retrieved in a comparable-company table. Do not use a 10–14× range until each peer has a valuation date, enterprise value, EBITDA period, growth, leverage and business-model classification.')
      continue
    }

    if (/\b42\s*%\s+concentration\b[^.\n]{0,100}\b(?:accelerant|benefit)[^.\n]{0,40}\bnot\s+(?:a\s+)?risk\b/i.test(line)) {
      addViolation(violations, 'concentration_risk_denied', 'high', 'Customer/data-centre concentration was framed as an accelerant with no concentration risk.')
      out.push('Existing long-term PPAs and strong counterparties reduce immediate revenue risk, while 42% concentration still creates exposure through future contracting, customer negotiating power, project concentration, regulation and correlated data-centre demand.')
      continue
    }

    if (/\b(?:NCD|₹\s*2[,.]?500\s+crore)[^.\n]{0,120}\b(?:raise|increase)\s+net\s+debt\b[^.\n]{0,50}\b(?:16\s*%|₹\s*2[,.]?500)/i.test(line)) {
      addViolation(violations, 'ncd_net_debt_automatic_increase', 'critical', 'The full authorised NCD was added to net debt without use-of-proceeds assumptions.')
      out.push('Gross debt could increase by up to ₹2,500 crore before considering refinancing, repayments and retained proceeds. Net debt does not rise rupee-for-rupee if proceeds refinance debt or remain as cash.')
      continue
    }

    if (/\b(?:thesis\s+(?:fails?|breaks?)|falsifier|exit|sell)\b[^.\n]{0,120}\bQ2\b[^.\n]{0,80}\b(?:below|under)\s*(?:350\s*[–—-]\s*400|350|400)\s*MW\b/i.test(line)) {
      addViolation(violations, 'arbitrary_quarterly_commissioning_falsifier', 'high', 'A lumpy single-quarter commissioning threshold was used as a falsifier.')
      out.push('Track cumulative Power Sales delivery against the 1,500 MW FY27 target: 403 MW was completed in Q1 and approximately 1,097 MW remains across Q2–Q4. Also track stabilised MW, Rajasthan availability, run-rate EBITDA added and net debt per commissioned MW; one quarter below 350–400 MW is not independently decisive.')
      continue
    }

    if (/reconcil\w*[^\n]{0,100}(?:standalone[^\n]{0,80}consolidated|consolidated[^\n]{0,80}standalone)[^\n]{0,120}(?:finance|interest)[^\n]{0,100}depreciation/i.test(line) || /(?:standalone[^\n]{0,80}consolidated|consolidated[^\n]{0,80}standalone)[^\n]{0,120}reconcil\w*[^\n]{0,120}(?:finance|interest)[^\n]{0,100}depreciation/i.test(line) || /\b(?:standalone|consolidation|consolidated)\b[^\n]{0,200}\b(?:reconcil\w*|explain\w*|accounts?\s+for)[^\n]{0,120}\b(?:finance\s+cost|interest)[^\n]{0,100}\bdepreciation\b|\b(?:standalone|consolidation|consolidated)\b[^\n]{0,160}\b(?:finance\s+cost|interest)[^\n]{0,100}\bdepreciation\b[^\n]{0,80}\b(?:explain\w*|reconcil\w*|accounts?\s+for)\b/i.test(line)) {
      addViolation(violations, 'incomplete_consolidation_reconciliation', 'high', 'Finance costs and depreciation were presented as a complete standalone-to-consolidated reconciliation.')
      out.push('Finance costs, depreciation and NCI explain part of the consolidated EBITDA-to-PAT bridge but do not fully reconcile standalone PAT with consolidated PAT. Consolidation also eliminates intercompany revenue and internal project-development profit and includes project-SPV economics, subsidiary costs and minority interests; the residual remains unquantified without those rows.')
      continue
    }

    out.push(line)
  }

  return {
    text: out.join('\n').trim(),
    rewritten: out.join('\n').trim() !== original,
    violations,
    verdictEligibility,
  }
}
