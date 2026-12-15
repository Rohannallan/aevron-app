/**
 * Deterministic finance metric extraction + derived ratios.
 * Prevents LLM-invented incremental OpEx/revenue style errors and
 * period mismatches (quarterly PAT as trailing P/E, annual target ÷ quarter, etc.).
 */

export type MoneyPeriod = 'quarterly' | 'annual' | 'ttm' | 'forward' | 'unknown'

export type ExtractedFinanceFigures = {
  revenue?: number
  revenuePrior?: number
  operatingExpenses?: number
  operatingExpensesPrior?: number
  operatingIncome?: number
  operatingMarginPct?: number
  capex?: number
  freeCashFlow?: number
  trailingPe?: number
  forwardPe?: number
  marketCap?: number
  stockPrice?: number
  /** Normalized to crore (₹) when INR figures parsed; USD bn when $ billion parsed */
  moneyUnit?: 'crore' | 'usd_bn' | 'mixed'
  netProfit?: number
  netProfitPeriod?: MoneyPeriod
  ebitda?: number
  ebitdaPeriod?: MoneyPeriod
  enterpriseValue?: number
  ebitdaTargetAnnual?: number
  storeCount?: number
  capexPerStore?: number
  ebitdaSegment?: number
  /** Segment EBITDA for mature cash engine when disclosed (e.g. food delivery) */
  ebitdaMatureSegment?: number
  /** Inventory loss / shrinkage ₹ crore (or $) when disclosed */
  inventoryLoss?: number
  inventoryLossPctOfNov?: number
  /** True when text says losses already in COGS / gross profit / before EBITDA */
  inventoryLossAlreadyInEbitda?: boolean
}

export type ComputedFinanceMetrics = {
  extracted: ExtractedFinanceFigures
  derived: {
    revenueDelta?: number
    opexDelta?: number
    /** Incremental OpEx per $1 incremental revenue — only when both deltas exist and revenueDelta !== 0 */
    incrementalOpexPerRevenueDollar?: number
    revenueYoYGrowthPct?: number
    opexYoYGrowthPct?: number
    /** PAT × 4 when netProfitPeriod === quarterly */
    annualizedNetProfit?: number
    /** EBITDA × 4 when ebitdaPeriod === quarterly */
    annualizedEbitda?: number
    /** marketCap / annualizedNetProfit — only when period known */
    trailingPeFromAnnualizedPat?: number
    /** FORBIDDEN unlabeled form: marketCap / quarterly PAT */
    peIfQuarterlyMisusedAsTrailing?: number
    /** EV / annualized EBITDA when both known */
    evToAnnualizedEbitda?: number
    /** annual_target / annualized_current — never annual/quarter */
    growthMultipleToAnnualTarget?: number
    /** Forbidden form: annual_target / quarterly_ebitda */
    growthMultipleIfQuarterMisused?: number
    /** Portfolio average only — not incremental store economics */
    ebitdaPerStorePortfolioAverage?: number
    ebitdaPerStoreAnnualized?: number
    /** Forbidden drama ratio: inventoryLoss / segmentEBITDA when losses already in P&L */
    inventoryLossToEbitdaIfDoubleCounted?: number
  }
  warnings: string[]
  /** Inject as COMPUTED METRICS — model must not invent competing derived ratios */
  computedBlock: string
}

export type ComputeFinanceMetricsOptions = {
  /** Extra text (Tier-3 checklist / external refs) merged into extraction */
  supplementalContent?: string | null
}

function parseMoneyBillions(text: string, patterns: RegExp[]): number | undefined {
  for (const re of patterns) {
    const m = text.match(re)
    if (!m) continue
    const raw = m[1]?.replace(/,/g, '')
    if (!raw) continue
    const n = Number(raw)
    if (!Number.isFinite(n)) continue
    return n
  }
  return undefined
}

function parsePct(text: string, patterns: RegExp[]): number | undefined {
  for (const re of patterns) {
    const m = text.match(re)
    if (!m) continue
    const n = Number(m[1])
    if (Number.isFinite(n)) return n
  }
  return undefined
}

function parseMultiple(text: string, patterns: RegExp[]): number | undefined {
  for (const re of patterns) {
    const m = text.match(re)
    if (!m) continue
    const n = Number(m[1]?.replace(/,/g, ''))
    if (Number.isFinite(n)) return n
  }
  return undefined
}

function parseIntFigure(text: string, patterns: RegExp[]): number | undefined {
  for (const re of patterns) {
    const m = text.match(re)
    if (!m) continue
    const n = Number(String(m[1]).replace(/,/g, ''))
    if (Number.isFinite(n)) return n
  }
  return undefined
}

/** Infer prior level from current and YoY % growth when both present: prior = current / (1 + g/100) */
function priorFromYoY(current: number | undefined, yoyPct: number | undefined): number | undefined {
  if (current == null || yoyPct == null) return undefined
  const denom = 1 + yoyPct / 100
  if (denom === 0) return undefined
  return current / denom
}

function inferPeriodNear(text: string, index: number): MoneyPeriod {
  const window = text.slice(Math.max(0, index - 80), Math.min(text.length, index + 120))
  if (/\b(Q[1-4]|quarter(?:ly)?|Q1|Q2|Q3|Q4)\b/i.test(window)) return 'quarterly'
  if (/\b(TTM|trailing\s+twelve|last\s+twelve\s+months)\b/i.test(window)) return 'ttm'
  if (/\b(FY\d{2,4}|full[\s-]?year|annual(?:ised|ized)?|for\s+the\s+year)\b/i.test(window))
    return 'annual'
  if (/\b(forward|FY\d{2,4}E|guided|target)\b/i.test(window)) return 'forward'
  return 'unknown'
}

/** Parse ₹ / Rs amounts into crore. trillion → crore×1e5, crore as-is, lakh → /100 */
function parseInrCrore(text: string, patterns: RegExp[]): { value: number; index: number } | undefined {
  for (const re of patterns) {
    const m = text.match(re)
    if (!m || m.index == null) continue
    const raw = m[1]?.replace(/,/g, '')
    if (!raw) continue
    let n = Number(raw)
    if (!Number.isFinite(n)) continue
    const unit = (m[2] ?? m[3] ?? '').toLowerCase()
    if (unit.includes('trillion') || unit === 'tn' || unit === 't') n = n * 100000
    else if (unit.includes('lakh')) n = n / 100
    else if (unit.includes('billion') || unit === 'bn') n = n * 100 // approx ₹ bn → crore? skip if rare
    // crore / cr: keep
    return { value: n, index: m.index }
  }
  return undefined
}

function mergeText(capture: string, supplemental?: string | null): string {
  if (!supplemental?.trim()) return capture
  return `${capture}\n\n${supplemental}`
}

export function extractFinanceFigures(
  captureContent: string,
  options?: ComputeFinanceMetricsOptions
): ExtractedFinanceFigures {
  const t = mergeText(captureContent, options?.supplementalContent)

  const revenue = parseMoneyBillions(t, [
    /revenue\s+of\s+\$?\s*([\d.]+)\s*billion/i,
    /\$\s*([\d.]+)\s*billion[^\n.]{0,40}revenue/i,
    /revenue[^\n.]{0,40}\$\s*([\d.]+)\s*B\b/i,
  ])

  const revenueYoY = parsePct(t, [
    /revenue[\s\S]{0,80}?up\s+([\d.]+)\s*%/i,
    /([\d.]+)\s*%\s*year\s*over\s*year[\s\S]{0,40}revenue/i,
  ])

  const opexYoY = parsePct(t, [
    /operating\s+expenses?[\s\S]{0,40}(?:increased|up)\s+([\d.]+)\s*%/i,
    /operating\s+expenses?[\s\S]{0,40}\+\s*([\d.]+)\s*%/i,
  ])

  const operatingIncome = parseMoneyBillions(t, [
    /operating\s+income[^\n.]{0,40}\$\s*([\d.]+)\s*million/i,
  ])
  let opInc = operatingIncome
  if (opInc != null && /operating\s+income[^\n.]{0,40}million/i.test(t)) {
    opInc = opInc / 1000
  }
  const opIncBn = parseMoneyBillions(t, [
    /operating\s+income[^\n.]{0,40}\$\s*([\d.]+)\s*billion/i,
  ])

  const operatingMarginPct = parsePct(t, [
    /operating\s+margin[^\n.]{0,40}([\d.]+)\s*%/i,
  ])

  const capex = parseMoneyBillions(t, [
    /(?:capital\s+expenditure|capex)[^\n.]{0,40}\$\s*([\d.]+)\s*billion/i,
  ])

  const fcfMatch = t.match(
    /(?:free\s+cash\s+flow|FCF)[^\n.]{0,50}(-\s*)?\$\s*([\d.]+)\s*(billion|million)/i
  )
  let freeCashFlow: number | undefined
  if (fcfMatch) {
    const neg = Boolean(fcfMatch[1]) || /negative\s+free\s+cash\s+flow/i.test(t)
    let v = Number(fcfMatch[2])
    if (fcfMatch[3]?.toLowerCase() === 'million') v = v / 1000
    freeCashFlow = neg ? -v : v
    if (/negative\s+free\s+cash\s+flow\s+of\s+\$\s*([\d.]+)\s*billion/i.test(t)) {
      const m = t.match(/negative\s+free\s+cash\s+flow\s+of\s+\$\s*([\d.]+)\s*billion/i)
      if (m) freeCashFlow = -Number(m[1])
    }
  }

  const trailingPe = parseMultiple(t, [
    /([\d.]+)\s*times\s+trailing\s+earnings/i,
    /trailing\s+P\/E[^\n.]{0,20}([\d.]+)/i,
    /TTM\s+P\/E[^\n.]{0,20}([\d.]+)/i,
    /([\d.]+)\s*x\s+trailing/i,
  ])

  const forwardPe = parseMultiple(t, [
    /forward\s+P\/E[^\n.]{0,20}([\d.]+)/i,
    /([\d.]+)\s*x\s+forward/i,
  ])

  const marketCapUsdTn = parseMoneyBillions(t, [
    /valu(?:ing|es|ed)[^\n.]{0,40}\$\s*([\d.]+)\s*trillion/i,
    /market\s+cap(?:italization)?[^\n.]{0,40}\$\s*([\d.]+)\s*trillion/i,
  ])

  const mcapInr = parseInrCrore(t, [
    /(?:market\s+cap(?:italisation|italization)?|valu(?:ed|ing)|mcap)[^\n₹Rs]{0,40}(?:₹|Rs\.?)\s*([\d,.]+)\s*(trillion|crore|cr\.?|lakh)/i,
    /(?:₹|Rs\.?)\s*([\d,.]+)\s*(trillion|crore|cr\.?)[^\n.]{0,40}(?:market\s+cap|valuation)/i,
  ])

  const stockPrice = parseMultiple(t, [
    /trades?\s+at\s+\$\s*([\d.]+)/i,
    /stock[^\n.]{0,20}\$\s*([\d.]+)/i,
  ])

  const revenuePrior = priorFromYoY(revenue, revenueYoY)

  const opexAbsBn = (() => {
    const m = t.match(
      /operating\s+expenses?[^\n.]{0,40}\$\s*([\d.]+)\s*billion/i
    )
    if (!m || /income/i.test(m[0])) return undefined
    return Number(m[1])
  })()
  const opexAbsMn = (() => {
    const m = t.match(/operating\s+expenses?[^\n.]{0,40}\$\s*([\d,.]+)\s*million/i)
    if (!m || /income/i.test(m[0])) return undefined
    return Number(String(m[1]).replace(/,/g, '')) / 1000
  })()
  const opexAbsInr = (() => {
    for (const re of [
      /operating\s+expenses?[^\n₹Rs]{0,40}(?:₹|Rs\.?|INR)\s*([\d,.]+)\s*(crore|cr\.?)/i,
      /(?:₹|Rs\.?)\s*([\d,.]+)\s*(crore|cr\.?)[^\n.]{0,40}operating\s+expenses?/i,
    ]) {
      const m = t.match(re)
      if (!m || /income/i.test(m[0])) continue
      return parseInrCrore(m[0], [re])
    }
    return undefined
  })()
  const opexAbs = opexAbsBn ?? opexAbsMn ?? opexAbsInr?.value

  // INR PAT / net profit
  const patInr = parseInrCrore(t, [
    /(?:net\s+profit|PAT|profit\s+after\s+tax)[^\n₹Rs]{0,40}(?:₹|Rs\.?)\s*([\d,.]+)\s*(crore|cr\.?)/i,
    /(?:₹|Rs\.?)\s*([\d,.]+)\s*(crore|cr\.?)[^\n.]{0,30}(?:net\s+profit|PAT)/i,
  ])

  const ebitdaInr = parseInrCrore(t, [
    /(?:adjusted\s+)?EBITDA[^\n₹Rs]{0,40}(?:₹|Rs\.?)\s*([\d,.]+)\s*(crore|cr\.?)/i,
    /(?:₹|Rs\.?)\s*([\d,.]+)\s*(crore|cr\.?)[^\n.]{0,30}(?:adjusted\s+)?EBITDA/i,
  ])

  const evInr = parseInrCrore(t, [
    /(?:enterprise\s+value|EV)[^\n₹Rs]{0,40}(?:₹|Rs\.?)\s*([\d,.]+)\s*(lakh\s+crore|trillion|crore|cr\.?)/i,
  ])

  // $1 billion target → treat as ~8300 crore rough only for multiple math when INR context
  const ebitdaTargetUsdBn = parseMoneyBillions(t, [
    /\$\s*([\d.]+)\s*billion[^\n.]{0,40}(?:adjusted\s+)?EBITDA/i,
    /(?:adjusted\s+)?EBITDA[^\n.]{0,40}\$\s*([\d.]+)\s*billion/i,
    /\$\s*([\d.]+)\s*billion\s+consolidated\s+adjusted\s+EBITDA/i,
  ])

  const storeCount = parseIntFigure(t, [
    /([\d,]+)\s*stores?\b/i,
    /store\s+count[^\n.]{0,20}([\d,]+)/i,
  ])

  const capexPerStore = parseInrCrore(t, [
    /(?:capex|capital)[^\n.]{0,40}(?:₹|Rs\.?)\s*([\d,.]+)\s*(crore|cr\.?)[^\n.]{0,20}per\s+store/i,
    /(?:₹|Rs\.?)\s*([\d,.]+)\s*(crore|cr\.?)[^\n.]{0,15}per\s+store/i,
    /per[\s-]?store\s+capex[^\n₹]{0,20}(?:₹|Rs\.?)\s*([\d,.]+)\s*(crore|cr\.?)/i,
  ])

  const segmentEbitda = parseInrCrore(t, [
    /Blinkit[^\n.]{0,60}(?:adjusted\s+)?EBITDA[^\n₹Rs]{0,40}(?:₹|Rs\.?)\s*([\d,.]+)\s*(crore|cr\.?)/i,
    /(?:adjusted\s+)?EBITDA\s+of\s+(?:₹|Rs\.?)\s*([\d,.]+)\s*(crore|cr\.?)[^\n.]{0,40}Blinkit/i,
    /Blinkit[^\n₹Rs]{0,40}(?:₹|Rs\.?)\s*([\d,.]+)\s*(crore|cr\.?)/i,
    /(?:₹|Rs\.?)\s*([\d,.]+)\s*(crore|cr\.?)[^\n.]{0,30}Blinkit/i,
  ])

  const matureEbitda = parseInrCrore(t, [
    /food\s+delivery[^\n.]{0,80}(?:adjusted\s+)?EBITDA[^\n₹Rs]{0,40}(?:₹|Rs\.?)\s*([\d,.]+)\s*(crore|cr\.?)/i,
    /(?:adjusted\s+)?EBITDA\s+of\s+(?:₹|Rs\.?)\s*([\d,.]+)\s*(crore|cr\.?)[^\n.]{0,50}food\s+delivery/i,
    /(?:₹|Rs\.?)\s*([\d,.]+)\s*(crore|cr\.?)[^\n.]{0,40}food\s+delivery[^\n.]{0,40}(?:adjusted\s+)?EBITDA/i,
    /food\s+delivery[^\n₹Rs]{0,40}(?:₹|Rs\.?)\s*([\d,.]+)\s*(crore|cr\.?)/i,
  ])

  const inventoryLoss = parseInrCrore(t, [
    /inventory\s+(?:loss(?:es)?|shrinkage|wastage)[^\n₹Rs]{0,40}(?:₹|Rs\.?)\s*([\d,.]+)\s*(crore|cr\.?)/i,
    /(?:₹|Rs\.?)\s*([\d,.]+)\s*(crore|cr\.?)[^\n.]{0,40}inventory\s+(?:loss(?:es)?|shrinkage)/i,
  ])

  const inventoryLossPct = parsePct(t, [
    /inventory\s+(?:loss(?:es)?|shrinkage)[^\n.]{0,40}([\d.]+)\s*%\s*(?:of\s+)?NOV/i,
    /([\d.]+)\s*%\s*(?:of\s+)?NOV[^\n.]{0,40}inventory\s+(?:loss|shrinkage)/i,
  ])

  const inventoryLossAlreadyInEbitda =
    /inventory\s+(?:loss(?:es)?|shrinkage)[\s\S]{0,160}(?:already\s+)?(?:included|reflected|embedded)\s+(?:in|within)\s+(?:COGS|cost\s+of\s+goods|gross\s+profit|EBITDA|adjusted\s+EBITDA)/i.test(
      t
    ) ||
    /(?:gross\s+profit|COGS|cost\s+of\s+goods)[\s\S]{0,120}(?:after|including)\s+inventory\s+(?:loss|shrinkage)/i.test(
      t
    ) ||
    // Default retail/quick-commerce: inventory shrinkage is normally a COGS item unless text says otherwise
    Boolean(inventoryLoss) &&
      !/inventory\s+(?:loss(?:es)?|shrinkage)[\s\S]{0,100}(?:below|after|outside|in\s+addition\s+to)\s+(?:adjusted\s+)?EBITDA/i.test(
        t
      )

  let moneyUnit: ExtractedFinanceFigures['moneyUnit'] = undefined
  if (mcapInr || patInr || ebitdaInr) moneyUnit = 'crore'
  if (marketCapUsdTn != null || revenue != null) {
    moneyUnit = moneyUnit === 'crore' ? 'mixed' : 'usd_bn'
  }

  return {
    revenue,
    revenuePrior,
    operatingExpenses: opexAbs,
    operatingExpensesPrior: priorFromYoY(opexAbs, opexYoY),
    operatingIncome: opIncBn ?? opInc,
    operatingMarginPct,
    capex,
    freeCashFlow,
    trailingPe,
    forwardPe,
    marketCap: mcapInr?.value ?? marketCapUsdTn,
    stockPrice,
    moneyUnit,
    netProfit: patInr?.value,
    netProfitPeriod: patInr ? inferPeriodNear(t, patInr.index) : undefined,
    ebitda: ebitdaInr?.value,
    ebitdaPeriod: ebitdaInr ? inferPeriodNear(t, ebitdaInr.index) : undefined,
    enterpriseValue: evInr?.value,
    ebitdaTargetAnnual:
      ebitdaTargetUsdBn != null && moneyUnit === 'crore'
        ? ebitdaTargetUsdBn * 8300 // rough USD bn → ₹ crore for order-of-magnitude only
        : ebitdaTargetUsdBn != null
          ? ebitdaTargetUsdBn
          : undefined,
    storeCount,
    capexPerStore: capexPerStore?.value,
    ebitdaSegment: segmentEbitda?.value,
    ebitdaMatureSegment: matureEbitda?.value,
    inventoryLoss: inventoryLoss?.value,
    inventoryLossPctOfNov: inventoryLossPct,
    inventoryLossAlreadyInEbitda: inventoryLoss ? inventoryLossAlreadyInEbitda : undefined,
  }
}

export function computeFinanceMetrics(
  captureContent: string,
  options?: ComputeFinanceMetricsOptions
): ComputedFinanceMetrics {
  const extracted = extractFinanceFigures(captureContent, options)
  const warnings: string[] = []
  const derived: ComputedFinanceMetrics['derived'] = {}
  const t = mergeText(captureContent, options?.supplementalContent)

  const revenueYoY = parsePct(t, [
    /revenue[\s\S]{0,80}?up\s+([\d.]+)\s*%/i,
    /([\d.]+)\s*%\s*(?:year\s*over\s*year|YoY)[\s\S]{0,40}revenue/i,
    /revenue[\s\S]{0,80}?(?:up|increased)\s+([\d.]+)\s*%/i,
  ])
  const opexYoY = parsePct(t, [
    /operating\s+expenses?[\s\S]{0,40}(?:increased|up)\s+([\d.]+)\s*%/i,
  ])

  if (revenueYoY != null) derived.revenueYoYGrowthPct = revenueYoY
  if (opexYoY != null) derived.opexYoYGrowthPct = opexYoY

  if (
    /operating\s+expenses?/i.test(t) &&
    /\bQ[1-4]\b/i.test(t) &&
    /\bFY\s*\d{2,4}\b/i.test(t)
  ) {
    warnings.push(
      'EXPENSE PERIOD GATE: OpEx appears near both quarterly and FY tags — period-tag each expense line; do not mix Q vs FY in one ratio.'
    )
  }

  if (extracted.revenue != null && extracted.revenuePrior != null) {
    derived.revenueDelta = extracted.revenue - extracted.revenuePrior
  }

  if (extracted.operatingExpenses != null && extracted.operatingExpensesPrior != null) {
    derived.opexDelta = extracted.operatingExpenses - extracted.operatingExpensesPrior
  }

  if (
    derived.revenueDelta != null &&
    derived.opexDelta != null &&
    derived.revenueDelta !== 0
  ) {
    derived.incrementalOpexPerRevenueDollar = derived.opexDelta / derived.revenueDelta
  } else if (opexYoY != null && revenueYoY != null && extracted.operatingExpenses == null) {
    warnings.push(
      'OpEx YoY % is stated but absolute OpEx levels are missing — do NOT invent "$X OpEx per $1 revenue". You may only say expenses grew faster than revenue in percentage terms.'
    )
  }

  if (opexYoY != null && revenueYoY != null && opexYoY > revenueYoY) {
    warnings.push(
      `OpEx YoY (${opexYoY}%) exceeds revenue YoY (${revenueYoY}%) — valid percentage observation; dollar incremental ratio only if absolute levels are known.`
    )
  }

  // --- Period-aware multiples ---
  if (extracted.netProfit != null && extracted.marketCap != null) {
    const period = extracted.netProfitPeriod ?? 'unknown'
    if (period === 'quarterly') {
      derived.annualizedNetProfit = extracted.netProfit * 4
      derived.trailingPeFromAnnualizedPat =
        derived.annualizedNetProfit !== 0
          ? extracted.marketCap / derived.annualizedNetProfit
          : undefined
      derived.peIfQuarterlyMisusedAsTrailing =
        extracted.netProfit !== 0 ? extracted.marketCap / extracted.netProfit : undefined
      warnings.push(
        'PERIOD GATE: Net profit appears quarterly. Trailing P/E = marketCap ÷ (quarterly PAT × 4). NEVER report marketCap ÷ one quarter as trailing P/E.'
      )
      if (derived.peIfQuarterlyMisusedAsTrailing != null) {
        warnings.push(
          `Forbidden unlabeled multiple if used as trailing P/E: ~${derived.peIfQuarterlyMisusedAsTrailing.toFixed(0)}× (marketCap/quarterly PAT). Correct annualized trailing ~${derived.trailingPeFromAnnualizedPat?.toFixed(0) ?? '?'}×.`
        )
      }
    } else if (period === 'annual' || period === 'ttm') {
      derived.annualizedNetProfit = extracted.netProfit
      derived.trailingPeFromAnnualizedPat =
        extracted.netProfit !== 0 ? extracted.marketCap / extracted.netProfit : undefined
    } else {
      warnings.push(
        'PERIOD GATE: Net profit period unclear (quarterly vs annual). Do not state trailing P/E without labeling the earnings period.'
      )
    }
  }

  if (extracted.ebitda != null) {
    const period = extracted.ebitdaPeriod ?? 'unknown'
    if (period === 'quarterly') {
      derived.annualizedEbitda = extracted.ebitda * 4
      warnings.push(
        'PERIOD GATE: EBITDA appears quarterly. Annualise (×4) before EV/EBITDA or growth-to-annual-target multiples. Never divide an annual target by one quarter and call it "Nx current run-rate".'
      )
    } else if (period === 'annual' || period === 'ttm') {
      derived.annualizedEbitda = extracted.ebitda
    }
  }

  if (
    extracted.enterpriseValue != null &&
    derived.annualizedEbitda != null &&
    derived.annualizedEbitda !== 0
  ) {
    derived.evToAnnualizedEbitda = extracted.enterpriseValue / derived.annualizedEbitda
  }

  if (extracted.ebitdaTargetAnnual != null && extracted.ebitda != null) {
    const annualized = derived.annualizedEbitda ?? extracted.ebitda
    if (extracted.ebitdaPeriod === 'quarterly') {
      derived.growthMultipleIfQuarterMisused =
        extracted.ebitda !== 0 ? extracted.ebitdaTargetAnnual / extracted.ebitda : undefined
      derived.growthMultipleToAnnualTarget =
        annualized !== 0 ? extracted.ebitdaTargetAnnual / annualized : undefined
      warnings.push(
        `RUN-RATE GATE: Annual EBITDA target ÷ quarterly EBITDA ≈ ${derived.growthMultipleIfQuarterMisused?.toFixed(1) ?? '?'}× is FORBIDDEN as "Nx current run-rate". Use annual target ÷ annualised current ≈ ${derived.growthMultipleToAnnualTarget?.toFixed(1) ?? '?'}×.`
      )
    } else if (derived.annualizedEbitda) {
      derived.growthMultipleToAnnualTarget =
        derived.annualizedEbitda !== 0
          ? extracted.ebitdaTargetAnnual / derived.annualizedEbitda
          : undefined
    }
  }

  const ebitdaForStores = extracted.ebitdaSegment ?? extracted.ebitda
  if (ebitdaForStores != null && extracted.storeCount != null && extracted.storeCount > 0) {
    derived.ebitdaPerStorePortfolioAverage = ebitdaForStores / extracted.storeCount
    if ((extracted.ebitdaPeriod ?? 'unknown') === 'quarterly' || extracted.ebitdaSegment != null) {
      derived.ebitdaPerStoreAnnualized = derived.ebitdaPerStorePortfolioAverage * 4
    }
    warnings.push(
      'UNIT ECON GATE: EBITDA ÷ ending store count is a PORTFOLIO AVERAGE only — not incremental economics of a new store at guided capex/store. Label it as such. Do not apply guided per-store capex to all historical stores unless disclosed.'
    )
  }

  if (extracted.capexPerStore != null && extracted.storeCount != null) {
    warnings.push(
      'CAPEX COHORT GATE: Guided/steady-state capex per store applies to new (or disclosed) cohort — not automatically to all existing stores.'
    )
  }

  warnings.push(
    'FUNDING GATE: PAT/net profit ≠ cash available to fund growth. Prefer OCF, FCF, segment EBITDA, and cash+investments (reconcile definitions before burn narratives).'
  )

  // --- P&L layering: inventory loss already inside EBITDA ---
  const segmentEbitdaForLoss = extracted.ebitdaSegment ?? extracted.ebitda
  if (extracted.inventoryLoss != null && segmentEbitdaForLoss != null && segmentEbitdaForLoss !== 0) {
    derived.inventoryLossToEbitdaIfDoubleCounted =
      extracted.inventoryLoss / segmentEbitdaForLoss
  }

  if (extracted.inventoryLoss != null) {
    const already = extracted.inventoryLossAlreadyInEbitda !== false
    if (already) {
      warnings.push(
        'P&L LAYERING GATE (HARD): Inventory loss / shrinkage is treated as already inside COGS → gross profit → EBITDA unless the filing explicitly places it below/outside EBITDA. FORBIDDEN: EBITDA − inventory loss, "cash drag from shrinkage" as an additive hit outside EBITDA, "3× EBITDA subsidy", or comparing inventory loss to PAT as if it were an extra P&L line. ALLOWED: "EBITDA of X despite inventory loss of Y% of NOV" — a margin/expansion constraint, not a hidden loss.'
      )
      if (derived.inventoryLossToEbitdaIfDoubleCounted != null) {
        warnings.push(
          `FORBIDDEN drama ratio if used as additive: inventory loss ÷ segment EBITDA ≈ ${derived.inventoryLossToEbitdaIfDoubleCounted.toFixed(1)}× — do NOT treat as extra cash drain; losses are already absorbed in the reported EBITDA.`
        )
      }
    } else {
      warnings.push(
        'SHRINKAGE GATE: Text suggests inventory loss may sit outside EBITDA — verify placement before any double-count narrative; still need peer/trend for abnormality claims.'
      )
    }
  } else {
    warnings.push(
      'SHRINKAGE GATE: Inventory loss / shrinkage needs source category + peer/trend — do not treat "× EBITDA" as proof of abnormality alone. Never subtract inventory loss from EBITDA when losses are in COGS.'
    )
  }

  if (extracted.ebitdaMatureSegment != null && extracted.ebitdaSegment != null) {
    warnings.push(
      'MIX ≠ SUBSIDY GATE: Larger mature-segment EBITDA vs growth-segment EBITDA shows contribution mix, not proven internal funding. Cross-subsidy requires segment OCF, capex, WC, openings, and cash movement — else label as hypothesis / aevron_inference.'
    )
  }

  const lines: string[] = [
    'CAPABILITY MODULE — finance / COMPUTED METRICS (deterministic — do not invent competing derived ratios)',
    'Extracted / derived from capture + Tier-3 supplemental text:',
  ]

  const e = extracted
  if (e.moneyUnit) lines.push(`- money unit (parsed): ${e.moneyUnit}`)
  if (e.revenue != null) lines.push(`- revenue (bn units as parsed): ${e.revenue}`)
  if (e.revenuePrior != null) lines.push(`- revenue prior (implied from YoY): ${e.revenuePrior.toFixed(3)}`)
  if (derived.revenueDelta != null) lines.push(`- revenue delta: ${derived.revenueDelta.toFixed(3)}`)
  if (derived.revenueYoYGrowthPct != null)
    lines.push(`- revenue YoY %: ${derived.revenueYoYGrowthPct}`)
  if (e.operatingExpenses != null) lines.push(`- operating expenses: ${e.operatingExpenses}`)
  if (derived.opexDelta != null) lines.push(`- OpEx delta: ${derived.opexDelta.toFixed(3)}`)
  if (derived.opexYoYGrowthPct != null) lines.push(`- OpEx YoY %: ${derived.opexYoYGrowthPct}`)
  if (derived.incrementalOpexPerRevenueDollar != null) {
    lines.push(
      `- incremental OpEx per $1 incremental revenue: ${derived.incrementalOpexPerRevenueDollar.toFixed(3)}`
    )
  }
  if (e.operatingIncome != null) lines.push(`- operating income (bn): ${e.operatingIncome}`)
  if (e.operatingMarginPct != null) lines.push(`- operating margin %: ${e.operatingMarginPct}`)
  if (e.capex != null) lines.push(`- capex (bn): ${e.capex}`)
  if (e.freeCashFlow != null) lines.push(`- FCF (bn): ${e.freeCashFlow}`)
  if (e.netProfit != null)
    lines.push(`- net profit / PAT: ${e.netProfit} (period=${e.netProfitPeriod ?? 'unknown'})`)
  if (derived.annualizedNetProfit != null)
    lines.push(`- annualised PAT (if quarterly×4): ${derived.annualizedNetProfit.toFixed(1)}`)
  if (derived.trailingPeFromAnnualizedPat != null)
    lines.push(
      `- trailing P/E from annualised PAT (USE THIS, not quarterly): ${derived.trailingPeFromAnnualizedPat.toFixed(1)}×`
    )
  if (derived.peIfQuarterlyMisusedAsTrailing != null)
    lines.push(
      `- FORBIDDEN as trailing P/E (mcap/quarterly PAT): ${derived.peIfQuarterlyMisusedAsTrailing.toFixed(0)}×`
    )
  if (e.ebitda != null)
    lines.push(`- EBITDA: ${e.ebitda} (period=${e.ebitdaPeriod ?? 'unknown'})`)
  if (derived.annualizedEbitda != null)
    lines.push(`- annualised EBITDA: ${derived.annualizedEbitda.toFixed(1)}`)
  if (derived.evToAnnualizedEbitda != null)
    lines.push(`- EV / annualised EBITDA: ${derived.evToAnnualizedEbitda.toFixed(1)}×`)
  if (derived.growthMultipleToAnnualTarget != null)
    lines.push(
      `- growth multiple to annual EBITDA target (annual÷annualised): ${derived.growthMultipleToAnnualTarget.toFixed(1)}×`
    )
  if (derived.growthMultipleIfQuarterMisused != null)
    lines.push(
      `- FORBIDDEN run-rate multiple (annual target÷quarter): ${derived.growthMultipleIfQuarterMisused.toFixed(1)}×`
    )
  if (e.storeCount != null) lines.push(`- store count (ending): ${e.storeCount}`)
  if (e.capexPerStore != null) lines.push(`- capex per store (guided/disclosed): ${e.capexPerStore}`)
  if (e.ebitdaMatureSegment != null)
    lines.push(`- mature-segment EBITDA (e.g. food delivery): ${e.ebitdaMatureSegment}`)
  if (e.ebitdaSegment != null) lines.push(`- growth-segment EBITDA (e.g. Blinkit): ${e.ebitdaSegment}`)
  if (e.inventoryLoss != null)
    lines.push(
      `- inventory loss / shrinkage: ${e.inventoryLoss}${e.inventoryLossPctOfNov != null ? ` (~${e.inventoryLossPctOfNov}% NOV)` : ''} (already_in_ebitda=${e.inventoryLossAlreadyInEbitda !== false})`
    )
  if (derived.inventoryLossToEbitdaIfDoubleCounted != null)
    lines.push(
      `- FORBIDDEN additive ratio (loss÷EBITDA if double-counted): ${derived.inventoryLossToEbitdaIfDoubleCounted.toFixed(1)}×`
    )
  if (derived.ebitdaPerStorePortfolioAverage != null)
    lines.push(
      `- EBITDA per store PORTFOLIO AVERAGE (not incremental): ${derived.ebitdaPerStorePortfolioAverage.toFixed(4)}`
    )
  if (e.trailingPe != null) lines.push(`- trailing P/E (stated in text): ${e.trailingPe}`)
  if (e.forwardPe != null) lines.push(`- forward P/E: ${e.forwardPe}`)
  if (e.stockPrice != null) lines.push(`- stock price: ${e.stockPrice}`)
  if (e.marketCap != null) lines.push(`- market cap figure (as parsed): ${e.marketCap}`)
  if (e.enterpriseValue != null) lines.push(`- enterprise value (as parsed): ${e.enterpriseValue}`)

  if (lines.length === 2) {
    lines.push('- (no structured finance figures extracted — do not invent precise derived ratios)')
  }

  lines.push('WARNINGS:')
  if (warnings.length === 0) lines.push('- none')
  else warnings.forEach((w) => lines.push(`- ${w}`))

  lines.push(
    'GATES: Separate P&L bridge from cash-flow bridge. Capex ≠ direct cause of operating-margin decline. Forbidden without valuation framework + assumptions: "impossible", "arithmetically impossible", "cannot justify". Allowed: "current run-rate does not support price under conventional peer multiples; residual depends on future earnings / new businesses". Label every multiple with period base (quarterly / annualised / TTM / forward).'
  )

  return {
    extracted,
    derived,
    warnings,
    computedBlock: lines.join('\n'),
  }
}
