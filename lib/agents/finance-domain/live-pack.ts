/**
 * Shared finance live evidence pack — staleness + reuse across agents.
 */

import type { FinanceLivePack, FinanceMode, FinanceFact, FinanceCalcResult } from './types'
import { requiredLiveFieldsForMode } from './live-fields'
import { formatFinanceFactsBlock } from './fact-extract'
import { formatFinanceCalcLedgerBlock } from './calc-service'
import {
  financeEvidenceIsWrongEntity,
  messageNeedsValuationSearch,
  financeEvidenceHasQuoteCue,
  resolveFinanceEntity,
} from './multi-pass-search'

const QUOTE_STALE_MS = 45 * 60 * 1000
const FILING_STALE_MS = 24 * 60 * 60 * 1000

/** Generic corp tokens that collide across unrelated names (Clean Energy ≠ Clean Max Enviro). */
const ENTITY_TOKEN_STOP = new Set([
  'energy',
  'solutions',
  'limited',
  'company',
  'technologies',
  'technology',
  'group',
  'holdings',
  'industries',
  'international',
  'corp',
  'corporation',
  'inc',
  'ltd',
  'private',
  'public',
])

/** Token overlap between ask entity and pack entity / evidence (wrong-entity → not fresh). */
export function financePackEntityMatchesAsk(
  message: string,
  pack: FinanceLivePack | null | undefined
): boolean {
  if (!pack) return false
  const ask = resolveFinanceEntity(message, { priorEntityHint: pack.entity })
  const packBlob = `${pack.entity ?? ''} ${pack.raw_evidence.slice(0, 800)}`

  // Known ticker collisions (CLNE vs Cleanmax) — never reuse wrong pack
  if (financeEvidenceIsWrongEntity(message, packBlob)) return false

  // Follow-up with no company name ("Should I hold?") — reuse session pack entity
  const bare = resolveFinanceEntity(message)
  if (
    (bare.legal === 'unknown' || bare.legal.split(/\s+/).length <= 1) &&
    pack.entity?.trim()
  ) {
    return true
  }

  if (ask.mustCue.test(packBlob)) return true

  const askTokens = ask.legal
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 3 && !ENTITY_TOKEN_STOP.has(t))
  if (askTokens.length === 0) return Boolean(pack.entity?.trim())
  const blob = packBlob.toLowerCase()
  const hits = askTokens.filter((t) => blob.includes(t)).length
  // Require distinctive overlap so shared words like "Energy" cannot bridge wrong entities
  return hits >= Math.min(2, Math.ceil(askTokens.length / 2))
}

export function isFinanceLivePackFresh(
  pack: FinanceLivePack | null | undefined,
  mode: FinanceMode,
  options?: { forceRefresh?: boolean; message?: string }
): boolean {
  if (options?.forceRefresh) return false
  if (!pack?.as_of || !pack.raw_evidence?.trim()) return false

  if (options?.message && !financePackEntityMatchesAsk(options.message, pack)) {
    return false
  }

  // Thin results pack with required P&L gaps + results ask → not fresh
  if (
    options?.message &&
    /\b(results?|financials?|q[1-4]|fy\s*\d|earnings|revenue|pat|ocf|cash\s+flow)\b/i.test(
      options.message
    ) &&
    pack.gaps.some((g) =>
      ['revenue', 'pat', 'ebitda_or_op', 'ocf_fcf'].includes(g)
    )
  ) {
    return false
  }

  // Valuation ask without exchange quote / listing cue in pack → force re-search
  if (
    options?.message &&
    messageNeedsValuationSearch(options.message)
  ) {
    if (!financeEvidenceHasQuoteCue(pack.raw_evidence)) {
      return false
    }
    // Unknown listing + no listing/ticker/mcap fields → still not enough for valuation
    const listing = pack.fields.find((f) => f.key === 'listing_status')
    const ticker = pack.fields.find((f) => f.key === 'ticker')
    const mcap = pack.fields.find((f) => f.key === 'market_cap')
    const listingFilled = listing?.status === 'filled' && Boolean(listing.value?.trim())
    const tickerFilled = ticker?.status === 'filled' && Boolean(ticker.value?.trim())
    const mcapFilled = mcap?.status === 'filled' && Boolean(mcap.value?.trim())
    const registryListed =
      resolveFinanceEntity(options.message).listing.status === 'listed'
    if (!registryListed && !listingFilled && !tickerFilled && !mcapFilled) {
      return false
    }
  }

  if (pack.mode !== mode && mode === 'verdict') {
    if (!pack.raw_evidence.trim()) return false
  } else if (pack.mode !== mode && mode !== 'verdict') {
    if (mode === 'technical' && pack.mode !== 'technical') return false
  }

  const age = Date.now() - Date.parse(pack.as_of)
  if (!Number.isFinite(age) || age < 0) return false

  if (mode === 'technical') return age < QUOTE_STALE_MS
  return age < FILING_STALE_MS
}

export function shouldForceFinanceRefresh(message: string): boolean {
  return /\b(latest|update|refresh|right now|live|just now|today'?s (price|print|numbers?)|q[1-4]\b|fy\s*\d{2,4}|results?|financials?|operating\s+cash|cash\s+flow|ocf|fcf|earnings\s+release|share\s+price|market\s+cap|valuation|stretched|fair\s+value|multiple|EV\/EBITDA)\b/i.test(
    message
  )
}

export function buildFinanceLivePackStub(input: {
  mode: FinanceMode
  entity?: string | null
  rawEvidence: string
  searchQueries?: string[]
  sourceNotes?: string[]
}): FinanceLivePack {
  const required = requiredLiveFieldsForMode(input.mode)
  const hasEvidence = Boolean(input.rawEvidence.trim())
  return {
    mode: input.mode,
    entity: input.entity ?? null,
    as_of: new Date().toISOString(),
    source_notes: input.sourceNotes ?? [],
    fields: required.map((key) => ({
      key,
      status: hasEvidence ? ('filled' as const) : ('not_retrieved' as const),
      value: key === 'as_of' ? new Date().toISOString() : null,
    })),
    raw_evidence: input.rawEvidence.slice(0, 12000),
    search_queries: input.searchQueries ?? [],
    gaps: hasEvidence ? [] : required.filter((k) => k !== 'as_of' && k !== 'graph_prior'),
  }
}

export function formatFinanceLivePackBlock(pack: FinanceLivePack): string {
  const gapLine =
    pack.gaps.length > 0
      ? `GAPS (do not invent from memory; not_retrieved ≠ not_disclosed — check raw evidence / checklist before saying unavailable): ${pack.gaps.join(', ')}`
      : 'GAPS: none marked'
  const factBlock =
    pack.facts && pack.facts.length > 0 ? formatFinanceFactsBlock(pack.facts) : null
  const calcBlock =
    pack.calcs && pack.calcs.length > 0
      ? formatFinanceCalcLedgerBlock(pack.calcs)
      : null
  return [
    'FINANCE LIVE EVIDENCE PACK (authoritative for figures this turn — prefer over memory)',
    `mode=${pack.mode} | entity=${pack.entity ?? 'unknown'} | as_of=${pack.as_of}`,
    gapLine,
    pack.source_notes.length ? `sources: ${pack.source_notes.slice(0, 8).join(' | ')}` : null,
    factBlock,
    calcBlock,
    '',
    pack.raw_evidence.trim() || '(empty — fail closed; do not invent live prices or filings)',
  ]
    .filter(Boolean)
    .join('\n')
}

export function parseFinanceLivePack(raw: unknown): FinanceLivePack | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (typeof o.as_of !== 'string' || typeof o.raw_evidence !== 'string') return null
  const mode = o.mode as FinanceMode
  if (!['fundamental', 'company', 'sector', 'technical', 'verdict'].includes(mode)) return null
  return {
    mode,
    entity: o.entity != null ? String(o.entity) : null,
    as_of: o.as_of,
    source_notes: Array.isArray(o.source_notes) ? o.source_notes.map(String) : [],
    fields: Array.isArray(o.fields) ? (o.fields as FinanceLivePack['fields']) : [],
    raw_evidence: o.raw_evidence,
    search_queries: Array.isArray(o.search_queries) ? o.search_queries.map(String) : [],
    gaps: Array.isArray(o.gaps) ? (o.gaps as FinanceLivePack['gaps']) : [],
    facts: Array.isArray(o.facts) ? (o.facts as FinanceFact[]) : undefined,
    calcs: Array.isArray(o.calcs) ? (o.calcs as FinanceCalcResult[]) : undefined,
    primary_authority_state:
      typeof o.primary_authority_state === 'string'
        ? (o.primary_authority_state as FinanceLivePack['primary_authority_state'])
        : undefined,
    retrieval_trace_id:
      typeof o.retrieval_trace_id === 'string' ? o.retrieval_trace_id : null,
  }
}
