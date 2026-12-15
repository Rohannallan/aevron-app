/**
 * Finance mode intent — priority: verdict > technical > sector > fundamental > company.
 *
 * Stance/register patterns (technical, verdict, sector, fundamental, company phrasing)
 * cannot set isFinanceDomainAsk alone — they require co-occurrence with a resolved
 * finance entity (same closest-match resolver used on the live finance path).
 * FINANCE_DOMAIN_RE (stock/ticker/named issuers/etc.) can still trigger alone —
 * except reflective/narrative mentions (built an NSE setup / skills learned), which
 * are explicitly excluded so finance buffered gates cannot rewrite unrelated prose.
 */

import type { FinanceMode, FinanceModeDetection } from './types'
import { resolveFinanceEntityClosest } from './entity-resolve'
import {
  extractNamedFinanceWatchlistEntities,
  isFinanceNamedWatchlistAsk,
} from './named-watchlist'

const VERDICT_RE =
  /\b(should i (buy|sell|hold|add|trim|exit|average down)|how long (should|can|do) i hold|how long to hold|holding period|hold for how long|what should i do|what do i do (now|with)|is it a buy|worth buying|time to (enter|exit)|overweight|underweight|position size|recommend(?:ation)?|verdict|actionable|yes or no on|hold\s+or\s+sell|sell\s+or\s+hold|buy\s+or\s+sell|sell\s+or\s+buy)\b/i

/**
 * Chart/TA register. Deliberately does NOT match bare "technical" /
 * "technical terms" — requires "technicals" or "technical analysis".
 */
const TECHNICAL_RE =
  /\b(support|resistance|breakout|breakdown|trendline|RSI|MACD|moving average|VWAP|fibonacci|candles?|chart|price action|technicals\b|technical analysis\b|TA\b|invalidation|swing trade|chart setup)\b/i

const SECTOR_RE =
  /\b(sector|industry|peer set|competitive landscape|who wins in|industry structure|vs sector|relative to peers|rotation into|quick commerce sector|banking sector|IT sector)\b/i

const FUNDAMENTAL_RE =
  /\b(fundamentals?|earnings|cash flow|FCF|OCF|valuation|P\/E|EV\/EBITDA|DCF|SOTP|multiple|ROCE|ROIC|margins?|balance sheet|capex|buyback|unit economics|cohort|same[\s-]?store|NOV|10[\s-]?Q|10[\s-]?K|filings?|earnings call)\b/i

const COMPANY_RE =
  /\b(analy[sz]e|analysis of|deep dive|thesis on|how is .+ doing|company overview)\b/i

/** Broad finance/investing ask — ticker, markets, stocks, known issuers */
const FINANCE_DOMAIN_RE =
  /\b(stock|shares?|ticker|market cap|equity|invest(?:ing|ment)?|portfolio|bull|bear|NSE|BSE|NASDAQ|NYSE|₹|crore|earnings|revenue|EBITDA|PAT|P\/E|valuation|buyback|IPO|filings?|Eternal|Blinkit|NVIDIA|Tesla|Zomato|Cleanmax|Clean\s*Max)\b/i

/** Stance / register patterns — insufficient alone without an entity. */
const STANCE_PATTERNS: Array<{ name: string; re: RegExp }> = [
  { name: 'VERDICT_RE', re: VERDICT_RE },
  { name: 'TECHNICAL_RE', re: TECHNICAL_RE },
  { name: 'SECTOR_RE', re: SECTOR_RE },
  { name: 'FUNDAMENTAL_RE', re: FUNDAMENTAL_RE },
  { name: 'COMPANY_RE', re: COMPANY_RE },
]

type PatternHit = { name: string; match: string }

function firstMatch(re: RegExp, text: string): string | null {
  const m = re.exec(text)
  return m?.[0] ?? null
}

/** True when closest-entity resolve locks (or asks to disambiguate) a real issuer. */
export function hasFinanceEntitySignal(message: string): boolean {
  const resolved = resolveFinanceEntityClosest(message)
  if (resolved.needsClarification && resolved.candidates.length > 0) return true
  return (
    resolved.aliasKey != null &&
    (resolved.confidence === 'high' || resolved.confidence === 'medium')
  )
}

/**
 * Finance-domain asks that need code / methodology / screener *implementation*
 * — not a live quote lookup, and not a request for matching ticker names.
 */
export function isFinanceCodeOrMethodologyAsk(message: string): boolean {
  // Result-list asks ("give me the list") must not be treated as code shape.
  if (isFinanceResultListAsk(message)) return false
  return /\b(?:write\s+(?:me\s+)?(?:a\s+)?(?:python|code|script|function|program|stock\s+screener|screener)|give\s+me\s+(?:the\s+)?(?:code|script|python)|python\s+(?:script|code|function|screener)|yfinance|pine\s*script|tradingview\s+script|implement\s+(?:a\s+)?(?:filter|screener|strategy)|backtest(?:ing)?|methodology|algorithm\s+for)\b/i.test(
    message
  )
}

/**
 * Thinker wants matching tickers / names now — not Python, not a methodology essay.
 * Route answer-first (with capability disclosure when no live universe is available).
 *
 * Named watchlists ("check RELIANCE/TCS/INFY") are NOT exchange-wide result-list
 * asks — they route to per-entity quote/search instead.
 */
export function isFinanceResultListAsk(message: string): boolean {
  if (isFinanceNamedWatchlistAsk(message)) return false
  if (extractNamedFinanceWatchlistEntities(message).entities.length >= 2) return false
  if (
    /\b(?:write\s+(?:me\s+)?(?:a\s+)?(?:python|code|script)|give\s+me\s+(?:the\s+)?(?:code|script|python)|yfinance|pine\s*script)\b/i.test(
      message
    )
  ) {
    return false
  }
  if (
    /\b(?:give\s+me|show\s+me|get\s+me|pull(?:\s+up)?|return)\b/i.test(message) &&
    /\b(?:the\s+list|list\s+of|which\s+stocks?|tickers?|names?|matching\s+(?:stocks?|names?|tickers?)|screener\s+results?|stocks?\s+that\s+match|stocks?\s+matching)\b/i.test(
      message
    )
  ) {
    return true
  }
  return /\b(?:which\s+stocks?|what\s+stocks?|tickers?\s+(?:that|which)|names?\s+of\s+stocks?)\b/i.test(
    message
  )
}

/**
 * Reflective / narrative mention of finance terms — NOT a live market, decision,
 * list, or code ask. Past-tense "I built an NSE trading setup" / skills-learned
 * questions must not enter the finance buffered-gate path (which can inject
 * FINANCE_PRIMARY_RETRIEVAL_FALLBACK into unrelated prose).
 */
export function isFinanceReflectiveNarrativeAsk(message: string): boolean {
  // Real finance shapes win — keep those on the finance path.
  if (isFinanceCodeOrMethodologyAsk(message)) return false
  if (isFinanceResultListAsk(message)) return false
  if (isFinanceNamedWatchlistAsk(message)) return false

  if (
    /\b(?:should\s+i\s+(?:buy|sell|hold|add|trim|exit)|buy\s+or\s+sell|sell\s+or\s+hold|what\s+(?:is|are)\s+[^.!?]{0,40}\s+(?:trading\s+at|priced?\s+at)|current\s+(?:price|quote)|last\s+price|give\s+me\s+the\s+list|which\s+stocks?|screen(?:er|ing)?|overbought|oversold|RSI|MACD|SMA|fair\s+value|stretched\s+vs|how\s+long\s+(?:should|can|do)\s+i\s+hold)\b/i.test(
      message
    )
  ) {
    return false
  }

  const skillsReflection =
    /\b(?:what\s+(?:are|were)\s+the\s+skills|skills?\s+i\s+(?:have\s+)?(?:learnt|learned|built)|what\s+(?:did|have)\s+i\s+(?:learn|learnt)|would\s+not\s+(?:have\s+)?(?:learnt|learned)|from\s+scratch|looking\s+back|reflect(?:ion|ing)?\s+on)\b/i.test(
      message
    )

  const builtWithFinanceTerms =
    /\b(?:i\s+(?:have\s+)?built|while\s+building|built\s+(?:a|an|these|all)|building\s+(?:these|all|aevron|whozin|an?))\b/i.test(
      message
    ) &&
    /\b(?:NSE|BSE|NASDAQ|NYSE|trading\s+setup|trading\s+agent|stock\s+screener|multi[\s-]?agent)\b/i.test(
      message
    )

  return skillsReflection || builtWithFinanceTerms
}

/**
 * Live quote / expanding-radius multi-pass is only for a locked issuer that
 * actually needs current market data. entity=none (or code/methodology shape)
 * must not burn search passes on phrase fragments.
 */
export function financeAskNeedsLiveLookup(message: string): boolean {
  if (isFinanceCodeOrMethodologyAsk(message)) return false
  if (!hasFinanceEntitySignal(message)) return false
  return true
}

function collectStanceHits(text: string): PatternHit[] {
  const hits: PatternHit[] = []
  for (const { name, re } of STANCE_PATTERNS) {
    const match = firstMatch(re, text)
    if (match) hits.push({ name, match })
  }
  return hits
}

function resolveMode(
  text: string,
  opts: { allowStance: boolean }
): { mode: FinanceMode; signals: string[] } {
  const signals: string[] = []
  if (opts.allowStance && VERDICT_RE.test(text)) {
    signals.push('verdict')
    return { mode: 'verdict', signals }
  }
  if (opts.allowStance && TECHNICAL_RE.test(text)) {
    signals.push('technical')
    return { mode: 'technical', signals }
  }
  if (opts.allowStance && SECTOR_RE.test(text)) {
    signals.push('sector')
    return { mode: 'sector', signals }
  }
  if (opts.allowStance && FUNDAMENTAL_RE.test(text)) {
    signals.push('fundamental')
    return { mode: 'fundamental', signals }
  }
  if (opts.allowStance && COMPANY_RE.test(text)) {
    signals.push('company')
    return { mode: 'company', signals }
  }
  signals.push('company_default')
  return { mode: 'company', signals }
}

function logFinanceModeResolution(args: {
  ask: boolean
  mode: FinanceMode
  message: string
  hits: PatternHit[]
  entityPresent: boolean
  entityAlias: string | null
  blockedStance: PatternHit[]
  source: 'detectFinanceMode' | 'financeModeForStance'
  extraSignals?: string[]
}): void {
  const snippet = args.message.replace(/\s+/g, ' ').trim().slice(0, 120)
  if (args.ask) {
    console.log(
      `[finance-mode] ask=true source=${args.source} mode=${args.mode}` +
        ` patterns=${args.hits.map((h) => h.name).join(',') || 'none'}` +
        ` matches=${JSON.stringify(args.hits.map((h) => h.match))}` +
        ` entity=${args.entityAlias ?? 'none'}` +
        ` signals=${(args.extraSignals ?? []).join(',') || 'none'}` +
        ` msg=${JSON.stringify(snippet)}`
    )
    return
  }
  if (args.blockedStance.length > 0) {
    console.log(
      `[finance-mode] ask=false source=${args.source} blocked_stance_without_entity` +
        ` patterns=${args.blockedStance.map((h) => h.name).join(',')}` +
        ` matches=${JSON.stringify(args.blockedStance.map((h) => h.match))}` +
        ` msg=${JSON.stringify(snippet)}`
    )
  }
}

export function detectFinanceMode(message: string): FinanceModeDetection {
  const text = message.trim()
  const domainMatch = firstMatch(FINANCE_DOMAIN_RE, text)
  const stanceHits = collectStanceHits(text)
  const entityPresent = hasFinanceEntitySignal(text)
  const entityAlias = entityPresent
    ? resolveFinanceEntityClosest(text).aliasKey
    : null

  // Narrative / reflective mentions of NSE/trading/etc. are not finance asks —
  // they must not enter the buffered finance gate (decision-evidence fallbacks).
  if (isFinanceReflectiveNarrativeAsk(text)) {
    console.log(
      `[finance-mode] ask=false source=detectFinanceMode reflective_narrative` +
        ` domain_match=${JSON.stringify(domainMatch)}` +
        ` msg=${JSON.stringify(text.replace(/\s+/g, ' ').trim().slice(0, 120))}`
    )
    return {
      mode: 'company',
      needsLive: false,
      forceSearch: false,
      signals: ['skip_finance:reflective_narrative'],
      isFinanceDomainAsk: false,
    }
  }

  const hits: PatternHit[] = []
  if (domainMatch) {
    hits.push({ name: 'FINANCE_DOMAIN_RE', match: domainMatch })
  }

  const blockedStance = entityPresent ? [] : stanceHits
  if (entityPresent) {
    hits.push(...stanceHits)
  }

  const isFinanceDomainAsk = hits.length > 0

  if (!isFinanceDomainAsk) {
    logFinanceModeResolution({
      ask: false,
      mode: 'company',
      message: text,
      hits: [],
      entityPresent,
      entityAlias,
      blockedStance,
      source: 'detectFinanceMode',
    })
    return {
      mode: 'company',
      needsLive: false,
      forceSearch: false,
      signals: [],
      isFinanceDomainAsk: false,
    }
  }

  // Stance may refine mode once we're already in finance via domain words,
  // even without a locked entity — it must not have set isFinance alone.
  const { mode, signals } = resolveMode(text, {
    allowStance: entityPresent || Boolean(domainMatch),
  })
  if (domainMatch && !signals.includes('domain')) {
    signals.push('domain')
  }
  if (entityPresent && entityAlias) {
    signals.push(`entity:${entityAlias}`)
  }

  const needsLive = financeAskNeedsLiveLookup(text)
  if (!needsLive) {
    signals.push(entityPresent ? 'skip_live:code_or_methodology' : 'skip_live:entity_none')
  }

  logFinanceModeResolution({
    ask: true,
    mode,
    message: text,
    hits,
    entityPresent,
    entityAlias,
    blockedStance: [],
    source: 'detectFinanceMode',
    extraSignals: signals,
  })
  console.log(
    `[finance-mode] live_lookup=${needsLive} forceSearch=${needsLive}` +
      ` entity=${entityAlias ?? 'none'}` +
      ` code_shape=${isFinanceCodeOrMethodologyAsk(text)}`
  )

  return {
    mode,
    needsLive,
    forceSearch: needsLive,
    signals,
    isFinanceDomainAsk: true,
  }
}

/**
 * Specialist finance roles no longer promote a soft message into finance mode
 * on their own — that recreated the false-positive path when the role classifier
 * misfired (e.g. "technical terms" → finance_investing → thin pack / gates).
 * When detectFinanceMode already says yes, keep its live-lookup gate (do not
 * re-force search for code/methodology or entity=none asks).
 */
export function financeModeForStance(
  message: string,
  specialistRole: string | null | undefined
): FinanceModeDetection {
  const base = detectFinanceMode(message)
  const financeStance =
    specialistRole === 'finance_investing' ||
    specialistRole === 'corporate_strategy' ||
    specialistRole === 'macro_economics' ||
    specialistRole === 'fintech' ||
    specialistRole === 'real_estate'

  if (!financeStance) return base

  if (!base.isFinanceDomainAsk) {
    console.log(
      `[finance-mode] ask=false source=financeModeForStance skipped_stance_without_ask` +
        ` role=${specialistRole ?? 'none'}` +
        ` msg=${JSON.stringify(message.replace(/\s+/g, ' ').trim().slice(0, 120))}`
    )
    return base
  }

  console.log(
    `[finance-mode] ask=true source=financeModeForStance mode=${base.mode}` +
      ` patterns=${base.signals.join(',') || 'none'}` +
      ` matches=${JSON.stringify([specialistRole ?? 'finance_stance'])}` +
      ` signals=${[...base.signals, 'finance_stance'].join(',')}` +
      ` needsLive=${base.needsLive} forceSearch=${base.forceSearch}` +
      ` msg=${JSON.stringify(message.replace(/\s+/g, ' ').trim().slice(0, 120))}`
  )
  return {
    ...base,
    signals: [...base.signals, 'finance_stance'],
  }
}

export function financeModeLabel(mode: FinanceMode): string {
  switch (mode) {
    case 'verdict':
      return 'decision / verdict'
    case 'technical':
      return 'technical analysis'
    case 'sector':
      return 'sector / industry'
    case 'fundamental':
      return 'fundamental analysis'
    default:
      return 'company analysis'
  }
}

/** Audit helper — which stance patterns fire without an entity on this text. */
export function auditStanceWithoutEntity(message: string): PatternHit[] {
  if (hasFinanceEntitySignal(message)) return []
  return collectStanceHits(message.trim())
}
