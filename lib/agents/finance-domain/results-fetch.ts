/**
 * R0/R1 — dedicated earnings / results retrieval track.
 * Quote (Yahoo / slim multi-pass) and results must not share one thin budget.
 * Thin search ⇒ typed RESULTS MISS — never "not filed / not public".
 */

import type { SearchResult } from '@/app/agents/explorer-types'
import type { FinanceMode } from './types'
import type { FinanceLivePack } from './types'
import {
  resolveFinanceEntity,
  financeEntityIsLocked,
  messageHasForwardTargetOnlyFy,
  messageNeedsValuationSearch,
  type ResolvedFinanceEntity,
} from './multi-pass-search'

/** Own budget — independent of FINANCE_MULTI_PASS_*. */
export const FINANCE_RESULTS_MULTI_PASS_MAX = 7
export const FINANCE_RESULTS_MULTI_PASS_RESULTS_PER = 6
export const FINANCE_RESULTS_MULTI_PASS_TIMEOUT_MS = 75_000
export const FINANCE_RESULTS_MULTI_PASS_ADAPTIVE_RESERVE_MS = 20_000

const PRESS_OUTLETS =
  'Economic Times OR PTI OR "Business Line" OR Reuters OR Bloomberg OR "CNBC" OR "Mint" OR "Business Standard"'
const IR_CUES =
  'investor presentation OR "press release" OR "financial results" OR "unaudited results" OR IR PDF OR "quarterly results"'

function indiaFyShortLabel(now = new Date()): string {
  const y = now.getFullYear()
  const m = now.getMonth()
  const fyEndYear = m >= 3 ? y + 1 : y
  return String(fyEndYear).slice(-2)
}

function calendarYear(now = new Date()): number {
  return now.getFullYear()
}

/** FY / quarter hints for results search (ignores forward-target-only FY). */
export function extractResultsPeriodHints(message: string): string[] {
  const hints: string[] = []
  const qfy = message.match(/\bQ([1-4])\s*FY?\s*(\d{2,4})\b/i)
  if (qfy) {
    const fy = qfy[2].length === 4 ? qfy[2].slice(-2) : qfy[2]
    hints.push(`Q${qfy[1]} FY${fy}`)
  }
  const bareQ = message.match(/\bQ([1-4])\b/i)
  if (bareQ && !qfy) {
    hints.push(`Q${bareQ[1]} FY${indiaFyShortLabel()}`, `Q${bareQ[1]} ${calendarYear()}`)
  }
  const fyOnly = message.match(/\bFY\s*(\d{2,4})\b/i)
  if (fyOnly && !qfy && !messageHasForwardTargetOnlyFy(message)) {
    hints.push(`FY${fyOnly[1].slice(-2)}`)
  }
  if (
    /\b(latest|recent|this quarter|last quarter|quarterly|earnings|results)\b/i.test(message) &&
    hints.length === 0
  ) {
    hints.push('latest quarterly results', `Q1 FY${indiaFyShortLabel()}`)
  }
  // Valuation / hold-sell on a company without an explicit period → still need latest P&L
  if (hints.length === 0) {
    hints.push(`Q1 FY${indiaFyShortLabel()}`, 'latest quarterly results')
  }
  return hints
}

function messageHasCompanyEntity(
  message: string,
  priorEntityHint?: string | null
): boolean {
  const entity = resolveFinanceEntity(message, { priorEntityHint })
  return financeEntityIsLocked(entity)
}

/**
 * True when the ask needs period-tagged revenue/EBITDA/PAT (not quote-only).
 * Concept asks ("what is EBITDA?") do NOT qualify — need a company or explicit results period.
 */
export function messageNeedsResultsSearch(
  message: string,
  opts?: { priorEntityHint?: string | null }
): boolean {
  // Explicit reporting-period / earnings ask
  if (
    /\b(Q[1-4]\s*FY?\s*\d{0,4}|quarterly\s+results|earnings\s+release|financial\s+results|latest\s+(?:quarterly\s+)?results|P&L)\b/i.test(
      message
    )
  ) {
    return true
  }
  // Valuation / hold-sell / company analysis — only when a company is in play
  // (session priorEntityHint locks follow-ups like "Should I hold or sell?")
  if (
    messageNeedsValuationSearch(message) ||
    /\b(should\s+i\s+(buy|add|sell|hold)|hold\s+or\s+sell|sell\s+or\s+hold|buy\s+or\s+sell|analyse|analyze|company\s+review)\b/i.test(
      message
    )
  ) {
    return messageHasCompanyEntity(message, opts?.priorEntityHint)
  }
  // Named company + results language (revenue/EBITDA/PAT) without valuation cue
  if (
    messageHasCompanyEntity(message, opts?.priorEntityHint) &&
    /\b(revenue|EBITDA|PAT|profit\s+after\s+tax|net\s+profit|earnings)\b/i.test(message)
  ) {
    return true
  }
  return false
}

function dedupeQueries(passes: string[], cap: number): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const q of passes) {
    const norm = q.toLowerCase().replace(/\s+/g, ' ').trim()
    if (!norm || seen.has(norm)) continue
    seen.add(norm)
    out.push(q.slice(0, 200))
    if (out.length >= cap) break
  }
  return out
}

/** Earnings-only query radius — no share-price / market-cap hunting. */
export function buildFinanceResultsQueryPasses(message: string): string[] {
  const period = extractResultsPeriodHints(message)
  const periodStr = period[0] ?? 'latest quarterly results'
  const year = calendarYear()
  const entity = resolveFinanceEntity(message)
  const { legal, expansions, primary, listing } = entity
  const alt = expansions[1] ?? primary
  const ticker =
    listing.ticker || listing.nse || listing.nasdaq || listing.nyse || null

  const passes: string[] = [
    `"${legal}" ${periodStr} revenue EBITDA PAT profit results`,
    // IR decks first-class — tables live here, not only in Magenta headlines
    `"${legal}" ${periodStr} ${IR_CUES}`,
    `"${legal}" ${periodStr} ("investor presentation" OR "earnings presentation" OR "results presentation" OR "shareholder information")`,
    // Explicit PDF discovery — Magenta often ranks HTML news above decks
    `"${legal}" ${periodStr} filetype:pdf (presentation OR results OR investor OR quarterly)`,
    `"${legal}" ${periodStr} (site:bseindia.com OR site:nseindia.com) (results OR presentation OR PDF)`,
    `"${legal}" ${periodStr} (${PRESS_OUTLETS})`,
    ticker
      ? `${ticker} ${periodStr} quarterly results revenue OR EBITDA OR PAT`
      : `"${alt}" ${periodStr} quarterly results revenue OR EBITDA OR PAT`,
    `"${legal}" OR "${alt}" ${periodStr} (CNBC OR PTI OR "Business Line" OR "Economic Times") crore`,
    `${expansions.slice(0, 3).map((e) => `"${e}"`).join(' OR ')} ${periodStr} unaudited consolidated results ${year}`,
    `"${legal}" ${periodStr} "profit after tax" OR PAT OR "net profit" OR "adjusted EBITDA"`,
    `"${legal}" ${periodStr} "non-controlling" OR "attributable to owners" OR "net debt" OR "Power Sales"`,
  ]
  return dedupeQueries(passes, FINANCE_RESULTS_MULTI_PASS_MAX)
}

export function buildFinanceResultsAdaptivePasses(
  message: string,
  priorEvidence: string
): string[] {
  const entity = resolveFinanceEntity(message)
  const { legal, expansions } = entity
  const periodStr = extractResultsPeriodHints(message)[0] ?? `Q1 FY${indiaFyShortLabel()}`
  const passes: string[] = []
  for (const exp of expansions.slice(0, 3)) {
    passes.push(`"${exp}" ${periodStr} revenue crore EBITDA`)
  }
  passes.push(`"${legal}" ${periodStr} CNBC OR PTI OR Reuters results`)
  passes.push(`"${legal}" earnings release OR "investor update" PDF ${periodStr}`)
  passes.push(`"${legal}" ${periodStr} filetype:pdf presentation OR results`)
  if (/nasdaq|nyse|\bCLNE\b/i.test(priorEvidence) && !/₹|crore|enviro/i.test(priorEvidence)) {
    passes.push(`"${legal}" India ${periodStr} Economic Times OR PTI revenue`)
  }
  passes.push(`${message.trim().slice(0, 90)} quarterly results press`)
  return dedupeQueries(passes, 5)
}

/** Period-tagged P&L cues in evidence (revenue + earnings figure). */
export function financeEvidenceHasResultsCue(evidence: string): boolean {
  const t = evidence.replace(/^.*RESULTS MISS \(typed\).*$/gim, '').trim()
  if (!t || t.length < 40) return false
  const hasRevenue = /\brevenue\b/i.test(t)
  const hasEarn =
    /\b(EBITDA|PAT|net\s+profit|profit\s+after\s+tax|operating\s+profit)\b/i.test(t)
  const hasFigure =
    /(?:₹|Rs\.?|INR|\$)\s*[\d,.]+/i.test(t) ||
    /\b[\d,.]+\s*(crore|cr\.?|billion|million)\b/i.test(t)
  return hasRevenue && hasEarn && hasFigure
}

/** Pack has filled revenue + (EBITDA or PAT). */
export function financePackHasResultsFigures(
  pack: FinanceLivePack | null | undefined
): boolean {
  if (!pack) return false
  const rev = pack.fields.find((f) => f.key === 'revenue')
  const ebitda = pack.fields.find((f) => f.key === 'ebitda_or_op')
  const pat = pack.fields.find((f) => f.key === 'pat')
  const revOk = rev?.status === 'filled' && Boolean(rev.value?.trim())
  const earnOk =
    (ebitda?.status === 'filled' && Boolean(ebitda.value?.trim())) ||
    (pat?.status === 'filled' && Boolean(pat.value?.trim()))
  return Boolean(revOk && earnOk)
}

export function formatFinanceResultsMissNote(entity: ResolvedFinanceEntity): string {
  const period =
    extractResultsPeriodHints(`${entity.legal} latest quarterly results`)[0] ??
    'latest quarterly results'
  return `RESULTS MISS (typed): ${entity.legal} period-tagged revenue/EBITDA/PAT for ${period} not_retrieved after dedicated results search — retrieval gap only; never infer that filings are unpublished from a thin pack.`
}

const RESULTS_SONNET_MODEL = 'claude-sonnet-4-5-20250929'
const RESULTS_HAIKU_MODEL = 'claude-haiku-4-5-20251001'

/**
 * PR2 — Haiku by default for results multi-pass (cost/latency).
 * Sonnet only via escalate path or FINANCE_RESULTS_SEARCH_MODEL=sonnet.
 * Quote track / classifiers stay on Haiku via executeSearch default.
 */
export function resolveResultsSearchModel(): string {
  const raw = process.env.FINANCE_RESULTS_SEARCH_MODEL?.trim()
  if (!raw) return RESULTS_HAIKU_MODEL
  const lower = raw.toLowerCase()
  if (lower === 'haiku') return RESULTS_HAIKU_MODEL
  if (lower === 'sonnet') return RESULTS_SONNET_MODEL
  if (lower.startsWith('claude-')) return raw
  return RESULTS_HAIKU_MODEL
}

/** Force Sonnet for escalation passes (ignores env default). */
export function resolveResultsEscalateModel(): string {
  return RESULTS_SONNET_MODEL
}

/**
 * Escalate to Sonnet only when Haiku track is still thin and the ask needs
 * decision/valuation depth — not on every finance capture.
 */
export function shouldEscalateResultsSearch(message: string, resultsMiss: boolean): boolean {
  if (!resultsMiss) return false
  if (process.env.FINANCE_RESULTS_ESCALATE === '0') return false
  return (
    messageNeedsValuationSearch(message) ||
    /\b(should\s+i\s+(buy|sell|hold)|buy\s+or\s+sell|verdict|recommend|operating\s+margin|ebitda|pat|fcf|guidance)\b/i.test(
      message
    )
  )
}

/**
 * Attach RESULTS MISS note when results ask still lacks pack P&L after resolve.
 */
export function attachFinanceResultsMissNote(
  pack: FinanceLivePack,
  message: string
): FinanceLivePack {
  if (!messageNeedsResultsSearch(message)) return pack
  if (financePackHasResultsFigures(pack)) return pack
  if (pack.source_notes.some((n) => n.includes('RESULTS MISS (typed)'))) return pack
  if ((pack.raw_evidence ?? '').includes('RESULTS MISS (typed)')) {
    const note =
      pack.raw_evidence!
        .split('\n')
        .find((l) => l.includes('RESULTS MISS (typed)')) ?? formatFinanceResultsMissNote(resolveFinanceEntity(message))
    return { ...pack, source_notes: [...pack.source_notes, note].slice(-6) }
  }
  const note = formatFinanceResultsMissNote(resolveFinanceEntity(message))
  return { ...pack, source_notes: [...pack.source_notes, note].slice(-6) }
}

export function formatFinanceResultsEvidenceBlock(input: {
  evidence: string
  queries: string[]
  passes_run: number
}): string {
  const body = input.evidence.trim()
  if (!body) return ''
  return `RESULTS-TRACK FINANCE SEARCH (${input.passes_run} passes)
Queries: ${input.queries.join(' | ')}

${body}`
}
