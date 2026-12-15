/**
 * Soft arithmetic risk scan on Analyst (or other finance-stance) output text.
 * Does not block persistence — returns warnings for input_context + logs.
 */

import type { ComputedFinanceMetrics } from './compute-metrics'

export type FinanceArithmeticWarning = {
  code: string
  message: string
  severity: 'high' | 'medium'
}

/**
 * Scan model prose for known period / unit-econ arithmetic failure modes.
 * Prefer pairing with deterministic `computeFinanceMetrics` derived values.
 */
export function scanFinanceArithmeticRisks(
  outputText: string,
  computed?: ComputedFinanceMetrics | null
): FinanceArithmeticWarning[] {
  const warnings: FinanceArithmeticWarning[] = []
  const t = outputText

  // Unlabeled huge trailing P/E while we know quarterly misuse figure
  const hugePe = t.match(
    /(?:trailing\s+)?P\/E\s*(?:of|at|around|near|~|approx(?:imately)?\.?)?\s*(~?\s*)?([\d,]{3,})\s*[×xX]/i
  )
  if (!hugePe) {
    // fallback: "3100× trailing" / "3100x P/E"
    const alt = t.match(/([\d,]{3,})\s*[×xX]\s*(?:trailing\s+)?(?:P\/E|earnings)/i)
    if (alt) {
      const claimed = Number(String(alt[1]).replace(/,/g, ''))
      const misuse = computed?.derived.peIfQuarterlyMisusedAsTrailing
      const correct = computed?.derived.trailingPeFromAnnualizedPat
      if (
        misuse != null &&
        Number.isFinite(claimed) &&
        claimed > 500 &&
        Math.abs(claimed - misuse) / misuse < 0.35
      ) {
        warnings.push({
          code: 'quarterly_pat_as_trailing_pe',
          severity: 'high',
          message: `Output trailing P/E ~${claimed}× matches marketCap÷quarterly PAT (~${misuse.toFixed(0)}×). Prefer annualised ~${correct?.toFixed(0) ?? '?'}×.`,
        })
      } else if (Number.isFinite(claimed) && claimed > 1500) {
        warnings.push({
          code: 'extreme_trailing_pe',
          severity: 'high',
          message: `Extreme trailing P/E ~${claimed}× — verify earnings period (quarterly vs TTM/annualised) before publishing.`,
        })
      }
    }
  } else {
    const claimed = Number(String(hugePe[2]).replace(/,/g, ''))
    const misuse = computed?.derived.peIfQuarterlyMisusedAsTrailing
    const correct = computed?.derived.trailingPeFromAnnualizedPat
    if (
      misuse != null &&
      Number.isFinite(claimed) &&
      claimed > 500 &&
      Math.abs(claimed - misuse) / misuse < 0.35
    ) {
      warnings.push({
        code: 'quarterly_pat_as_trailing_pe',
        severity: 'high',
        message: `Output trailing P/E ~${claimed}× matches marketCap÷quarterly PAT (~${misuse.toFixed(0)}×). Prefer annualised ~${correct?.toFixed(0) ?? '?'}×.`,
      })
    } else if (Number.isFinite(claimed) && claimed > 1500) {
      warnings.push({
        code: 'extreme_trailing_pe',
        severity: 'high',
        message: `Extreme trailing P/E ~${claimed}× — verify earnings period (quarterly vs TTM/annualised) before publishing.`,
      })
    }
  }

  // Annual target ÷ quarter called "current run-rate"
  if (
    /\b(~?\d+(?:\.\d+)?)\s*[×x]\s*(?:the\s+)?(?:current\s+)?(?:run[\s-]?rate|current\s+level|today'?s\s+EBITDA)\b/i.test(
      t
    ) &&
    computed?.derived.growthMultipleIfQuarterMisused != null
  ) {
    const m = t.match(
      /\b(~?\d+(?:\.\d+)?)\s*[×x]\s*(?:the\s+)?(?:current\s+)?(?:run[\s-]?rate|current\s+level)/i
    )
    const claimed = m ? Number(m[1]) : NaN
    const misuse = computed.derived.growthMultipleIfQuarterMisused
    if (Number.isFinite(claimed) && Math.abs(claimed - misuse) / misuse < 0.4) {
      warnings.push({
        code: 'annual_target_over_quarter',
        severity: 'high',
        message: `Run-rate multiple ~${claimed}× matches annual target÷quarter (~${misuse.toFixed(1)}×). Use annual÷annualised ~${computed.derived.growthMultipleToAnnualTarget?.toFixed(1) ?? '?'}×.`,
      })
    }
  }

  if (
    /EBITDA\s+(?:per|\/)\s*store/i.test(t) &&
    !/portfolio\s+average|ending\s+store|not\s+incremental/i.test(t)
  ) {
    warnings.push({
      code: 'ebitda_per_store_unlabeled',
      severity: 'medium',
      message:
        'EBITDA per store cited without labeling portfolio average vs incremental new-store economics.',
    })
  }

  if (
    /(?:₹|Rs\.?)?\s*[\d.]+\s*crore[^\n.]{0,40}per\s+store[^\n.]{0,80}(?:all|every|each\s+of\s+the)\s+[\d,]+\s*stores?/i.test(
      t
    ) ||
    /(?:all|every)\s+[\d,]+\s*stores?[^\n.]{0,60}(?:₹|Rs\.?)?\s*[\d.]+\s*crore[^\n.]{0,20}per\s+store/i.test(
      t
    )
  ) {
    warnings.push({
      code: 'capex_applied_to_all_stores',
      severity: 'high',
      message:
        'Guided per-store capex appears applied to the full historical store base — cohort gate.',
    })
  }

  if (
    /(?:PAT|net\s+profit)[^\n.]{0,80}(?:fund|funding|finance|pay\s+for)/i.test(t) ||
    /(?:fund|funding)[^\n.]{0,40}(?:with|from)\s+(?:PAT|net\s+profit)/i.test(t)
  ) {
    warnings.push({
      code: 'pat_as_funding_capacity',
      severity: 'high',
      message: 'PAT/net profit treated as cash available to fund growth — prefer OCF/FCF/cash.',
    })
  }

  if (
    /(?:cash\s+burn|burning\s+cash|cash\s+runway)[^\n.]{0,80}(?:cash|liquidity)/i.test(t) &&
    /investments?|marketable|liquid\s+investments/i.test(t) === false &&
    /(?:only|just|merely)\s+(?:₹|Rs\.?|\$)?[\d.]+\s*(?:crore|billion|bn)/i.test(t)
  ) {
    warnings.push({
      code: 'cash_definition_narrow',
      severity: 'medium',
      message:
        'Cash-burn narrative may use a narrow cash definition — reconcile cash vs cash+investments before burn claims.',
    })
  }

  if (
    /inventory\s+(?:loss|shrinkage|wastage)[^\n.]{0,80}(?:×|x|times)\s*(?:EBITDA|ebitda)/i.test(t) &&
    !/peer|industry|disclosed\s+normal|source|despite/i.test(t)
  ) {
    warnings.push({
      code: 'shrinkage_overconfident',
      severity: 'medium',
      message:
        'Inventory loss framed as × EBITDA without peer/source context — shrinkage gate.',
    })
  }

  // P&L layering: inventory treated as additive outside EBITDA
  const doubleCount =
    /(?:EBITDA|ebitda)[^\n.]{0,60}(?:−|-|minus|less|after\s+subtracting|net\s+of)[^\n.]{0,40}inventory\s+(?:loss|shrinkage)/i.test(
      t
    ) ||
    /inventory\s+(?:loss|shrinkage)[^\n.]{0,60}(?:−|-|minus|on\s+top\s+of|in\s+addition\s+to|outside|beyond)[^\n.]{0,40}(?:EBITDA|ebitda)/i.test(
      t
    ) ||
    /(?:cash\s+drag|additional\s+cash\s+drain|hidden\s+(?:loss|subsid)|net[\s-]subsidis)[^\n.]{0,80}(?:inventory|shrinkage)/i.test(
      t
    ) ||
    /(?:inventory|shrinkage)[^\n.]{0,80}(?:cash\s+drag|additional\s+cash\s+drain|hidden\s+(?:loss|subsid)|net[\s-]subsidis)/i.test(
      t
    ) ||
    (computed?.extracted.inventoryLossAlreadyInEbitda !== false &&
      computed?.derived.inventoryLossToEbitdaIfDoubleCounted != null &&
      /(?:roughly|about|approximately|~)?\s*3\s*[×x]\s*(?:the\s+)?(?:reported\s+)?EBITDA/i.test(t) &&
      /inventory|shrinkage/i.test(t))

  if (doubleCount) {
    warnings.push({
      code: 'inventory_loss_double_count',
      severity: 'high',
      message:
        'Inventory loss treated as additive outside EBITDA (or as cash drag/hidden subsidy). If losses are in COGS, use "EBITDA despite loss rate" — not EBITDA − loss.',
    })
  }

  if (
    /(?:PAT|net\s+profit|net\s+margin)[^\n.]{0,100}inventory\s+(?:loss|shrinkage)/i.test(t) ||
    /inventory\s+(?:loss|shrinkage)[^\n.]{0,100}(?:PAT|net\s+profit|profitability\s+buffer|headline\s+profit)/i.test(
      t
    )
  ) {
    warnings.push({
      code: 'pat_vs_inventory_loss',
      severity: 'high',
      message:
        'PAT compared to inventory loss across P&L layers — invalid; losses sit in COGS long before PAT.',
    })
  }

  if (
    /cross[\s-]?subsid/i.test(t) &&
    !/hypothesis|aevron_inference|segment\s+OCF|segment\s+(?:operating\s+)?cash|without\s+(?:segment|cash[\s-]flow)/i.test(
      t
    )
  ) {
    warnings.push({
      code: 'cross_subsidy_unproven',
      severity: 'medium',
      message:
        'Cross-subsidy asserted without segment cash-flow evidence — keep as hypothesis or cite OCF/capex/WC.',
    })
  }

  if (
    /(?:structural\s+)?(?:ceiling|near\s+(?:its\s+)?(?:structural\s+)?ceiling|already\s+at\s+(?:or\s+near\s+)?(?:the\s+)?(?:structural\s+)?ceiling)/i.test(
      t
    ) &&
    /(?:margin|marketplace|duopoly)/i.test(t) &&
    !/peer|management\s+guid|disclosed\s+ceiling|hypothesis|speculation|aevron_inference/i.test(t)
  ) {
    warnings.push({
      code: 'invented_margin_ceiling',
      severity: 'medium',
      message:
        'Structural margin ceiling claimed without peers or management guidance — label speculation.',
    })
  }

  if (
    /(?:two|2|three|3)\s*(?:to|-)?\s*(?:three|3)?\s*quarters?/i.test(t) &&
    /(?:subsid|cross[\s-]?subsid|decelerat|slowdown|P&L\s+drag)/i.test(t) &&
    !/model|scenario|sensitivit|under\s+(?:a|the)\s+assumption/i.test(t)
  ) {
    warnings.push({
      code: 'false_precision_timeline',
      severity: 'medium',
      message:
        'Invented multi-quarter timeline for subsidy/deceleration without a stated funding-gap model.',
    })
  }

  if (
    /(?:like|as\s+with|echoes|mirrors)\s+Tesla/i.test(t) &&
    /(?:Eternal|Blinkit|Zomato|quick\s*commerce)/i.test(t)
  ) {
    warnings.push({
      code: 'forced_tesla_analogy',
      severity: 'medium',
      message:
        'Tesla analogy forced onto a different business — prefer company-specific math over graph homology metaphors.',
    })
  }

  // One-quarter WC → structural cash claim
  const structuralWc =
    /structural\s+(?:cash|funding|liquidity|working[\s-]?capital|WC)\b/i.test(t) ||
    /(?:structural\s+)?(?:funding\s+gap|cash\s+problem|cash\s+crisis|liquidity\s+crisis)/i.test(t)
  const oneQuarterWc =
    /\b(?:Q[1-4]|this\s+quarter|one\s+quarter|quarterly)\b/i.test(t) &&
    /\b(?:working\s+capital|Δ?\s*NWC|inventory\s+build|receivables|payables|WC\s+(?:spike|swing|build))\b/i.test(
      t
    )
  const multiPeriodCash =
    /\b(?:TTM|trailing|three\s+years?|multi[\s-]?year|several\s+quarters|FY\d{2}.+FY\d{2})\b/i.test(t) &&
    /\b(?:OCF|operating\s+cash|FCF)\b/i.test(t)
  if (structuralWc && oneQuarterWc && !multiPeriodCash) {
    warnings.push({
      code: 'wc_structural_overclaim',
      severity: 'high',
      message:
        'Structural cash/funding claim from one-quarter WC/inventory movement — treat as period cash use unless multi-period OCF supports it.',
    })
  }

  // Expense period mix / unit mismatch cues in prose
  if (
    /(?:operating\s+expenses?|OpEx|R&D)[^\n.]{0,80}(?:YoY|year[\s-]on[\s-]year|%)/i.test(t) &&
    /(?:per\s+\$1|for\s+every\s+\$1|OpEx\s+per)\s*(?:of\s+)?revenue/i.test(t) &&
    computed?.extracted.operatingExpenses == null
  ) {
    warnings.push({
      code: 'opex_unit_mismatch',
      severity: 'high',
      message:
        'OpEx-per-revenue dollar ratio without absolute OpEx levels — do not invent from YoY % alone.',
    })
  }

  if (
    /(?:operating\s+expenses?|OpEx|R&D)[^\n.]{0,120}\bQ[1-4]\b/i.test(t) &&
    /(?:operating\s+expenses?|OpEx|R&D|revenue)[^\n.]{0,120}\bFY\s*\d{2,4}\b/i.test(t) &&
    /(?:grew|growth|vs\.?|versus|compared)/i.test(t)
  ) {
    warnings.push({
      code: 'expense_period_mix',
      severity: 'medium',
      message:
        'Expense comparison may mix quarterly and annual figures — period-tag each line before YoY or ratio claims.',
    })
  }

  if (
    /\b(?:OCF|operating\s+cash\s+flow|cash\s+from\s+operat)\b/i.test(t) &&
    /\b(?:unavailable|not\s+disclosed|not\s+available|company\s+did\s+not\s+disclose)\b/i.test(t) &&
    (/\b(?:cash\s+from\s+operat|operating\s+cash|OCF)\b/i.test(
      JSON.stringify(computed?.extracted ?? {})
    ) ||
      (computed?.warnings.some((w) => /OCF|cash flow/i.test(w)) ?? false))
  ) {
    warnings.push({
      code: 'ocf_false_unavailable',
      severity: 'high',
      message:
        'OCF labeled unavailable/not disclosed despite cash-flow evidence in computed extract — quote the disclosed figure or say parse gap.',
    })
  }

  return warnings
}

/** Flatten Analyst output object into scannable text. */
export function flattenAnalystOutputForScan(output: Record<string, unknown>): string {
  const parts: string[] = []
  const walk = (v: unknown, depth: number) => {
    if (depth > 6 || v == null) return
    if (typeof v === 'string') {
      parts.push(v)
      return
    }
    if (typeof v === 'number' || typeof v === 'boolean') {
      parts.push(String(v))
      return
    }
    if (Array.isArray(v)) {
      v.forEach((x) => walk(x, depth + 1))
      return
    }
    if (typeof v === 'object') {
      for (const val of Object.values(v as Record<string, unknown>)) walk(val, depth + 1)
    }
  }
  walk(output, 0)
  return parts.join('\n')
}
