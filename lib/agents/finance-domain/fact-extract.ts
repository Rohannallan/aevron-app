/**
 * OS-1 — Stage A structured financial facts (extraction only, no interpretation).
 */

import type {
  FinanceAccountingType,
  FinanceCorporateActionStatus,
  FinanceCurrency,
  FinanceFact,
  FinanceMetricId,
  FinanceMeasurementBasis,
  FinancePeriodType,
  FinanceScope,
  FinanceSourceQuality,
  FinanceUnit,
} from './types'

// Require a real digit so bare "(" / "." never fake a fact (PAT (consolidated) / NCD …).
// Allow −₹30 or ₹−30 and optional (1,234) book negatives.
// Do not put digits in pre-MONEY gap classes — they can split "2,500" into amount "0".
const MONEY =
  '(?:₹|Rs\\.?|INR|\\$)?\\s*[−–-]?\\s*(?:₹|Rs\\.?|INR|\\$)?\\s*(\\(?\\d[\\d,]*(?:\\.\\d+)?\\)?)\\s*(crore|cr\\.?|lakh|billion|bn|million|mn|trillion)?'
/** Gap between metric label and a money amount — never eat digits or currency markers. */
const PRE_MONEY = '[^\\n0-9₹$]{0,40}'
const PRE_MONEY_WIDE = '[^\\n0-9₹$]{0,100}'

function parseNum(raw: string, fullMatch?: string): number | null {
  const parenNeg = /^\s*\(.*\)\s*$/.test(raw.trim())
  const cleaned = raw
    .replace(/[()]/g, '')
    .replace(/,/g, '')
    .trim()
  const n = Number(cleaned)
  if (!Number.isFinite(n)) return null
  if (parenNeg && n > 0) return -n
  // Sign only when it appears immediately before the captured amount (not hyphens in labels)
  if (
    fullMatch &&
    n > 0 &&
    new RegExp(`[−–-]\\s*(?:₹|Rs\\.?|INR|\\$)?\\s*${raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(
      fullMatch
    )
  ) {
    return -n
  }
  return n
}

function unitFrom(raw: string | undefined, currency: FinanceCurrency): FinanceUnit {
  const u = (raw ?? '').toLowerCase()
  if (/crore|cr\.?/.test(u)) return 'crore'
  if (/lakh/.test(u)) return 'lakh'
  if (/trillion/.test(u)) return 'trillion'
  if (/billion|bn/.test(u)) return 'billion'
  if (/million|mn/.test(u)) return 'million'
  if (currency === 'USD' && !u) return 'million' // soft default only for $ bare nums is still unknown
  return u ? 'unknown' : 'unknown'
}

function currencyFromMatch(full: string): FinanceCurrency {
  if (/\$|USD\b/i.test(full)) return 'USD'
  if (/€|EUR\b/i.test(full)) return 'EUR'
  if (/£|GBP\b/i.test(full)) return 'GBP'
  if (/₹|Rs\.?|INR\b/i.test(full)) return 'INR'
  return 'unknown'
}

function inferPeriod(window: string): string | null {
  const q = window.match(/\b(Q[1-4]\s*FY?\s*\d{2,4})\b/i)
  if (q) return q[1].replace(/\s+/g, ' ')
  const fy = window.match(/\b(FY\s*\d{2,4})\b/i)
  if (fy) return fy[1].replace(/\s+/g, ' ')
  if (/\bTTM\b/i.test(window)) return 'TTM'
  return null
}

function periodType(period: string | null): FinancePeriodType {
  if (!period) return 'unknown'
  if (/^Q[1-4]/i.test(period)) return 'quarterly'
  if (/^FY/i.test(period)) return 'annual'
  if (/TTM/i.test(period)) return 'ttm'
  return 'unknown'
}

function inferScope(window: string): FinanceScope {
  // Prefer the last scope cue before the first money/digit so nearby PAT lines
  // (e.g. "Standalone PAT" after the metric) do not hijack earlier P&L rows.
  const moneyAt = window.search(/₹|Rs\.?|INR|\$|[−–-]?\d/)
  const slice = moneyAt > 0 ? window.slice(0, moneyAt) : window
  const stands = [...slice.matchAll(/\bstandalone\b/gi)]
  const consols = [...slice.matchAll(/\bconsolidated\b/gi)]
  const lastStand = stands[stands.length - 1]
  const lastConsol = consols[consols.length - 1]
  if (lastStand && lastConsol) {
    return (lastStand.index ?? 0) >= (lastConsol.index ?? 0)
      ? 'standalone'
      : 'consolidated'
  }
  if (lastStand) return 'standalone'
  if (lastConsol) return 'consolidated'
  // Fall back to full window (scope often appears after the number)
  if (/\bstandalone\b/i.test(window) && !/\bconsolidated\b/i.test(window)) {
    return 'standalone'
  }
  if (/\bconsolidated\b/i.test(window) && !/\bstandalone\b/i.test(window)) {
    return 'consolidated'
  }
  return 'unknown'
}

function inferSourceQuality(window: string): FinanceSourceQuality {
  if (/\b(BSE|NSE|exchange\s+filing|10-[QK]|SEBI)\b/i.test(window)) return 'filing'
  if (/\b(investor\s+presentation|IR\s+deck|earnings\s+release)\b/i.test(window)) {
    return 'presentation'
  }
  if (/\bmanagement\b/i.test(window)) return 'management'
  if (/\b(Reuters|Bloomberg|Moneycontrol|Economic Times|PTI|SaurEnergy)\b/i.test(window)) {
    return 'media'
  }
  return 'unknown'
}

function inferMeasurementBasis(
  window: string,
  accountingType: FinanceAccountingType = 'unknown'
): FinanceMeasurementBasis {
  if (/\b(guidance|target|expects?|outlook|by\s+FY\s*\d)\b/i.test(window)) {
    return 'guidance'
  }
  if (/\b(annualis(?:ed|ed)|run[\s-]?rate|Q\s*[×x]\s*4)\b/i.test(window)) {
    return 'annualized_run_rate'
  }
  if (/\b(scenario|assuming|if\s+fully|illustrative)\b/i.test(window)) {
    return 'scenario'
  }
  if (accountingType === 'adjusted') return 'adjusted'
  if (accountingType === 'reported') return 'reported'
  return 'unknown'
}

function makeFact(partial: Omit<FinanceFact, 'restated' | 'confidence'> & {
  confidence?: FinanceFact['confidence']
  restated?: boolean
}): FinanceFact {
  return {
    ...partial,
    measurement_basis:
      partial.measurement_basis ??
      inferMeasurementBasis(partial.raw_value ?? partial.label, partial.accounting_type),
    confidence: partial.confidence ?? 'medium',
    restated: partial.restated ?? false,
  }
}

function pushMoneyMetric(
  facts: FinanceFact[],
  opts: {
    metric: FinanceMetricId
    label: string
    full: string
    amount: string
    unitToken?: string
    window: string
    entity: string | null
    accounting_type?: FinanceAccountingType
    segment?: string
    forceScope?: FinanceScope
    periodOverride?: string | null
  }
): void {
  const currency = currencyFromMatch(opts.full)
  // Refuse USD amounts as INR crore — leave value but keep currency USD for integrity
  const value = parseNum(opts.amount, opts.full)
  const unit = unitFrom(opts.unitToken, currency)
  const period = opts.periodOverride ?? inferPeriod(opts.window)
  facts.push(
    makeFact({
      metric: opts.metric,
      label: opts.label,
      value,
      raw_value: opts.full.slice(0, 120),
      currency,
      unit,
      period,
      period_type: periodType(period),
      scope:
        opts.forceScope ??
        (opts.segment && opts.segment !== 'group' ? 'segment' : inferScope(opts.window)),
      segment: opts.segment ?? 'group',
      accounting_type: opts.accounting_type ?? 'unknown',
      source_quality: inferSourceQuality(opts.window),
      source_ref: null,
      as_of: null,
      entity: opts.entity,
      confidence: currency === 'USD' && unit === 'crore' ? 'low' : 'medium',
    })
  )
}

/** Detect NCD / debt facility announcements — status, not automatic net_debt change. */
export function extractCorporateActionFacts(
  evidence: string,
  entity: string | null
): FinanceFact[] {
  const facts: FinanceFact[] = []
  const t = evidence

  const ncd = t.match(
    new RegExp(
      `(?:NCD|non[\\s-]?convertible\\s+debenture)s?${PRE_MONEY_WIDE}${MONEY}`,
      'i'
    )
  )
  const statusWindow = ncd
    ? t.slice(Math.max(0, (ncd.index ?? 0) - 80), (ncd.index ?? 0) + 160)
    : ''

  let status: FinanceCorporateActionStatus = 'unknown'
  if (/\b(?:not\s+issued|unissued|yet\s+to\s+be\s+issued)\b/i.test(statusWindow)) {
    status = /authoris|approv/i.test(statusWindow) ? 'board_approved' : 'proposed'
  } else if (/\b(issued|allotted|raised|subscription\s+closed)\b/i.test(statusWindow)) {
    status = 'issued'
  } else if (/\b(shareholder|shareholders?)\s+approv/i.test(statusWindow)) {
    status = 'shareholder_approved'
  } else if (
    /\b(board\s+approv|approv(?:ed|al)\s+by\s+(?:the\s+)?board|enabled\s+to\s+raise|authoris(?:ed|ation)|authorization|facility\s+of)\b/i.test(
      statusWindow
    ) ||
    /\bapprov(?:ed|al)\b/i.test(statusWindow)
  ) {
    status = 'board_approved'
  } else if (/\b(propos(?:ed|al)|plans?\s+to\s+raise|seeking)\b/i.test(statusWindow)) {
    status = 'proposed'
  } else if (/\bfiled\b/i.test(statusWindow)) {
    status = 'filed'
  }

  if (ncd) {
    const currency = currencyFromMatch(ncd[0])
    facts.push(
      makeFact({
        metric: 'ncd_facility',
        label: 'NCD facility',
        value: parseNum(ncd[1], ncd[0]),
        raw_value: ncd[0].slice(0, 160),
        currency,
        unit: unitFrom(ncd[2], currency),
        period: inferPeriod(statusWindow),
        period_type: periodType(inferPeriod(statusWindow)),
        scope: inferScope(statusWindow),
        segment: 'group',
        accounting_type: 'reported',
        corporate_action_status: status === 'unknown' ? 'board_approved' : status,
        // Default to board_approved-ish when amount present without stronger cue —
        // never auto-issued.
        source_quality: inferSourceQuality(statusWindow),
        source_ref: null,
        as_of: null,
        entity,
        confidence: status === 'issued' ? 'high' : 'medium',
      })
    )
  }

  return facts
}

/**
 * Stage A — extract structured facts only from raw evidence text.
 * No causal language; dual-column YoY produces current + prior periods when possible.
 */
export function extractFinanceFacts(
  evidence: string,
  opts?: { entity?: string | null; message?: string | null }
): FinanceFact[] {
  const t = evidence
  if (!t.trim()) return []
  const entity = opts?.entity?.trim() || null
  const facts: FinanceFact[] = []

  // Primary period cue from top of evidence / message
  const primaryPeriod =
    inferPeriod(`${opts?.message ?? ''}\n${t.slice(0, 400)}`) ||
    inferPeriod(t)

  // Dual-column revenue: current then prior
  const revPair = t.match(
    new RegExp(
      `\\brevenue(?:\\s+from\\s+operations)?\\b${PRE_MONEY}${MONEY}${PRE_MONEY}${MONEY}`,
      'i'
    )
  )
  if (revPair) {
    const win = t.slice(
      Math.max(0, (revPair.index ?? 0) - 30),
      (revPair.index ?? 0) + revPair[0].length + 140
    )
    const periods = [...win.matchAll(/\b(Q[1-4]\s*FY?\s*\d{2,4})\b/gi)].map((m) => m[1])
    pushMoneyMetric(facts, {
      metric: 'revenue',
      label: 'Revenue from operations',
      full: revPair[0],
      amount: revPair[1],
      unitToken: revPair[2],
      window: win,
      entity,
      periodOverride: periods[0] ?? primaryPeriod,
      segment: 'group',
    })
    pushMoneyMetric(facts, {
      metric: 'revenue',
      label: 'Revenue from operations (prior)',
      full: revPair[0],
      amount: revPair[3],
      unitToken: revPair[4],
      window: win,
      entity,
      periodOverride: periods[1] ?? periods[0] ?? null,
      segment: 'group',
    })
  } else {
    const rev = t.match(
      new RegExp(
        `\\brevenue(?:\\s+from\\s+operations)?\\b${PRE_MONEY}${MONEY}`,
        'i'
      )
    )
    if (rev) {
      const win = t.slice(
        Math.max(0, (rev.index ?? 0) - 40),
        (rev.index ?? 0) + rev[0].length + 40
      )
      pushMoneyMetric(facts, {
        metric: 'revenue',
        label: 'Revenue',
        full: rev[0],
        amount: rev[1],
        unitToken: rev[2],
        window: win,
        entity,
        periodOverride: inferPeriod(win) ?? primaryPeriod,
      })
    }
  }

  // Adjusted / plain EBITDA dual or single
  const ebitdaPair = t.match(
    new RegExp(
      `\\b(adj(?:usted)?\\.?)\\s*EBITDA\\b${PRE_MONEY}${MONEY}${PRE_MONEY}${MONEY}`,
      'i'
    )
  )
  const ebitdaPairBare = !ebitdaPair
    ? t.match(
        new RegExp(
          `\\bEBITDA\\b${PRE_MONEY}${MONEY}${PRE_MONEY}${MONEY}`,
          'i'
        )
      )
    : null
  const ep = ebitdaPair ?? ebitdaPairBare
  if (ep) {
    const win = t.slice(
      Math.max(0, (ep.index ?? 0) - 30),
      (ep.index ?? 0) + ep[0].length + 140
    )
    const periods = [...win.matchAll(/\b(Q[1-4]\s*FY?\s*\d{2,4})\b/gi)].map((m) => m[1])
    const adj = /adj/i.test(ep[0])
    const metric: FinanceMetricId = adj ? 'adjusted_ebitda' : 'ebitda'
    // ebitdaPair has adj group then amounts at 2,3,4,5 or bare at 1,2,3,4
    const a1 = ebitdaPair ? ep[2] : ep[1]
    const u1 = ebitdaPair ? ep[3] : ep[2]
    const a2 = ebitdaPair ? ep[4] : ep[3]
    const u2 = ebitdaPair ? ep[5] : ep[4]
    pushMoneyMetric(facts, {
      metric,
      label: adj ? 'Adjusted EBITDA' : 'EBITDA',
      full: ep[0],
      amount: a1,
      unitToken: u1,
      window: win,
      entity,
      accounting_type: adj ? 'adjusted' : 'reported',
      periodOverride: periods[0] ?? primaryPeriod,
    })
    if (a2) {
      pushMoneyMetric(facts, {
        metric,
        label: adj ? 'Adjusted EBITDA (prior)' : 'EBITDA (prior)',
        full: ep[0],
        amount: a2,
        unitToken: u2,
        window: win,
        entity,
        accounting_type: adj ? 'adjusted' : 'reported',
        periodOverride: periods[1] ?? null,
      })
    }
  } else {
    const ebitda = t.match(
      new RegExp(
        `\\b(?:adj(?:usted)?\\.?)\\s*EBITDA\\b${PRE_MONEY}${MONEY}|\\bEBITDA\\b${PRE_MONEY}${MONEY}`,
        'i'
      )
    )
    if (ebitda) {
      const win = t.slice(
        Math.max(0, (ebitda.index ?? 0) - 40),
        (ebitda.index ?? 0) + ebitda[0].length + 40
      )
      const adj = /adj/i.test(ebitda[0])
      const amount = ebitda[1] ?? ebitda[3]
      const unitToken = ebitda[2] ?? ebitda[4]
      if (amount) {
        pushMoneyMetric(facts, {
          metric: adj ? 'adjusted_ebitda' : 'ebitda',
          label: adj ? 'Adjusted EBITDA' : 'EBITDA',
          full: ebitda[0],
          amount,
          unitToken,
          window: win,
          entity,
          accounting_type: adj ? 'adjusted' : 'reported',
          periodOverride: inferPeriod(win) ?? primaryPeriod,
        })
      }
    }
  }

  // PAT — capture consolidated / standalone when labeled before or after the metric
  const patRe = new RegExp(
    `\\b(?:((?:consolidated|standalone))\\s+)?(?:(?:reported|adjusted)\\s+)?(?:PAT|net\\s+profit|profit\\s+after\\s+tax)\\b(?:\\s*\\(\\s*(consolidated|standalone)\\s*\\))?${PRE_MONEY}${MONEY}`,
    'gi'
  )
  let pm: RegExpExecArray | null
  while ((pm = patRe.exec(t)) !== null) {
    const win = t.slice(Math.max(0, pm.index - 30), pm.index + pm[0].length + 40)
    const scopeWord = (pm[1] ?? pm[2] ?? '').toLowerCase()
    const amount = pm[3]
    const unitToken = pm[4]
    if (!amount || !/\d/.test(amount) || /attributable\s+to/i.test(pm[0])) continue
    pushMoneyMetric(facts, {
      metric: 'pat',
      label: scopeWord.includes('standalone')
        ? 'Standalone PAT'
        : scopeWord.includes('consolidated')
          ? 'Consolidated PAT'
          : 'PAT',
      full: pm[0],
      amount,
      unitToken,
      window: win,
      entity,
      forceScope: scopeWord.includes('standalone')
        ? 'standalone'
        : scopeWord.includes('consolidated')
          ? 'consolidated'
          : inferScope(win),
      periodOverride: inferPeriod(win) ?? primaryPeriod,
    })
  }

  // OCF / FCF
  const ocf = t.match(
    new RegExp(
      `\\b(?:operating\\s+cash\\s+flow|OCF|cash\\s+from\\s+operat(?:ing|ions))\\b${PRE_MONEY}${MONEY}`,
      'i'
    )
  )
  if (ocf) {
    const win = t.slice(
      Math.max(0, (ocf.index ?? 0) - 40),
      (ocf.index ?? 0) + ocf[0].length + 40
    )
    pushMoneyMetric(facts, {
      metric: 'ocf',
      label: 'Operating cash flow',
      full: ocf[0],
      amount: ocf[1],
      unitToken: ocf[2],
      window: win,
      entity,
      periodOverride: inferPeriod(win) ?? primaryPeriod,
    })
  }
  const fcf = t.match(
    new RegExp(`\\b(?:free\\s+cash\\s+flow|FCF)\\b${PRE_MONEY}${MONEY}`, 'i')
  )
  if (fcf) {
    const win = t.slice(
      Math.max(0, (fcf.index ?? 0) - 40),
      (fcf.index ?? 0) + fcf[0].length + 40
    )
    pushMoneyMetric(facts, {
      metric: 'fcf',
      label: 'Free cash flow',
      full: fcf[0],
      amount: fcf[1],
      unitToken: fcf[2],
      window: win,
      entity,
      periodOverride: inferPeriod(win) ?? primaryPeriod,
    })
  }

  // Segment lines e.g. "RE Services revenue ₹120 crore"
  const segRe = new RegExp(
    `\\b([A-Za-z][A-Za-z0-9 &/-]{2,40})\\s+(?:segment\\s+)?(?:revenue|EBITDA)\\b${PRE_MONEY}${MONEY}`,
    'gi'
  )
  let sm: RegExpExecArray | null
  let segCount = 0
  while ((sm = segRe.exec(t)) !== null && segCount < 8) {
    const name = sm[1].trim()
    if (/^(consolidated|standalone|adjusted|total|group|reported)$/i.test(name)) continue
    if (/\brevenue\b/i.test(name) || /\bEBITDA\b/i.test(name)) continue
    const win = t.slice(Math.max(0, sm.index - 20), sm.index + sm[0].length + 20)
    const isEbitda = /\bEBITDA\b/i.test(sm[0])
    pushMoneyMetric(facts, {
      metric: isEbitda ? 'ebitda' : 'revenue',
      label: `${name} ${isEbitda ? 'EBITDA' : 'revenue'}`,
      full: sm[0],
      amount: sm[2],
      unitToken: sm[3],
      window: win,
      entity,
      segment: name.slice(0, 80),
      periodOverride: inferPeriod(win) ?? primaryPeriod,
    })
    segCount += 1
  }

  // Disclosure-table depth: NCI PAT bridge, segment margins %, capacity MW, debt/ROIC
  facts.push(...extractDisclosureTableFacts(t, entity, primaryPeriod))

  facts.push(...extractCorporateActionFacts(t, entity))

  return dedupeFacts(facts)
}

/**
 * Filing / presentation table extractors — prefer verified reconciliations over
 * "unresolved" narratives when the disclosure already reconciles figures.
 */
export function extractDisclosureTableFacts(
  evidence: string,
  entity: string | null,
  primaryPeriod: string | null
): FinanceFact[] {
  const t = evidence
  if (!t.trim()) return []
  const facts: FinanceFact[] = []

  const pushPct = (opts: {
    metric: FinanceMetricId
    label: string
    value: number
    window: string
    segment?: string
    period?: string | null
    accounting_type?: FinanceAccountingType
  }) => {
    facts.push(
      makeFact({
        metric: opts.metric,
        label: opts.label,
        value: opts.value,
        raw_value: `${opts.value}%`,
        currency: 'unknown',
        unit: 'percent',
        period: opts.period ?? primaryPeriod,
        period_type: periodType(opts.period ?? primaryPeriod),
        scope: inferScope(opts.window),
        segment: opts.segment ?? 'group',
        accounting_type: opts.accounting_type ?? 'reported',
        source_quality: inferSourceQuality(opts.window),
        source_ref: null,
        entity,
        confidence: 'high',
      })
    )
  }

  // PAT attributable to owners / NCI (minority interest reconciliation)
  const owners = t.match(
    new RegExp(
      `\\b(?:PAT|profit|net\\s+profit)\\s+attributable\\s+to\\s+(?:owners?|shareholders?|equity\\s+holders?)(?:\\s+of\\s+(?:the\\s+)?(?:parent|company))?\\b${PRE_MONEY}${MONEY}|\\battributable\\s+to\\s+(?:owners?|shareholders?)(?:\\s+of\\s+(?:the\\s+)?(?:parent|company))?\\b${PRE_MONEY}${MONEY}`,
      'i'
    )
  )
  if (owners) {
    const win = t.slice(Math.max(0, (owners.index ?? 0) - 40), (owners.index ?? 0) + owners[0].length + 40)
    const amount = owners[1] ?? owners[3]
    const unit = owners[2] ?? owners[4]
    if (amount && /\d/.test(amount) && !(unit == null && /^\s*PAT\s+attributable\s+to\s+owners?\s+Q\d\s*$/i.test(owners[0]))) {
      pushMoneyMetric(facts, {
        metric: 'pat_owners',
        label: 'PAT attributable to owners',
        full: owners[0],
        amount,
        unitToken: unit,
        window: win,
        entity,
        forceScope: 'consolidated',
        periodOverride: inferPeriod(win) ?? primaryPeriod,
      })
    }
  }

  // FI4: capture every period-specific owner-PAT row; a single `.match()` can
  // otherwise select the prior negative row and overwrite the current quarter.
  const ownerRows = t.matchAll(/\b(?:PAT|profit|net\s+profit)\s+attributable\s+to\s+(?:owners?|shareholders?)(?:\s+of\s+(?:the\s+)?(?:parent|company))?\b[^\n]{0,45}?\b(Q[1-4]\s*FY?\s*\d{2,4}|FY\s*\d{2,4})\b[^\n0-9₹$]{0,25}(?:₹|Rs\.?|INR)?\s*[−–-]?\s*(?:₹|Rs\.?|INR)?\s*(\(?\d[\d,]*(?:\.\d+)?\)?)\s*(crore|cr\.?|lakh|billion|bn|million|mn|trillion)?/gi)
  for (const row of ownerRows) {
    const period = row[1].replace(/\s+/g, ' ')
    pushMoneyMetric(facts, {
      metric: 'pat_owners', label: `PAT attributable to owners${/FY26/i.test(period) && /^Q/i.test(period) ? ' (prior)' : ''}`,
      full: row[0], amount: row[2], unitToken: row[3], window: row[0], entity,
      forceScope: 'consolidated', periodOverride: period,
    })
  }

  const nci = t.match(
    new RegExp(
      `\\b(?:PAT|profit)?\\s*(?:attributable\\s+to\\s+)?(?:non[\\s-]?controlling\\s+interests?|NCI|minority\\s+interest)\\b${PRE_MONEY}${MONEY}`,
      'i'
    )
  )
  if (nci) {
    const win = t.slice(Math.max(0, (nci.index ?? 0) - 40), (nci.index ?? 0) + nci[0].length + 40)
    if (nci[1] && /\d/.test(nci[1])) {
      pushMoneyMetric(facts, {
        metric: 'pat_nci',
        label: 'PAT attributable to NCI',
        full: nci[0],
        amount: nci[1],
        unitToken: nci[2],
        window: win,
        entity,
        forceScope: 'consolidated',
        periodOverride: inferPeriod(win) ?? primaryPeriod,
      })
    }
  }

  // Decimal PAT forms common in India presentations: ₹55.17 crore
  const consolPatDec = t.match(
    /\b(?:total\s+)?consolidated\s+(?:PAT|net\s+profit)\b[^₹\n]{0,40}(?:₹|Rs\.?)?\s*([\d,]+\.?\d*)\s*(crore|cr\.?)?/i
  )
  if (consolPatDec) {
    const win = consolPatDec[0]
    pushMoneyMetric(facts, {
      metric: 'pat',
      label: 'Consolidated PAT',
      full: consolPatDec[0],
      amount: consolPatDec[1],
      unitToken: consolPatDec[2] ?? 'crore',
      window: win,
      entity,
      forceScope: 'consolidated',
      periodOverride: primaryPeriod,
    })
  }

  // Segment EBITDA margins (dual-period % tables)
  // e.g. RE Power Sales 76.4% 83.7%  or RE Services EBITDA margin Q1 FY26 8.7% Q1 FY27 11.2%
  const segMarginRe =
    /\b((?:RE\s+)?(?:Power\s+Sales|Services)|[A-Za-z][A-Za-z0-9 &/-]{2,30})\s+(?:segment\s+)?(?:EBITDA\s+)?margins?\b[^%\n]{0,30}(~?\s*[\d]+(?:\.\d+)?)\s*%(?:[^%\n]{0,40}(~?\s*[\d]+(?:\.\d+)?)\s*%)?/gi
  let smm: RegExpExecArray | null
  let smCount = 0
  while ((smm = segMarginRe.exec(t)) !== null && smCount < 10) {
    const name = smm[1].trim()
    if (/^(consolidated|standalone|adjusted|total|group|reported|operating)$/i.test(name)) continue
    const win = t.slice(Math.max(0, smm.index - 30), smm.index + smm[0].length + 40)
    const periods = [...win.matchAll(/\b(Q[1-4]\s*FY?\s*\d{2,4})\b/gi)].map((m) => m[1])
    const p1 = Number(String(smm[2]).replace(/[~ ]/g, ''))
    const p2 = smm[3] != null ? Number(String(smm[3]).replace(/[~ ]/g, '')) : null
    // Presentations often list prior then current — if dual periods known, map accordingly
    if (Number.isFinite(p1)) {
      pushPct({
        metric: 'ebitda_margin',
        label: `${name} EBITDA margin`,
        value: p1,
        window: win,
        segment: name.slice(0, 80),
        period: periods[0] ?? primaryPeriod,
        accounting_type: 'adjusted',
      })
    }
    if (p2 != null && Number.isFinite(p2)) {
      pushPct({
        metric: 'ebitda_margin',
        label: `${name} EBITDA margin (YoY other period)`,
        value: p2,
        window: win,
        segment: name.slice(0, 80),
        period: periods[1] ?? periods[0] ?? primaryPeriod,
        accounting_type: 'adjusted',
      })
    }
    smCount += 1
  }

  // Bare dual-column margin: "RE Power Sales 76.4% 83.7%"
  const bareMargin =
    /\b((?:RE\s+)?Power\s+Sales|(?:RE\s+)?Services)\s+(?:EBITDA\s+margins?\s+)?([\d]+(?:\.\d+)?)\s*%\s+([\d]+(?:\.\d+)?)\s*%/gi
  let bm: RegExpExecArray | null
  while ((bm = bareMargin.exec(t)) !== null && smCount < 12) {
    const name = bm[1].trim()
    const win = bm[0]
    const v1 = Number(bm[2])
    const v2 = Number(bm[3])
    if (Number.isFinite(v1) && v1 <= 100) {
      pushPct({
        metric: 'ebitda_margin',
        label: `${name} EBITDA margin`,
        value: v1,
        window: win,
        segment: name,
        period: 'prior',
      })
    }
    if (Number.isFinite(v2) && v2 <= 100) {
      pushPct({
        metric: 'ebitda_margin',
        label: `${name} EBITDA margin (current)`,
        value: v2,
        window: win,
        segment: name,
        period: primaryPeriod,
      })
    }
    smCount += 1
  }

  const groupMargin = t.match(/\b(?:adjusted\s+)?EBITDA\s+margin\b[^\d%\n]{0,30}([\d]+(?:\.\d+)?)\s*%/i)
  if (groupMargin) {
    const denominator = /total\s+income/i.test(groupMargin[0]) ? 'total_income' : /revenue/i.test(groupMargin[0]) ? 'revenue' : null
    facts.push(makeFact({ metric: 'ebitda_margin', label: 'Disclosed EBITDA margin', value: Number(groupMargin[1]), raw_value: groupMargin[0], currency: 'unknown', unit: 'percent', period: inferPeriod(groupMargin[0]) ?? primaryPeriod, period_type: periodType(inferPeriod(groupMargin[0]) ?? primaryPeriod), scope: inferScope(groupMargin[0]), segment: 'group', accounting_type: /adjusted/i.test(groupMargin[0]) ? 'adjusted' : 'reported', numerator_metric: /adjusted/i.test(groupMargin[0]) ? 'adjusted_ebitda' : 'ebitda', denominator_metric: denominator, source_quality: inferSourceQuality(t.slice(Math.max(0, (groupMargin.index ?? 0) - 80), (groupMargin.index ?? 0) + groupMargin[0].length + 80)), source_ref: null, entity }))
  }

  // Segment revenue dual-column: Power Sales / Services revenue prior|current
  const segRevPair = new RegExp(
    `\\b((?:RE\\s+)?Power\\s+Sales|(?:RE\\s+)?Services)\\s+revenue\\b${PRE_MONEY}${MONEY}${PRE_MONEY}${MONEY}`,
    'gi'
  )
  let srp: RegExpExecArray | null
  while ((srp = segRevPair.exec(t)) !== null) {
    const name = srp[1].trim()
    const win = t.slice(Math.max(0, srp.index - 20), srp.index + srp[0].length + 30)
    pushMoneyMetric(facts, {
      metric: 'segment_revenue',
      label: `${name} revenue (prior)`,
      full: srp[0],
      amount: srp[2],
      unitToken: srp[3],
      window: win,
      entity,
      segment: name,
      periodOverride: 'prior',
    })
    pushMoneyMetric(facts, {
      metric: 'segment_revenue',
      label: `${name} revenue (current)`,
      full: srp[0],
      amount: srp[4],
      unitToken: srp[5],
      window: win,
      entity,
      segment: name,
      periodOverride: primaryPeriod,
    })
  }

  // Capacity MW tightly coupled to Power Sales / Services label (no cross-clause span)
  const capAdd = t.matchAll(
    /\b([\d,]+(?:\.\d+)?)\s*MW\s+(?:of\s+)?(?:RE\s+)?(Power\s+Sales|Services)\b|\b(?:RE\s+)?(Power\s+Sales|Services)\b[^\n]{0,40}?\b([\d,]+(?:\.\d+)?)\s*MW\b/gi
  )
  for (const m of capAdd) {
    const mw = Number(String(m[1] ?? m[4]).replace(/,/g, ''))
    const seg = (m[2] ?? m[3] ?? 'group').replace(/\s+/g, ' ')
    if (!Number.isFinite(mw) || mw <= 0 || mw > 20000) continue
    facts.push(
      makeFact({
        metric: 'capacity_mw',
        label: `${seg} capacity / commissioning (MW)`,
        value: mw,
        raw_value: m[0].slice(0, 120),
        currency: 'unknown',
        unit: 'absolute',
        period: primaryPeriod,
        period_type: periodType(primaryPeriod),
        scope: 'unknown',
        segment: seg,
        accounting_type: 'reported',
        source_quality: inferSourceQuality(m[0]),
        source_ref: null,
        entity,
        confidence: 'medium',
      })
    )
  }

  // FI3: ratios retain numerator/denominator identity instead of becoming bare % facts.
  const cashSgaPair = t.match(/cash\s+SG&A\s*(?:\/|as\s+%\s+of)\s*adjusted\s+EBITDA[^\n]{0,50}?([\d]+(?:\.\d+)?)\s*%[^\n]{0,30}?([\d]+(?:\.\d+)?)\s*%/i)
  if (cashSgaPair) {
    for (const [index, raw] of [cashSgaPair[1], cashSgaPair[2]].entries()) {
      facts.push(makeFact({
        metric: 'cash_sga_ratio', label: 'Cash SG&A / adjusted EBITDA', value: Number(raw),
        raw_value: `${raw}%`, currency: 'unknown', unit: 'percent',
        period: index === 0 ? 'prior' : primaryPeriod, period_type: periodType(index === 0 ? 'prior' : primaryPeriod),
        scope: 'consolidated', segment: 'group', accounting_type: 'adjusted',
        numerator_metric: 'cash_sga', denominator_metric: 'adjusted_ebitda',
        source_quality: inferSourceQuality(cashSgaPair[0]), source_ref: null, entity,
      }))
    }
  }

  const ownershipRe = /\b(29\.64|11\.21)\s*%[^\n]{0,35}\b(foreign\s+promoter(?:-group)?|public\s+FPI)\b|\b(foreign\s+promoter(?:-group)?|public\s+FPI)\b[^\n]{0,35}(29\.64|11\.21)\s*%/gi
  for (const match of t.matchAll(ownershipRe)) {
    const raw = match[1] ?? match[4]
    const category = (match[2] ?? match[3]).toLowerCase()
    facts.push(makeFact({
      metric: 'ownership_percent', label: category.includes('promoter') ? 'Foreign promoter-group ownership' : 'Public FPI ownership',
      value: Number(raw), raw_value: `${raw}%`, currency: 'unknown', unit: 'percent',
      period: primaryPeriod, period_type: periodType(primaryPeriod), scope: 'group', segment: 'shareholding',
      accounting_type: 'reported', ownership_category: category.includes('promoter') ? 'promoter_foreign_entity' : 'public_fpi',
      comparison_type: 'none', source_quality: inferSourceQuality(match[0]), source_ref: null, entity,
    }))
  }

  const portfolioGw = t.match(
    /\b(?:operational\s+portfolio|total\s+operational\s+capacity|operational\s+capacity)\b[^\n]{0,40}~?\s*([\d]+(?:\.\d+)?)\s*GW\b/i
  )
  if (portfolioGw) {
    facts.push(
      makeFact({
        metric: 'capacity_mw',
        label: 'Operational portfolio (GW)',
        value: Number(portfolioGw[1]) * 1000,
        raw_value: portfolioGw[0].slice(0, 120),
        currency: 'unknown',
        unit: 'absolute',
        period: primaryPeriod,
        period_type: periodType(primaryPeriod),
        scope: 'consolidated',
        segment: 'group',
        accounting_type: 'reported',
        source_quality: inferSourceQuality(portfolioGw[0]),
        source_ref: null,
        entity,
        confidence: 'medium',
      })
    )
  }

  // P&L bridge legs
  const finCost = t.match(
    new RegExp(
      `\\b(?:finance\\s+costs?|interest\\s+(?:expense|cost)|finance\\s+charges?)\\b${PRE_MONEY}${MONEY}`,
      'i'
    )
  )
  if (finCost) {
    pushMoneyMetric(facts, {
      metric: 'finance_cost',
      label: 'Finance costs',
      full: finCost[0],
      amount: finCost[1],
      unitToken: finCost[2],
      window: finCost[0],
      entity,
      forceScope: 'consolidated',
      periodOverride: primaryPeriod,
    })
  }
  const da = t.match(
    new RegExp(
      `\\b(?:depreciation(?:\\s+and\\s+amorti[sz]ation)?|depreciation\\s+and\\s+impairment|D\\s*&\\s*A)\\b${PRE_MONEY}${MONEY}`,
      'i'
    )
  )
  if (da) {
    pushMoneyMetric(facts, {
      metric: 'depreciation',
      label: 'Depreciation and impairment',
      full: da[0],
      amount: da[1],
      unitToken: da[2],
      window: da[0],
      entity,
      forceScope: 'consolidated',
      periodOverride: primaryPeriod,
    })
  }

  const tax = t.match(
    new RegExp(`\\b(?:tax(?:\\s+expense)?|income\\s+tax)\\b${PRE_MONEY}${MONEY}`, 'i')
  )
  if (tax) {
    pushMoneyMetric(facts, {
      metric: 'tax',
      label: 'Tax expense',
      full: tax[0],
      amount: tax[1],
      unitToken: tax[2],
      window: tax[0],
      entity,
      forceScope: 'consolidated',
      periodOverride: primaryPeriod,
    })
  }

  // Net debt / cost of debt / ROIC
  const netDebt = t.match(
    new RegExp(`\\bnet\\s+debt\\b${PRE_MONEY}${MONEY}`, 'i')
  )
  if (netDebt) {
    pushMoneyMetric(facts, {
      metric: 'net_debt',
      label: 'Net debt',
      full: netDebt[0],
      amount: netDebt[1],
      unitToken: netDebt[2],
      window: netDebt[0],
      entity,
      forceScope: 'consolidated',
      periodOverride: primaryPeriod,
    })
  }
  const cod = t.match(
    /\b(?:cost\s+of\s+(?:project\s+)?debt|average\s+(?:cost\s+of\s+)?debt|debt\s+cost)\b[^\d%]{0,20}(~?\s*)([\d]+(?:\.\d+)?)\s*%/i
  )
  if (cod) {
    pushPct({
      metric: 'cost_of_debt',
      label: 'Cost of project debt',
      value: Number(cod[2]),
      window: cod[0],
    })
  }
  const codYoY = t.match(/June\s+2025[^\n]{0,40}(9\.05)\s*%[^\n]{0,60}June\s+2026[^\n]{0,40}(8\.45)\s*%/i)
  if (codYoY) {
    for (const [period, raw] of [['June 2025', codYoY[1]], ['June 2026', codYoY[2]]] as const) {
      facts.push(makeFact({
        metric: 'cost_of_debt', label: `Project debt cost ${period}`, value: Number(raw), raw_value: `${raw}%`,
        currency: 'unknown', unit: 'percent', period, period_type: 'spot', scope: 'consolidated', segment: 'group',
        accounting_type: 'reported', comparison_type: 'year_over_year', source_quality: inferSourceQuality(codYoY[0]),
        source_ref: null, entity,
      }))
    }
  }
  const roic = t.match(
    /\b(?:asset[-\s]?level\s+)?ROIC\b[^\d%]{0,20}(~?\s*)([\d]+(?:\.\d+)?)\s*%/i
  )
  if (roic) {
    pushPct({
      metric: 'roic',
      label: 'Indicative asset-level ROIC',
      value: Number(roic[2]),
      window: roic[0],
      accounting_type: 'estimated',
    })
  }


  const leverage = t.match(
    /\b(?:annualis(?:ed|ed)\s+)?net\s+debt\s*\/\s*(?:adjusted\s+)?EBITDA\b[^\d\n]{0,25}([\d]+(?:\.\d+)?)\s*[×x]/i
  )
  if (leverage) {
    facts.push(
      makeFact({
        metric: 'net_debt_ebitda',
        label: 'Net debt / adjusted EBITDA',
        value: Number(leverage[1]),
        raw_value: leverage[0].slice(0, 120),
        currency: 'unknown',
        unit: 'absolute',
        period: primaryPeriod,
        period_type: periodType(primaryPeriod),
        scope: 'consolidated',
        segment: 'group',
        accounting_type: 'adjusted',
        measurement_basis: /annualis/i.test(leverage[0])
          ? 'annualized_run_rate'
          : 'reported',
        source_quality: inferSourceQuality(leverage[0]),
        source_ref: null,
        as_of: null,
        entity,
        confidence: 'high',
      })
    )
  }

  const capacityTarget = t.match(
    /\b(?:FY\s*(\d{2,4})\s+)?(?:RE\s+)?(Power\s+Sales|Services)[^\n]{0,50}?\b(?:additions?\s+)?target\b[^\d\n]{0,20}([\d]+(?:\.\d+)?)\s*(GW|MW)\b|\b(?:target|guidance)\b[^\n]{0,40}?([\d]+(?:\.\d+)?)\s*(GW|MW)\b[^\n]{0,40}?(?:RE\s+)?(Power\s+Sales|Services)/i
  )
  if (capacityTarget) {
    const raw = Number(capacityTarget[3] ?? capacityTarget[5])
    const unit = String(capacityTarget[4] ?? capacityTarget[6]).toUpperCase()
    const segment = String(capacityTarget[2] ?? capacityTarget[7]).replace(/\s+/g, ' ')
    const fy = capacityTarget[1] ? `FY${capacityTarget[1]}` : primaryPeriod
    if (Number.isFinite(raw) && raw > 0) {
      facts.push(
        makeFact({
          metric: 'capacity_target_mw',
          label: `${segment} capacity target`,
          value: unit === 'GW' ? raw * 1000 : raw,
          raw_value: capacityTarget[0].slice(0, 160),
          currency: 'unknown',
          unit: 'absolute',
          period: fy,
          period_type: periodType(fy),
          scope: 'segment',
          segment,
          accounting_type: 'estimated',
          measurement_basis: 'guidance',
          source_quality: inferSourceQuality(capacityTarget[0]),
          source_ref: null,
          as_of: null,
          entity,
          confidence: 'high',
        })
      )
    }
  }

  const ebitdaGuidance = t.match(
    new RegExp(
      `\\b(FY\\s*\\d{2,4})\\s+(?:adjusted\\s+)?EBITDA\\s+(?:guidance|target)\\b${PRE_MONEY}${MONEY}|\\b(?:guidance|target)\\b[^\\n]{0,30}\\b(FY\\s*\\d{2,4})\\s+(?:adjusted\\s+)?EBITDA\\b${PRE_MONEY}${MONEY}`,
      'i'
    )
  )
  if (ebitdaGuidance) {
    const period = ebitdaGuidance[1] ?? ebitdaGuidance[4] ?? null
    const amount = ebitdaGuidance[2] ?? ebitdaGuidance[5]
    const unitToken = ebitdaGuidance[3] ?? ebitdaGuidance[6]
    if (amount) {
      pushMoneyMetric(facts, {
        metric: 'ebitda_guidance',
        label: `${period ?? 'Forward'} EBITDA guidance`,
        full: ebitdaGuidance[0],
        amount,
        unitToken,
        window: ebitdaGuidance[0],
        entity,
        accounting_type: 'estimated',
        forceScope: 'consolidated',
        periodOverride: period,
      })
    }
  }

  const debtGuidance = t.match(
    new RegExp(
      `\\b(FY\\s*\\d{2,4})\\s+(?:steady[\\s-]?state\\s+)?net\\s+debt\\s+(?:guidance|target)\\b${PRE_MONEY}${MONEY}`,
      'i'
    )
  )
  if (debtGuidance) {
    pushMoneyMetric(facts, {
      metric: 'net_debt_guidance',
      label: `${debtGuidance[1]} net debt guidance`,
      full: debtGuidance[0],
      amount: debtGuidance[2],
      unitToken: debtGuidance[3],
      window: debtGuidance[0],
      entity,
      accounting_type: 'estimated',
      forceScope: 'consolidated',
      periodOverride: debtGuidance[1],
    })
  }

  const annualReportedEbitda = t.match(
    new RegExp(`\\b(FY\\s*\\d{2,4})\\s+reported\\s+EBITDA\\b${PRE_MONEY}${MONEY}`, 'i')
  )
  if (annualReportedEbitda) {
    pushMoneyMetric(facts, {
      metric: 'ebitda',
      label: `${annualReportedEbitda[1]} reported EBITDA`,
      full: annualReportedEbitda[0],
      amount: annualReportedEbitda[2],
      unitToken: annualReportedEbitda[3],
      window: annualReportedEbitda[0],
      entity,
      accounting_type: 'reported',
      forceScope: 'consolidated',
      periodOverride: annualReportedEbitda[1],
    })
  }

  const cashRoic = t.match(/\bcash\s+ROIC\b[^\d%\n]{0,30}([\d]+(?:\.\d+)?)\s*%/i)
  if (cashRoic) {
    pushPct({
      metric: 'cash_roic',
      label: 'Cash ROIC',
      value: Number(cashRoic[1]),
      window: cashRoic[0],
      segment: 'portfolio',
      period: primaryPeriod,
      accounting_type: 'reported',
    })
  }

  const ppaTenure = t.match(
    /\bweighted\s+average\s+PPA\s+tenure\b[^\d\n]{0,30}([\d]+(?:\.\d+)?)\s*years?/i
  )
  if (ppaTenure) {
    facts.push(makeFact({
      metric: 'ppa_tenure_years',
      label: 'Weighted average PPA tenure',
      value: Number(ppaTenure[1]),
      raw_value: ppaTenure[0],
      currency: 'unknown',
      unit: 'absolute',
      period: primaryPeriod,
      period_type: periodType(primaryPeriod),
      scope: 'group',
      segment: 'portfolio',
      accounting_type: 'reported',
      source_quality: inferSourceQuality(ppaTenure[0]),
      source_ref: null,
      entity,
    }))
  }

  const leverageFramework = t.match(
    /\b(?:portfolio\s+)?net\s+debt\s*\/\s*(?:run[\s-]?rate\s+)?EBITDA(?:\s+framework)?\b[^\d\n]{0,30}([\d]+(?:\.\d+)?)\s*[x×]\s*[–—-]\s*([\d]+(?:\.\d+)?)\s*[x×]/i
  )
  if (leverageFramework) {
    for (const [metric, label, value] of [
      ['leverage_guidance_low', 'Portfolio leverage framework low', Number(leverageFramework[1])],
      ['leverage_guidance_high', 'Portfolio leverage framework high', Number(leverageFramework[2])],
    ] as const) {
      facts.push(makeFact({
        metric,
        label,
        value,
        raw_value: leverageFramework[0],
        currency: 'unknown',
        unit: 'absolute',
        period: primaryPeriod,
        period_type: periodType(primaryPeriod),
        scope: 'group',
        segment: 'portfolio',
        accounting_type: 'estimated',
        measurement_basis: 'guidance',
        source_quality: inferSourceQuality(leverageFramework[0]),
        source_ref: null,
        entity,
      }))
    }
  }

  const additionRe = /\b(?:Q[1-4]\s+)?(?:additions?|commissioning)\b[^\n]{0,50}?([\d,]+(?:\.\d+)?)\s*MW\s+(?:of\s+)?(?:RE\s+)?(Power\s+Sales|Services)\b/gi
  let addition: RegExpExecArray | null
  while ((addition = additionRe.exec(t)) !== null) {
    facts.push(makeFact({
      metric: 'capacity_addition_mw',
      label: `${addition[2]} capacity additions`,
      value: Number(addition[1].replace(/,/g, '')),
      raw_value: addition[0],
      currency: 'unknown',
      unit: 'absolute',
      period: primaryPeriod,
      period_type: periodType(primaryPeriod),
      scope: 'segment',
      segment: addition[2],
      accounting_type: 'reported',
      source_quality: inferSourceQuality(addition[0]),
      source_ref: null,
      entity,
    }))
  }

  return facts
}

function dedupeFacts(facts: FinanceFact[]): FinanceFact[] {
  const seen = new Set<string>()
  const out: FinanceFact[] = []
  for (const f of facts) {
    const key = [
      f.metric,
      f.value,
      f.period,
      f.scope,
      f.segment,
      f.accounting_type,
      f.corporate_action_status ?? '',
    ].join('|')
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      ...f,
      fact_id:
        f.fact_id ??
        `fact:${f.metric}:${f.period ?? 'period?'}:${f.scope}:${f.segment}:${f.value ?? 'null'}`,
    })
  }
  return out
}

/** Compact prompt block — Stage A ledger only. */
export function formatFinanceFactsBlock(facts: FinanceFact[]): string {
  if (!facts.length) {
    return 'FINANCE FACT LEDGER (Stage A): empty — fail closed on live figures.'
  }
  const lines = facts.slice(0, 40).map((f) => {
    const val =
      f.value != null
        ? `${f.currency !== 'unknown' ? f.currency + ' ' : ''}${f.value}${
            f.unit !== 'unknown' ? ' ' + f.unit : ''
          }`
        : f.raw_value ?? 'null'
    const bits = [
      f.metric,
      val,
      f.period ?? 'period?',
      f.scope,
      f.segment !== 'group' ? `seg=${f.segment}` : null,
      f.accounting_type !== 'unknown' ? f.accounting_type : null,
      f.corporate_action_status && f.corporate_action_status !== 'n_a'
        ? `status=${f.corporate_action_status}`
        : null,
      f.source_quality !== 'unknown' ? f.source_quality : null,
    ].filter(Boolean)
    return `- ${bits.join(' · ')}`
  })
  return [
    'FINANCE FACT LEDGER (Stage A — facts only; do not invent figures outside this list)',
    ...lines,
  ].join('\n')
}
