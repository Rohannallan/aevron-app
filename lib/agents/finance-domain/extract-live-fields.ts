/**
 * Structured extraction of finance live fields from evidence text.
 */

import type { FinanceLiveField, FinanceLiveFieldKey, FinanceMode } from './types'
import { requiredLiveFieldsForMode } from './live-fields'

function filled(
  key: FinanceLiveFieldKey,
  value: string,
  opts?: { period?: string; source?: string }
): FinanceLiveField {
  return {
    key,
    status: 'filled',
    value: value.slice(0, 500),
    period: opts?.period ?? null,
    source: opts?.source ?? null,
  }
}

function missing(
  key: FinanceLiveFieldKey,
  status: 'not_retrieved' | 'not_disclosed' | 'unclear' = 'not_retrieved',
  note?: string
): FinanceLiveField {
  return { key, status, value: note ?? null, period: null, source: null }
}

function firstMatch(text: string, patterns: RegExp[]): RegExpMatchArray | null {
  for (const re of patterns) {
    const m = text.match(re)
    if (m) return m
  }
  return null
}

function inferPeriod(window: string): string | null {
  // Prefer explicit quarter labels over bare FY (asks often say "vs FY28" near figures)
  const q = window.match(/\b(Q[1-4]\s*FY?\s*\d{2,4})\b/i)
  if (q) return q[1]
  const qBare = window.match(/\b(Q[1-4])\b/i)
  if (qBare) return qBare[1]
  // Ignore forward-target "vs FY28" / "versus FY28" — not a results period
  const cleaned = window.replace(/\b(?:vs\.?|versus|against)\s+FY\s*\d{2,4}\b/gi, ' ')
  const m = cleaned.match(/\b(FY\s*\d{2,4}|TTM|trailing|quarter(?:ly)?|annual)\b/i)
  return m ? m[0] : null
}

const MONEY =
  '(?:₹|Rs\\.?|INR|\\$)?\\s*([\\d,.]+)\\s*(crore|cr\\.?|billion|bn|million|mn)?'

/**
 * Pull prior-period revenue/EBITDA from YoY tables or "vs last year" lines so
 * margin Δpp is pack-owned (never invented in prose).
 */
function applyPriorPeriodCompsFromEvidence(
  text: string,
  byKey: Map<FinanceLiveFieldKey, FinanceLiveField>
): void {
  // Table / dual-column: "Revenue … ₹832 crore … ₹402 crore" or tab-separated
  const revPair = text.match(
    new RegExp(
      `\\brevenue(?:\\s+from\\s+operations)?\\b[^\\n₹Rs$]{0,40}${MONEY}[^\\n₹Rs$]{0,60}${MONEY}`,
      'i'
    )
  )
  if (revPair) {
    const current = `${revPair[1]} ${revPair[2] ?? ''}`.trim()
    const prior = `${revPair[3]} ${revPair[4] ?? ''}`.trim()
    const win = text.slice(
      Math.max(0, (revPair.index ?? 0) - 20),
      (revPair.index ?? 0) + revPair[0].length + 40
    )
    const priorPeriod =
      inferPeriod(win.replace(current, ' ')) ||
      inferPriorPeriodLabel(win) ||
      'prior'
    if (!byKey.get('revenue') || byKey.get('revenue')?.status !== 'filled') {
      byKey.set('revenue', filled('revenue', current, { period: inferPeriod(win) ?? undefined }))
    }
    byKey.set(
      'revenue_prior',
      filled('revenue_prior', prior, { period: priorPeriod, source: 'evidence' })
    )
  }

  const ebitdaPair = text.match(
    new RegExp(
      `\\b(?:adj(?:usted)?\\.?\\s+)?EBITDA\\b[^\\n₹Rs$]{0,40}${MONEY}[^\\n₹Rs$]{0,60}${MONEY}`,
      'i'
    )
  )
  if (ebitdaPair) {
    const current = `${ebitdaPair[1]} ${ebitdaPair[2] ?? ''}`.trim()
    const prior = `${ebitdaPair[3]} ${ebitdaPair[4] ?? ''}`.trim()
    const win = text.slice(
      Math.max(0, (ebitdaPair.index ?? 0) - 20),
      (ebitdaPair.index ?? 0) + ebitdaPair[0].length + 40
    )
    const priorPeriod =
      inferPeriod(win.replace(current, ' ')) ||
      inferPriorPeriodLabel(win) ||
      'prior'
    if (!byKey.get('ebitda_or_op') || byKey.get('ebitda_or_op')?.status !== 'filled') {
      byKey.set(
        'ebitda_or_op',
        filled('ebitda_or_op', current, { period: inferPeriod(win) ?? undefined })
      )
    }
    byKey.set(
      'ebitda_or_op_prior',
      filled('ebitda_or_op_prior', prior, { period: priorPeriod, source: 'evidence' })
    )
  }

  // Explicit prior period tags: "Q1 FY26 revenue ₹402 crore"
  if (!byKey.get('revenue_prior') || byKey.get('revenue_prior')?.status !== 'filled') {
    const priorRev = text.match(
      new RegExp(
        `\\b(Q[1-4]\\s*FY?\\s*\\d{2,4})\\b[^\\n]{0,40}\\brevenue\\b[^\\n₹Rs$]{0,30}${MONEY}`,
        'i'
      )
    )
    const priorRevAlt = text.match(
      new RegExp(
        `\\brevenue\\b[^\\n]{0,40}\\b(Q[1-4]\\s*FY?\\s*\\d{2,4}|prior\\s+year|last\\s+year|YoY)\\b[^\\n₹Rs$]{0,30}${MONEY}`,
        'i'
      )
    )
    const hit = priorRev || priorRevAlt
    if (hit) {
      const amount = priorRev
        ? `${priorRev[2]} ${priorRev[3] ?? ''}`.trim()
        : `${priorRevAlt![2]} ${priorRevAlt![3] ?? ''}`.trim()
      const period = priorRev ? priorRev[1] : inferPriorPeriodLabel(priorRevAlt![0]) || priorRevAlt![1]
      // Don't treat current period figure as prior
      const currentVal = byKey.get('revenue')?.value
      if (!currentVal || !figuresLookSame(currentVal, amount)) {
        byKey.set(
          'revenue_prior',
          filled('revenue_prior', amount, { period: String(period), source: 'evidence' })
        )
      }
    }
  }

  if (!byKey.get('ebitda_or_op_prior') || byKey.get('ebitda_or_op_prior')?.status !== 'filled') {
    const priorEb = text.match(
      new RegExp(
        `\\b(Q[1-4]\\s*FY?\\s*\\d{2,4})\\b[^\\n]{0,50}\\b(?:adj(?:usted)?\\.?\\s+)?EBITDA\\b[^\\n₹Rs$]{0,30}${MONEY}`,
        'i'
      )
    )
    if (priorEb) {
      const amount = `${priorEb[2]} ${priorEb[3] ?? ''}`.trim()
      const currentVal = byKey.get('ebitda_or_op')?.value
      if (!currentVal || !figuresLookSame(currentVal, amount)) {
        byKey.set(
          'ebitda_or_op_prior',
          filled('ebitda_or_op_prior', amount, {
            period: priorEb[1],
            source: 'evidence',
          })
        )
      }
    }
  }
}

function inferPriorPeriodLabel(window: string): string | null {
  const periods = [...window.matchAll(/\b(Q[1-4]\s*FY?\s*\d{2,4})\b/gi)].map((m) => m[1])
  // Prefer the later period (typical "Q1 FY27 vs Q1 FY26" → FY26)
  if (periods.length >= 2) return periods[periods.length - 1]
  if (/\b(prior\s+year|last\s+year|YoY|year[\s-]?ago)\b/i.test(window)) {
    return periods[0] ?? 'prior year'
  }
  return null
}

function figuresLookSame(a: string, b: string): boolean {
  const na = a.replace(/[^\d.]/g, '')
  const nb = b.replace(/[^\d.]/g, '')
  return Boolean(na && nb && na === nb)
}

/**
 * User-stated mark / entry from the ask itself (e.g. "At ₹1,350, is this stretched?").
 * Prefer explicit entry language; avoid bare ₹ that are clearly P&L crores.
 */
export function extractUserStatedMark(text: string): string | null {
  const t = text.trim()
  if (!t) return null
  const explicit = firstMatch(t, [
    /(?:^|[.\s,;:])(?:at|around|near|~|entry|mark|holding(?:\s+at)?|bought(?:\s+at)?|paid|trading\s+at)\s*(?:₹|Rs\.?|\$)\s*([\d,.]+)/i,
    /(?:^|[.\s,;:])(?:at|around|near|~)\s*([\d,.]+)\b(?!\s*(?:crore|cr\.?|billion|million|mw|gw|%))/i,
    /(?:price|share\s+price|mark|entry)[^\n₹Rs$]{0,20}(?:₹|Rs\.?|\$)\s*([\d,.]+)/i,
    /(?:₹|Rs\.?|\$)\s*([\d,.]+)\s*(?:per\s+share|\/\s*share|entry|mark)/i,
  ])
  if (explicit) {
    const raw = explicit[0].trim()
    // Skip obvious crore P&L figures mistaken as share price
    if (/\b(crore|cr\.?|billion|million)\b/i.test(raw)) return null
    const n = Number(String(explicit[1]).replace(/,/g, ''))
    if (!Number.isFinite(n) || n <= 0) return null
    // Share marks are usually not huge crore-scale integers without unit
    if (n >= 100_000 && !/\$/.test(raw)) return null
    // Bare numbers without currency: only accept share-like range
    if (!/(?:₹|Rs\.?|\$)/i.test(raw) && (n < 10 || n > 50_000)) return null
    return raw.slice(0, 80)
  }
  return null
}

/** Overlay user-stated mark when last_price is still empty / not_retrieved. */
export function applyUserStatedPriceToFields(
  fields: FinanceLiveField[],
  message: string
): FinanceLiveField[] {
  const mark = extractUserStatedMark(message)
  if (!mark) return fields
  const existing = fields.find((f) => f.key === 'last_price')
  if (existing?.status === 'filled' && existing.value?.trim()) {
    return fields
  }
  const filledPrice = filled('last_price', mark, { period: 'spot', source: 'user_stated' })
  const next = fields.map((f) => (f.key === 'last_price' ? filledPrice : f))
  if (!next.some((f) => f.key === 'last_price')) next.push(filledPrice)
  return next
}

/** Pull structured fields from raw web/filing evidence for a mode. */
export function extractFinanceLiveFields(
  evidence: string,
  mode: FinanceMode,
  opts?: {
    entityHint?: string | null
    asOf?: string
    /** When true, also require/emit listing/ticker/price/mcap/shares/debt fields */
    valuationAsk?: boolean
  }
): { fields: FinanceLiveField[]; entity: string | null } {
  const t = evidence
  const required = requiredLiveFieldsForMode(mode, {
    valuationAsk: opts?.valuationAsk,
  })
  const byKey = new Map<FinanceLiveFieldKey, FinanceLiveField>()

  const asOf = opts?.asOf ?? new Date().toISOString()
  byKey.set('as_of', filled('as_of', asOf))

  const entityMatch = firstMatch(t, [
    /\b([A-Z]{1,5})\b(?:\s+stock|\s+shares|\s+ticker)/,
    /(?:company|ticker|name)[:\s]+([A-Za-z0-9 .&-]{2,60})/i,
    /\b(Eternal|Blinkit|Zomato|NVIDIA|Tesla|Apple|Microsoft|Amazon|Meta|Google|Alphabet)\b/i,
  ])
  const entity =
    opts?.entityHint?.trim() ||
    (entityMatch ? entityMatch[1].trim() : null)
  if (entity) byKey.set('entity', filled('entity', entity))
  else byKey.set('entity', missing('entity'))

  const periodMatch = firstMatch(t, [
    /\b(Q[1-4]\s*FY?\s*\d{2,4})\b/i,
    /\b(FY\s*\d{2,4})\b/i,
    /\b(TTM|trailing twelve months)\b/i,
  ])
  if (periodMatch) byKey.set('period', filled('period', periodMatch[1]))
  else byKey.set('period', mode === 'technical' ? filled('period', 'spot') : missing('period'))

  const urls = [...t.matchAll(/https?:\/\/[^\s)\]]+/gi)].map((m) => m[0]).slice(0, 8)
  if (urls.length || /filing|10-[QK]|earnings|exchange/i.test(t)) {
    byKey.set(
      'source_notes',
      filled('source_notes', urls.length ? urls.join(' | ') : 'evidence text (see raw pack)')
    )
  } else {
    byKey.set('source_notes', missing('source_notes'))
  }

  byKey.set('graph_prior', missing('graph_prior')) // filled by resolver when graph present

  // Fundamentals
  const rev = firstMatch(t, [
    /revenue[^\n₹Rs$]{0,40}(?:₹|Rs\.?|\$)\s*([\d,.]+)\s*(crore|cr\.?|billion|bn|million|mn)?/i,
    /(?:₹|Rs\.?|\$)\s*([\d,.]+)\s*(crore|cr\.?|billion|bn)?[^\n.]{0,40}revenue/i,
    /revenue\s+(?:of|at|stood\s+at|was)\s+(?:₹|Rs\.?|INR|\$)?\s*([\d,.]+)\s*(crore|cr\.?|billion|bn|million|mn)?/i,
  ])
  if (rev) {
    byKey.set(
      'revenue',
      filled('revenue', `${rev[1]} ${rev[2] ?? ''}`.trim(), { period: inferPeriod(t.slice(Math.max(0, (rev.index ?? 0) - 40), (rev.index ?? 0) + 80)) ?? undefined })
    )
  }

  const ebitda = firstMatch(t, [
    /(?:adj(?:usted)?\.?\s+)?EBITDA[^\n₹Rs$]{0,40}(?:₹|Rs\.?|\$)\s*([\d,.]+)\s*(crore|cr\.?|billion|bn|million)?/i,
    /(?:adj(?:usted)?\.?\s+)?EBITDA\s+(?:of|at|stood\s+at|was)\s+(?:₹|Rs\.?|INR|\$)?\s*([\d,.]+)\s*(crore|cr\.?|billion|bn|million)?/i,
    /operating\s+(?:income|profit)[^\n₹Rs$]{0,40}(?:₹|Rs\.?|\$)\s*([\d,.]+)\s*(crore|cr\.?|billion|million)?/i,
  ])
  if (ebitda) {
    byKey.set(
      'ebitda_or_op',
      filled('ebitda_or_op', `${ebitda[1]} ${ebitda[2] ?? ''}`.trim(), {
        period: inferPeriod(t.slice(Math.max(0, (ebitda.index ?? 0) - 40), (ebitda.index ?? 0) + 80)) ?? undefined,
      })
    )
  }

  // Prior-period YoY comps (pack-owned margin delta — not inventable in prose)
  applyPriorPeriodCompsFromEvidence(t, byKey)

  const pat = firstMatch(t, [
    /(?:net\s+profit|PAT|net\s+income|profit\s+after\s+tax)[^\n₹Rs$]{0,40}(?:₹|Rs\.?|\$)\s*([\d,.]+)\s*(crore|cr\.?|billion|million)?/i,
    /(?:net\s+profit|PAT|net\s+income|profit\s+after\s+tax)\s+(?:of|at|stood\s+at|was)\s+(?:₹|Rs\.?|INR|\$)?\s*([\d,.]+)\s*(crore|cr\.?|billion|million)?/i,
  ])
  if (pat) {
    byKey.set(
      'pat',
      filled('pat', `${pat[1]} ${pat[2] ?? ''}`.trim(), {
        period: inferPeriod(t.slice(Math.max(0, (pat.index ?? 0) - 40), (pat.index ?? 0) + 80)) ?? undefined,
      })
    )
  }

  const ocf = firstMatch(t, [
    /(?:operating\s+cash\s+flow|OCF|cash\s+(?:from|generated\s+by|generated\s+from|used\s+in)\s+operat(?:ing|ions)(?:\s+activities)?)[^\n₹Rs$INR]{0,80}(?:₹|Rs\.?|INR|\$)?\s*([\d,.()]+)\s*(crore|cr\.?|billion|bn|million|mn)?/i,
    /(?:₹|Rs\.?|INR|\$)\s*([\d,.()]+)\s*(crore|cr\.?|billion|bn|million|mn)?[^\n.]{0,80}(?:operating\s+cash\s+flow|OCF|cash\s+from\s+operat)/i,
    /(?:free\s+cash\s+flow|FCF)[^\n₹Rs$INR]{0,80}(?:₹|Rs\.?|INR|\$)?\s*([\d,.()]+)\s*(crore|cr\.?|billion|bn|million|mn)?/i,
    /(?:₹|Rs\.?|INR|\$)\s*([\d,.()]+)\s*(crore|cr\.?|billion|bn|million|mn)?[^\n.]{0,60}(?:free\s+cash\s+flow|FCF)/i,
  ])
  const fcfOnly = firstMatch(t, [
    /(?:free\s+cash\s+flow|FCF)[^\n₹Rs$INR]{0,80}(?:₹|Rs\.?|INR|\$)?\s*([\d,.()]+)\s*(crore|cr\.?|billion|bn|million|mn)?/i,
  ])
  const ocfOnly = firstMatch(t, [
    /(?:operating\s+cash\s+flow|OCF|cash\s+(?:from|generated\s+by|generated\s+from|used\s+in)\s+operat(?:ing|ions)(?:\s+activities)?)[^\n₹Rs$INR]{0,80}(?:₹|Rs\.?|INR|\$)?\s*([\d,.()]+)\s*(crore|cr\.?|billion|bn|million|mn)?/i,
    /(?:₹|Rs\.?|INR|\$)\s*([\d,.()]+)\s*(crore|cr\.?|billion|bn|million|mn)?[^\n.]{0,80}(?:operating\s+cash\s+flow|OCF|cash\s+from\s+operat)/i,
  ])
  if (ocfOnly || fcfOnly || ocf) {
    const bits: string[] = []
    if (ocfOnly) {
      bits.push(
        `OCF ${ocfOnly[1]} ${ocfOnly[2] ?? ''}`.trim()
      )
    }
    if (fcfOnly) {
      bits.push(`FCF ${fcfOnly[1]} ${fcfOnly[2] ?? ''}`.trim())
    }
    if (bits.length === 0 && ocf) {
      bits.push(`${ocf[1]} ${ocf[2] ?? ''}`.trim())
    }
    byKey.set(
      'ocf_fcf',
      filled('ocf_fcf', bits.join(' | '), {
        period:
          inferPeriod(
            t.slice(
              Math.max(0, (ocfOnly?.index ?? ocf?.index ?? 0) - 40),
              (ocfOnly?.index ?? ocf?.index ?? 0) + 100
            )
          ) ?? undefined,
      })
    )
  } else if (
    /\b(operating\s+cash\s+flow|cash\s+from\s+operat|OCF|free\s+cash\s+flow|FCF)\b/i.test(t)
  ) {
    byKey.set(
      'ocf_fcf',
      missing(
        'ocf_fcf',
        'unclear',
        'cash-flow language present in evidence but figure parse failed — do NOT say unavailable/not disclosed'
      )
    )
  }

  const pe = firstMatch(t, [
    /(?:trailing\s+)?P\/E[^\n.]{0,20}([\d,.]+)\s*[x×]?/i,
    /([\d,.]+)\s*[x×]\s*(?:trailing\s+)?(?:P\/E|earnings)/i,
    /EV\/EBITDA[^\n.]{0,20}([\d,.]+)/i,
  ])
  const mcap = firstMatch(t, [
    /market\s+cap(?:italisation|italization)?[^\n₹Rs$]{0,40}(?:₹|Rs\.?|\$|INR)?\s*([\d,.]+)\s*(trillion|lakh\s+crore|crore|cr\.?|billion|bn|million)?/i,
    /(?:₹|Rs\.?|\$)\s*([\d,.]+)\s*(trillion|lakh\s+crore|crore|cr\.?|billion|bn)?[^\n.]{0,40}market\s+cap/i,
  ])
  if (mcap) {
    const mcapVal = `market cap ${mcap[1]} ${mcap[2] ?? ''}`.trim()
    byKey.set('market_cap', filled('market_cap', mcapVal, { source: 'market' }))
  }
  if (pe || mcap) {
    byKey.set(
      'valuation_anchor',
      filled('valuation_anchor', (pe?.[0] ?? mcap![0]).slice(0, 120), {
        source: pe ? 'evidence' : 'market',
      })
    )
  }

  // Listing / ticker from evidence
  const nse = firstMatch(t, [
    /\bNSE\s*:\s*([A-Z0-9]+)\b/i,
    /\bNSE\b[^\n]{0,20}\b([A-Z]{2,10})\b/,
  ])
  const bse = firstMatch(t, [/\bBSE\s*:\s*(\d+)\b/i])
  const nasdaq = firstMatch(t, [/\bNASDAQ\s*:\s*([A-Z]+)\b/i])
  const nyse = firstMatch(t, [/\bNYSE\s*:\s*([A-Z]+)\b/i])
  if (nse || bse || nasdaq || nyse || /\blisted\s+on\s+(?:the\s+)?(?:NSE|BSE|NASDAQ|NYSE)\b/i.test(t)) {
    const bits = [
      nse ? `NSE:${nse[1].toUpperCase()}` : null,
      bse ? `BSE:${bse[1]}` : null,
      nasdaq ? `NASDAQ:${nasdaq[1].toUpperCase()}` : null,
      nyse ? `NYSE:${nyse[1].toUpperCase()}` : null,
    ].filter(Boolean)
    byKey.set(
      'listing_status',
      filled('listing_status', bits.length ? `listed (${bits.join(' | ')})` : 'listed', {
        source: 'evidence',
      })
    )
    const tick = (nse?.[1] ?? nasdaq?.[1] ?? nyse?.[1] ?? '').toUpperCase()
    if (tick) byKey.set('ticker', filled('ticker', tick, { source: 'evidence' }))
  }

  const shares = firstMatch(t, [
    /(?:shares?\s+outstanding|equity\s+shares?\s+outstanding|diluted\s+shares)[^\n₹Rs\d]{0,40}([\d,.]+)\s*(crore|cr\.?|million|mn|billion)?/i,
    /equity\s+capital[^\n₹Rs]{0,40}(?:₹|Rs\.?)\s*([\d,.]+)\s*(crore|cr\.?)/i,
  ])
  if (shares) {
    byKey.set(
      'shares_outstanding',
      filled(
        'shares_outstanding',
        `${shares[0].slice(0, 120)}`,
        { source: 'evidence' }
      )
    )
  }

  const netDebt = firstMatch(t, [
    /net\s+debt[^\n₹Rs$]{0,40}(?:₹|Rs\.?|\$)?\s*([\d,.]+)\s*(crore|cr\.?|billion|million)?/i,
    /(?:total\s+)?borrowings?[^\n₹Rs$]{0,40}(?:₹|Rs\.?|\$)?\s*([\d,.]+)\s*(crore|cr\.?|billion|million)?/i,
  ])
  if (netDebt) {
    byKey.set('net_debt', filled('net_debt', netDebt[0].slice(0, 120), { source: 'evidence' }))
  }

  const oneOff = firstMatch(t, [
    /(?:one[\s-]?time|tax refund|impairment|unrealized)[^\n.]{0,80}/i,
  ])
  if (oneOff) byKey.set('one_offs', filled('one_offs', oneOff[0].slice(0, 200)))

  const mix = firstMatch(t, [
    /food\s+delivery[^\n.]{0,80}EBITDA/i,
    /Blinkit[^\n.]{0,80}EBITDA/i,
    /Data\s+Center[^\n.]{0,60}\d+\s*%/i,
    /segment[^\n.]{0,80}/i,
  ])
  if (mix) byKey.set('business_mix', filled('business_mix', mix[0].slice(0, 200)))

  const peers = firstMatch(t, [
    /peers?[^\n.]{0,120}/i,
    /vs\.?\s+(?:Swiggy|Amazon|Microsoft|AMD|peer)/i,
  ])
  if (peers) byKey.set('peers', filled('peers', peers[0].slice(0, 200)))

  const mgmt = firstMatch(t, [
    /management[^\n.]{0,100}(?:ROCE|guid(?:ance|ed)|target)/i,
    /(?:ROCE|ROC)\s+(?:of\s+)?[\d.]+\s*%/i,
  ])
  if (mgmt) byKey.set('management_vs_disclosure', filled('management_vs_disclosure', mgmt[0].slice(0, 200)))

  const sectorDef = firstMatch(t, [
    /(?:sector|industry)\s+(?:is|covers|includes)[^\n.]{0,120}/i,
    /quick\s*commerce[^\n.]{0,80}/i,
  ])
  if (sectorDef) byKey.set('sector_definition', filled('sector_definition', sectorDef[0].slice(0, 200)))

  const cycle = firstMatch(t, [
    /(?:cycle|demand|outlook|macro)[^\n.]{0,100}/i,
  ])
  if (cycle) byKey.set('cycle_snapshot', filled('cycle_snapshot', cycle[0].slice(0, 200)))

  // Market quote BEFORE user-stated "At ₹" so registry/evidence wins when both present
  const marketPrice = firstMatch(t, [
    /(?:share\s+price|stock\s+price|live\s+price|last\s+price|closing\s+price)[^\n₹Rs$]{0,30}(?:₹|Rs\.?|\$)\s*([\d,.]+)/i,
    /(?:₹|Rs\.?|\$)\s*([\d,.]+)[^\n.]{0,40}(?:share\s+price|on\s+(?:NSE|BSE)|last\s+close)/i,
    /\b(?:NSE|BSE|NASDAQ|NYSE)\b[^\n₹Rs$]{0,60}(?:₹|Rs\.?|\$)\s*([\d,.]+)/i,
    /(?:trades?(?:\s+at)?|trading\s+at)[^\n₹Rs$]{0,20}(?:₹|Rs\.?|\$)\s*([\d,.]+)/i,
  ])
  if (marketPrice) {
    byKey.set(
      'last_price',
      filled('last_price', marketPrice[0].slice(0, 80), {
        period: 'spot',
        source: 'market',
      })
    )
  }

  // User-stated entry if still missing
  if (!byKey.has('last_price') || byKey.get('last_price')?.status !== 'filled') {
    const userMark = extractUserStatedMark(t)
    if (userMark) {
      byKey.set(
        'last_price',
        filled('last_price', userMark, { period: 'spot', source: 'user_stated' })
      )
    }
  }

  const chg = firstMatch(t, [
    /([\-+]?\d+(?:\.\d+)?)\s*%\s*(?:today|session|day)/i,
    /(?:up|down)\s+([\d.]+)\s*%/i,
  ])
  if (chg) byKey.set('session_change', filled('session_change', chg[0].slice(0, 60)))

  const structure = firstMatch(t, [
    /(?:uptrend|downtrend|range[\s-]?bound|breakout|breakdown|consolidation)[^\n.]{0,80}/i,
  ])
  if (structure) byKey.set('structure', filled('structure', structure[0].slice(0, 120)))

  const levels = firstMatch(t, [
    /support[^\n.]{0,40}(?:₹|Rs\.?|\$)?\s*[\d,.]+/i,
    /resistance[^\n.]{0,40}(?:₹|Rs\.?|\$)?\s*[\d,.]+/i,
  ])
  if (levels) byKey.set('support_resistance', filled('support_resistance', levels[0].slice(0, 120)))

  const inval = firstMatch(t, [
    /invalidat(?:ion|es?)[^\n.]{0,80}/i,
    /stop[\s-]?(?:loss)?[^\n.]{0,40}(?:₹|Rs\.?|\$)?\s*[\d,.]+/i,
  ])
  if (inval) byKey.set('invalidation', filled('invalidation', inval[0].slice(0, 120)))

  // Verdict anchors = any filled valuation / price / ebitda
  const anchorBits = [
    byKey.get('valuation_anchor')?.value,
    byKey.get('market_cap')?.value,
    byKey.get('last_price')?.value,
    byKey.get('ebitda_or_op')?.value,
    byKey.get('pat')?.value,
  ].filter(Boolean)
  if (anchorBits.length >= 2) {
    byKey.set('verdict_anchors', filled('verdict_anchors', anchorBits.join(' | ')))
  } else if (anchorBits.length === 1) {
    byKey.set('verdict_anchors', filled('verdict_anchors', String(anchorBits[0])))
  }

  // Include valuation + P&L extras even if not in mode required list (verdict
  // mode otherwise dropped revenue/EBITDA/PAT and broke margin arithmetic).
  const optionalKeys: FinanceLiveFieldKey[] = [
    'listing_status',
    'ticker',
    'market_cap',
    'shares_outstanding',
    'net_debt',
    'last_price',
    'revenue',
    'ebitda_or_op',
    'revenue_prior',
    'ebitda_or_op_prior',
    'pat',
    'ocf_fcf',
    'period',
    'peers',
    'business_mix',
  ]
  const keys = [
    ...new Set([
      ...required,
      ...optionalKeys.filter(
        (k) => byKey.has(k) && byKey.get(k)?.status === 'filled'
      ),
    ]),
  ]
  const fields: FinanceLiveField[] = keys.map((key) => byKey.get(key) ?? missing(key))
  return { fields, entity }
}

export function gapsFromFields(fields: FinanceLiveField[]): FinanceLiveFieldKey[] {
  return fields
    .filter((f) => f.status === 'not_retrieved' || f.status === 'stale')
    .map((f) => f.key)
}

/** Apply checklist OCF / debt / listing / mcap into live fields when regex missed them. */
export function applyChecklistCashToFields(
  fields: FinanceLiveField[],
  checklist: unknown
): FinanceLiveField[] {
  return applyChecklistToLiveFields(fields, checklist)
}

/**
 * Phase G — map Tier-3 checklist rows into live pack fields (cash + valuation).
 * Never overwrites an already-filled field.
 */
export function applyChecklistToLiveFields(
  fields: FinanceLiveField[],
  checklist: unknown
): FinanceLiveField[] {
  if (!checklist || typeof checklist !== 'object') return fields
  const c = checklist as Record<string, unknown>
  let next = [...fields]

  const upsertIfEmpty = (
    key: FinanceLiveFieldKey,
    raw: unknown,
    sourceDefault: string
  ) => {
    if (!raw || typeof raw !== 'object') return
    const row = raw as Record<string, unknown>
    if (row.status !== 'found' || row.value == null || String(row.value).trim() === '') {
      return
    }
    const value = String(row.value).slice(0, 500)
    const source = String(row.source_note ?? sourceDefault)
    const existing = next.find((f) => f.key === key)
    if (existing?.status === 'filled' && existing.value?.trim()) return
    const rowFilled = filled(key, value, { source })
    if (existing) {
      next = next.map((f) => (f.key === key ? rowFilled : f))
    } else {
      next.push(rowFilled)
    }
  }

  upsertIfEmpty('ocf_fcf', c.operating_cash_flow, 'checklist')
  upsertIfEmpty('net_debt', c.debt_and_liquidity, 'checklist')
  upsertIfEmpty('listing_status', c.listing_or_exchange, 'checklist')
  upsertIfEmpty('last_price', c.share_price, 'checklist')
  upsertIfEmpty('market_cap', c.market_capitalisation, 'checklist')
  upsertIfEmpty('shares_outstanding', c.shares_outstanding, 'checklist')

  // ticker_or_company string → ticker when empty
  const tickerName =
    c.ticker_or_company != null ? String(c.ticker_or_company).trim() : ''
  if (tickerName) {
    const existing = next.find((f) => f.key === 'ticker')
    if (!(existing?.status === 'filled' && existing.value?.trim())) {
      const rowFilled = filled('ticker', tickerName.slice(0, 80), { source: 'checklist' })
      if (existing) {
        next = next.map((f) => (f.key === 'ticker' ? rowFilled : f))
      } else {
        next.push(rowFilled)
      }
    }
  }

  return next
}

export function formatStructuredFieldsBlock(fields: FinanceLiveField[]): string {
  return [
    'STRUCTURED LIVE FIELDS:',
    ...fields.map((f) => {
      const v = f.value?.trim() || '—'
      const p = f.period ? ` period=${f.period}` : ''
      return `- ${f.key}: [${f.status}] ${v}${p}`
    }),
  ].join('\n')
}
