/**
 * Shared finance live pack lifecycle — one resolve path for Explorer + all agents.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import type { FinanceLivePack, FinanceMode } from './types'
import {
  formatFinanceLivePackBlock,
  isFinanceLivePackFresh,
  parseFinanceLivePack,
  shouldForceFinanceRefresh,
} from './live-pack'
import { extractFinanceLiveFields, gapsFromFields, formatStructuredFieldsBlock, applyChecklistToLiveFields, applyUserStatedPriceToFields } from './extract-live-fields'
import { extractFinanceFacts } from './fact-extract'
import { attachFinanceFactsToPack } from './fact-project'
import { attachFinanceCalcsToPack } from './calc-service'
import { runFinanceCompletenessPass } from './completeness-pass'
import { requiredLiveFieldsForMode } from './live-fields'
import {
  applyListingRegistryToFields,
  reconcileListingWithEvidence,
} from './listing-registry'
import {
  messageNeedsValuationSearch,
  resolveFinanceEntity,
  financeEvidenceHasQuoteCue,
  formatFinanceSearchMissNote,
} from './multi-pass-search'
import { enrichPackWithQuoteVendor } from './quote-vendor'
import { attachFinanceResultsMissNote } from './results-fetch'
import type { FinanceRetrievalDiagnostics } from './retrieval-diagnostics'

export type ResolveFinanceLivePackInput = {
  supabase: SupabaseClient
  ideaId?: string | null
  /** Session-cached pack (Explorer) */
  sessionPack?: FinanceLivePack | null
  mode: FinanceMode
  messageOrCapture: string
  /** Fresh evidence from this turn's search / Tier-3 */
  freshEvidence?: string | null
  searchQueries?: string[]
  graphPriorSnippet?: string | null
  forceRefresh?: boolean
  /** Persist to ideas.finance_live_pack when ideaId set */
  persist?: boolean
  /** Tier-3 finance checklist — reconcile OCF into live pack */
  financeChecklist?: unknown
  retrievalDiagnostics?: FinanceRetrievalDiagnostics | null
  retrievalTraceId?: string | null
}

export type ResolveFinanceLivePackResult = {
  pack: FinanceLivePack
  reused: boolean
  block: string
}

async function loadIdeaFinanceLivePack(
  supabase: SupabaseClient,
  ideaId: string
): Promise<FinanceLivePack | null> {
  const { data } = await supabase
    .from('ideas')
    .select('finance_live_pack')
    .eq('id', ideaId)
    .maybeSingle()
  return parseFinanceLivePack(data?.finance_live_pack)
}

async function loadLatestProgressionPack(
  supabase: SupabaseClient,
  ideaId: string
): Promise<FinanceLivePack | null> {
  const { data } = await supabase
    .from('idea_progressions')
    .select('input_context')
    .eq('idea_id', ideaId)
    .order('created_at', { ascending: false })
    .limit(8)

  for (const row of data ?? []) {
    const ctx = row.input_context as Record<string, unknown> | null
    const pack = parseFinanceLivePack(ctx?.finance_live_pack)
    if (pack) return pack
  }
  return null
}

export async function persistFinanceLivePack(
  supabase: SupabaseClient,
  ideaId: string,
  pack: FinanceLivePack
): Promise<void> {
  const { error } = await supabase
    .from('ideas')
    .update({ finance_live_pack: pack, updated_at: new Date().toISOString() })
    .eq('id', ideaId)
  if (error) {
    console.error('[finance-live-pack] persist failed idea=%s: %s', ideaId, error.message)
  }
}

/** Cap for pack evidence — enough for HTML + PDF IR table dumps after deepen. */
export const FINANCE_LIVE_PACK_EVIDENCE_MAX_CHARS = 48_000

/** Evidence after page/PDF deepen must force Stage A+B re-extract (never reuse thin cache). */
export function financeEvidenceHasDeepenBlocks(evidence: string | null | undefined): boolean {
  const t = evidence ?? ''
  return /PAGE FETCH\s*\(/i.test(t) || /PDF IR\s*\(/i.test(t)
}

function enrichPackFromEvidence(
  mode: FinanceMode,
  evidence: string,
  searchQueries: string[],
  graphPriorSnippet?: string | null,
  entityHint?: string | null,
  financeChecklist?: unknown,
  messageOrCapture?: string,
  priorSourceNotes?: string[]
): FinanceLivePack {
  const message = messageOrCapture ?? ''
  const valuationAsk = messageNeedsValuationSearch(message)
  const entityResolved = message ? resolveFinanceEntity(message) : null
  // Include the ask so user-stated marks ("At ₹1,350") extract even when search is thin
  const extractBlob = [message.trim(), evidence].filter(Boolean).join('\n\n')
  const extracted = extractFinanceLiveFields(extractBlob, mode, {
    entityHint: entityHint ?? entityResolved?.legal ?? null,
    valuationAsk,
  })
  let { fields } = extracted
  const { entity } = extracted
  fields = applyChecklistToLiveFields(fields, financeChecklist)
  if (entityResolved) {
    const listing = evidence.trim()
      ? reconcileListingWithEvidence(entityResolved.listing, evidence)
      : entityResolved.listing
    fields = applyListingRegistryToFields(fields, listing)
  }
  fields = applyUserStatedPriceToFields(fields, message)
  if (graphPriorSnippet?.trim()) {
    const idx = fields.findIndex((f) => f.key === 'graph_prior')
    const gp = {
      key: 'graph_prior' as const,
      status: 'filled' as const,
      value: graphPriorSnippet.slice(0, 800),
      period: null,
      source: 'graph',
    }
    if (idx >= 0) fields[idx] = gp
    else fields.push(gp)
  }

  const gaps = gapsFromFields(fields).filter((k) => k !== 'graph_prior' || !graphPriorSnippet?.trim())
  const notes: string[] = []
  if (priorSourceNotes?.length) notes.push(...priorSourceNotes)
  if (fields.find((f) => f.key === 'source_notes')?.value) {
    notes.push(String(fields.find((f) => f.key === 'source_notes')?.value))
  }
  if (financeEvidenceHasDeepenBlocks(evidence)) {
    notes.push('RE-RESOLVE: Stage A+B rebuilt after page/PDF deepen')
  }

  let pack: FinanceLivePack = {
    mode,
    entity: entity ?? entityResolved?.legal ?? null,
    as_of: new Date().toISOString(),
    source_notes: notes.slice(-8),
    fields,
    raw_evidence: evidence.slice(0, FINANCE_LIVE_PACK_EVIDENCE_MAX_CHARS),
    search_queries: searchQueries,
    gaps,
  }

  // OS-1 Stage A: structured facts + reproject P&L / NCD status onto pack fields
  const facts = extractFinanceFacts(extractBlob, {
    entity: pack.entity,
    message,
  })
  if (facts.length) {
    pack = attachFinanceFactsToPack(pack, facts, mode)
  }
  // OS-1 Stage B: formula ledger from projected fields + facts
  pack = attachFinanceCalcsToPack(pack)
  // OS-4 completeness: recover ocf/segment/P&L from evidence before typed miss
  pack = runFinanceCompletenessPass(pack, { message, mode }).pack
  return pack
}

/**
 * Explicit Stage A+B rebuild after search deepen (HTML and/or PDF IR).
 * Prefer this over reusing a headline-only cache once page text lands.
 */
export function reResolveFinanceLivePackFromEvidence(input: {
  mode: FinanceMode
  message: string
  evidence: string
  searchQueries?: string[]
  graphPriorSnippet?: string | null
  financeChecklist?: unknown
  previous?: FinanceLivePack | null
}): FinanceLivePack {
  const prior = input.previous ?? null
  return enrichPackFromEvidence(
    input.mode,
    input.evidence,
    input.searchQueries ?? prior?.search_queries ?? [],
    input.graphPriorSnippet,
    prior?.entity ?? null,
    input.financeChecklist,
    input.message,
    prior?.source_notes
  )
}

/**
 * Fix-4 pack invariant: registry listed ⇒ listing_status is never
 * not_retrieved / absent in pack fields after resolve. Repairs by force-filling
 * from the registry (log warn + fix — never throws in prod).
 */
export function assertFinancePackListingInvariant(
  pack: FinanceLivePack,
  message: string
): FinanceLivePack {
  const entity = resolveFinanceEntity(message)
  const listing = pack.raw_evidence?.trim()
    ? reconcileListingWithEvidence(entity.listing, pack.raw_evidence)
    : entity.listing
  if (listing.status !== 'listed') return pack

  const field = pack.fields.find((f) => f.key === 'listing_status')
  const healthy =
    field?.status === 'filled' &&
    Boolean(field.value?.trim()) &&
    !/not_retrieved/i.test(String(field.value))
  if (healthy) return pack

  console.warn(
    `[finance-live-pack] listing invariant repair: registry listed but listing_status=${field?.status ?? 'absent'} — force-filling from registry (entity=${entity.legal})`
  )
  let fields = pack.fields
  if (field && field.status === 'filled') {
    // Filled-but-broken value (e.g. literal "not_retrieved") — clear so the
    // registry upsert can replace it.
    fields = fields.map((f) =>
      f.key === 'listing_status' ? { ...f, status: 'not_retrieved' as const, value: null } : f
    )
  }
  fields = applyListingRegistryToFields(fields, listing)
  return { ...pack, fields, gaps: gapsFromFields(fields) }
}

/**
 * Fix-4 typed search-miss state on the pack: registry-listed entity whose
 * independent quote is still missing after search/vendor gets a SEARCH MISS
 * source note — listing stays listed, quote is not_retrieved, never "no market".
 */
export function attachFinanceSearchMissNote(
  pack: FinanceLivePack,
  message: string
): FinanceLivePack {
  const entity = resolveFinanceEntity(message)
  const listing = pack.raw_evidence?.trim()
    ? reconcileListingWithEvidence(entity.listing, pack.raw_evidence)
    : entity.listing
  if (listing.status !== 'listed') return pack

  const lastPrice = pack.fields.find((f) => f.key === 'last_price')
  const quoteFilled =
    lastPrice?.status === 'filled' &&
    lastPrice.source === 'market' &&
    Boolean(lastPrice.value?.trim())
  if (quoteFilled) return pack

  const evidence = pack.raw_evidence ?? ''
  const thinQuotePath =
    !evidence.trim() ||
    (messageNeedsValuationSearch(message) && !financeEvidenceHasQuoteCue(evidence))
  if (!thinQuotePath) return pack

  if (pack.source_notes.some((n) => n.includes('SEARCH MISS (typed)'))) return pack
  const note = formatFinanceSearchMissNote({ ...entity, listing })
  return { ...pack, source_notes: [...pack.source_notes, note].slice(-6) }
}

/**
 * Resolve finance live pack: reuse fresh cache, else build from fresh evidence.
 * Does not itself call web_search — caller supplies freshEvidence when a fetch ran.
 */
export async function resolveFinanceLivePack(
  input: ResolveFinanceLivePackInput
): Promise<ResolveFinanceLivePackResult> {
  const force =
    input.forceRefresh === true || shouldForceFinanceRefresh(input.messageOrCapture)

  let cached: FinanceLivePack | null = parseFinanceLivePack(input.sessionPack) 
  if (!cached && input.ideaId) {
    cached =
      (await loadIdeaFinanceLivePack(input.supabase, input.ideaId)) ??
      (await loadLatestProgressionPack(input.supabase, input.ideaId))
  }

  const freshEvidence = (input.freshEvidence ?? '').trim()
  // Always re-run Stage A+B when this turn deepened IR/HTML/PDF into evidence.
  const deepenForcesRebuild =
    financeEvidenceHasDeepenBlocks(freshEvidence) ||
    (freshEvidence.length > 0 &&
      cached?.raw_evidence != null &&
      freshEvidence.length > cached.raw_evidence.length + 400 &&
      !cached.raw_evidence.includes(freshEvidence.slice(0, 200)))

  const freshOk =
    !force &&
    !deepenForcesRebuild &&
    isFinanceLivePackFresh(cached, input.mode, {
      forceRefresh: force,
      message: input.messageOrCapture,
    }) &&
    Boolean(cached?.raw_evidence?.trim())

  if (freshOk && cached) {
    const ent = resolveFinanceEntity(input.messageOrCapture)
    const listing = reconcileListingWithEvidence(ent.listing, cached.raw_evidence)
    let fields = applyListingRegistryToFields(cached.fields, listing)
    fields = applyUserStatedPriceToFields(fields, input.messageOrCapture)
    fields = applyChecklistToLiveFields(fields, input.financeChecklist)
    // Re-mark graph prior if provided
    if (input.graphPriorSnippet?.trim()) {
      fields = [...fields]
      const idx = fields.findIndex((f) => f.key === 'graph_prior')
      const gp = {
        key: 'graph_prior' as const,
        status: 'filled' as const,
        value: input.graphPriorSnippet.slice(0, 800),
        period: null,
        source: 'graph',
      }
      if (idx >= 0) fields[idx] = gp
      else fields.push(gp)
    }
    cached = { ...cached, fields, gaps: gapsFromFields(fields) }
    // Fix-3: real quote path for listed tickers — vendor fill (or no-op on fail)
    cached = (await enrichPackWithQuoteVendor(cached, input.messageOrCapture)).pack
    // Fix-4: registry listed ⇒ listing_status never not_retrieved; thin quote
    // path carries a typed SEARCH MISS note instead of silence.
    cached = assertFinancePackListingInvariant(cached, input.messageOrCapture)
    cached = attachFinanceSearchMissNote(cached, input.messageOrCapture)
    cached = attachFinanceResultsMissNote(cached, input.messageOrCapture)
    return {
      pack: cached,
      reused: true,
      block: [
        formatFinanceLivePackBlock(cached),
        formatStructuredFieldsBlock(cached.fields),
      ].join('\n\n'),
    }
  }

  const evidence = freshEvidence
  let pack: FinanceLivePack
  if (evidence) {
    pack = reResolveFinanceLivePackFromEvidence({
      mode: input.mode,
      message: input.messageOrCapture,
      evidence,
      searchQueries: input.searchQueries ?? [],
      graphPriorSnippet: input.graphPriorSnippet,
      financeChecklist: input.financeChecklist,
      previous: cached,
    })
    if (deepenForcesRebuild || financeEvidenceHasDeepenBlocks(evidence)) {
      console.log(
        `[finance-live-pack] re-resolve after deepen facts=${pack.facts?.length ?? 0} calcs=${pack.calcs?.length ?? 0} evidence_chars=${evidence.length}`
      )
    }
  } else if (cached && !force) {
    // No new evidence — return cached even if slightly stale, but mark gaps
    let fields = applyUserStatedPriceToFields(cached.fields, input.messageOrCapture)
    const ent = resolveFinanceEntity(input.messageOrCapture)
    fields = applyListingRegistryToFields(
      fields,
      reconcileListingWithEvidence(ent.listing, cached.raw_evidence)
    )
    fields = applyChecklistToLiveFields(fields, input.financeChecklist)
    pack = {
      ...cached,
      fields,
      gaps: gapsFromFields(fields).length
        ? gapsFromFields(fields)
        : cached.gaps.length
          ? cached.gaps
          : requiredLiveFieldsForMode(input.mode, {
              valuationAsk: messageNeedsValuationSearch(input.messageOrCapture),
            }),
    }
  } else {
    pack = enrichPackFromEvidence(
      input.mode,
      '',
      input.searchQueries ?? [],
      input.graphPriorSnippet,
      cached?.entity,
      input.financeChecklist,
      input.messageOrCapture
    )
  }

  // Fix-3: after entity lock, attempt an independent vendor quote for listed
  // tickers (last_price source=market). Vendor failure leaves the pack as-is —
  // user_stated / not_retrieved survive and listing is never downgraded.
  pack = (await enrichPackWithQuoteVendor(pack, input.messageOrCapture)).pack

  // Fix-4: enforce the listing invariant and typed search-miss state after
  // enrich — a listed name never resolves with listing_status not_retrieved,
  // and a missing quote is an explicit retrieval gap, not "no market".
  pack = assertFinancePackListingInvariant(pack, input.messageOrCapture)
  pack = attachFinanceSearchMissNote(pack, input.messageOrCapture)
  pack = attachFinanceResultsMissNote(pack, input.messageOrCapture)
  if (input.retrievalDiagnostics) {
    pack = {
      ...pack,
      primary_authority_state: input.retrievalDiagnostics.primary_authority_state,
      retrieval_trace_id: input.retrievalTraceId ?? null,
    }
  }

  if (input.persist !== false && input.ideaId && pack.raw_evidence.trim()) {
    await persistFinanceLivePack(input.supabase, input.ideaId, pack)
  }

  return {
    pack,
    reused: false,
    block: [formatFinanceLivePackBlock(pack), formatStructuredFieldsBlock(pack.fields)].join(
      '\n\n'
    ),
  }
}

/** Quote-oriented evidence hint for technical mode (vendor-ready; today uses web notes). */
export function technicalQuoteSearchHint(entity: string | null, message: string): string {
  const name = entity?.trim() || message.trim().slice(0, 40)
  return `${name} live stock price today support resistance levels`
}
