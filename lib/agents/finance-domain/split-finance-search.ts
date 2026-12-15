/**
 * R0 — split quote vs results finance search.
 * Runs slim quote multi-pass (vendor-aware) and dedicated results track in parallel,
 * then merges evidence so valuation asks are not quote-complete without P&L.
 */

import type { SearchResult } from '@/app/agents/explorer-types'
import {
  runFinanceMultiPassSearch,
  mergeFinanceSearchResults,
  resolveFinanceEntity,
  financeEntityIsLocked,
  messageNeedsValuationSearch,
  filterWrongEntitySearchResults,
  financeEvidenceHasQuoteCue,
} from './multi-pass-search'
import { shouldAttemptQuoteVendor } from './quote-vendor'
import {
  messageNeedsResultsSearch,
  formatFinanceResultsEvidenceBlock,
  financeEvidenceHasResultsCue,
} from './results-fetch'
import { runFinanceResultsMultiPassSearch } from './results-multipass.server'
import { deepenFinanceSearchWithPages } from './page-deepen.server'
import type { FinanceMode } from './types'
import { serializeSearchResults } from '@/app/agents/explorer-search'
import { assessFinanceTableGaps } from './table-completeness'
import {
  buildFinanceRetrievalDiagnostics,
  type FinanceRetrievalDiagnostics,
} from './retrieval-diagnostics'
import {
  dedupeFinanceRetrievalAttempts,
  financeSourceClass,
  inferFinancePublicationDate,
  inferFinanceReportingPeriod,
  rankFinanceSourcesByAuthority,
  type FinanceRetrievalRun,
} from './retrieval-run'

export async function runSplitFinanceSearch(input: {
  message: string
  mode: FinanceMode
  telemetry?: {
    traceId?: string
    userId?: string | null
    ideaId?: string | null
    onRun?: (run: FinanceRetrievalRun) => Promise<void> | void
  }
}): Promise<{
  results: SearchResult[]
  queries: string[]
  ran: boolean
  passes_run: number
  evidence: string
  quote_passes: number
  results_passes: number
  results_miss: boolean
  quote_only_retry: boolean
  expanded: boolean
  /** P0 tables-first: IR deepen because segment/NCI/debt etc. missing */
  table_deepen: boolean
  table_gaps: string[]
  pdf_fetched: number
  retrieval_diagnostics: FinanceRetrievalDiagnostics
  retrieval_run: FinanceRetrievalRun
}> {
  const startedAt = new Date()
  const startedMs = Date.now()
  const entity = resolveFinanceEntity(input.message)
  const entityLocked = financeEntityIsLocked(entity)

  // No locked issuer → skip quote + results multi-pass entirely (code/methodology
  // / entity=none). Prevents hunting live prices for phrase fragments.
  if (!entityLocked || entity.legal === 'unknown') {
    console.log(
      `[finance-split-search] skip_live entity=${entity.legal} locked=${entityLocked} reason=no_issuer_lock`
    )
    const retrievalDiagnostics = buildFinanceRetrievalDiagnostics({
      results: [],
      unresolvedFields: [],
      resultsMiss: false,
      primaryDiscovered: false,
      primaryParsed: false,
    })
    const retrievalRun: FinanceRetrievalRun = {
      trace_id: input.telemetry?.traceId ?? crypto.randomUUID(),
      user_id: input.telemetry?.userId ?? null,
      idea_id: input.telemetry?.ideaId ?? null,
      entity: entity.legal,
      mode: input.mode,
      started_at: startedAt.toISOString(),
      elapsed_ms: Date.now() - startedMs,
      queries: [],
      source_attempts: [],
      fields_found: [],
      fields_unresolved: [],
      search_passes: 0,
      page_fetches: 0,
      pdf_fetches: 0,
      vision_fetches: 0,
      cache_status: 'not_applicable',
      diagnostics: retrievalDiagnostics,
      pack_version: 'finance-implementation-1',
      evidence_timestamp: new Date().toISOString(),
    }
    try {
      await input.telemetry?.onRun?.(retrievalRun)
    } catch (error) {
      console.error('[finance-split] telemetry callback failed:', error)
    }
    return {
      results: [],
      queries: [],
      ran: false,
      passes_run: 0,
      evidence: '',
      expanded: false,
      quote_passes: 0,
      results_passes: 0,
      results_miss: false,
      quote_only_retry: false,
      table_deepen: false,
      table_gaps: [],
      pdf_fetched: 0,
      retrieval_diagnostics: retrievalDiagnostics,
      retrieval_run: retrievalRun,
    }
  }

  const vendorLikely =
    entity.listing.status === 'listed' && shouldAttemptQuoteVendor(entity.listing)
  const needsResults = messageNeedsResultsSearch(input.message)
  const needsValuation = messageNeedsValuationSearch(input.message)

  // When Yahoo vendor will supply last_price, skip burning the quote track on
  // listing/price passes — keep a thin backup only if valuation ask.
  const preferVendorQuote = vendorLikely && needsValuation

  const quotePromise = runFinanceMultiPassSearch({
    message: input.message,
    mode: input.mode,
    preferVendorQuote,
    // Results sufficiency is owned by the parallel results track
    deferResultsSufficiency: needsResults,
  })

  const resultsPromise = needsResults
    ? runFinanceResultsMultiPassSearch({
        message: input.message,
        mode: input.mode,
      })
    : Promise.resolve({
        results: [] as SearchResult[],
        queries: [] as string[],
        ran: false,
        passes_run: 0,
        evidence: '',
        expanded: false,
        results_miss: false,
      })

  const [quote, results] = await Promise.all([quotePromise, resultsPromise])

  const mergedResults = rankFinanceSourcesByAuthority(
    filterWrongEntitySearchResults(
      input.message,
      mergeFinanceSearchResults([quote.results, results.results])
    )
  )
  const queries = [...quote.queries, ...results.queries]
  const parts = [
    quote.evidence.trim(),
    results.ran
      ? formatFinanceResultsEvidenceBlock({
          evidence: results.evidence,
          queries: results.queries,
          passes_run: results.passes_run,
        })
      : '',
  ].filter(Boolean)
  // Prefer concatenating raw evidence for extract; keep results block for prompts
  const evidence = [
    quote.evidence.trim(),
    results.evidence.trim(),
  ]
    .filter(Boolean)
    .join('\n\n')

  // If both empty, fall back to serialized merge
  let finalEvidence =
    evidence.trim() ||
    serializeSearchResults(mergedResults, queries.join(' | '))

  // Deepen when: (1) classic results miss, (2) quote gap on valuation, OR
  // (3) headline P&L present but filing tables (segment/NCI/debt/capacity) absent.
  const quoteGap =
    needsValuation &&
    !preferVendorQuote &&
    !financeEvidenceHasQuoteCue(finalEvidence)
  const resultsGap =
    needsResults &&
    !financeEvidenceHasResultsCue(finalEvidence) &&
    !/PAGE FETCH \(/i.test(finalEvidence)
  const tableAssess = assessFinanceTableGaps(finalEvidence, { message: input.message })
  const tableGap =
    needsResults &&
    tableAssess.needsTableDeepen &&
    // Allow re-deepen if pages already ran but tables still missing (new IR URL may exist)
    true

  let pageFetches = 0
  let pdfFetches = 0
  let tableDeepen = false
  let pageErrors: Array<{ url: string; error?: string }> = []
  let pageAttempts: Awaited<ReturnType<typeof deepenFinanceSearchWithPages>>['pages'] = []
  let hubAttempts: Awaited<ReturnType<typeof deepenFinanceSearchWithPages>>['hub_attempts'] = []
  let authoritativeSourceInspected = false
  if (quoteGap || resultsGap || tableGap) {
    tableDeepen = tableGap && !resultsGap
    const deepened = await deepenFinanceSearchWithPages({
      results: mergedResults,
      evidence: finalEvidence,
      shouldDeepen: true,
      maxPages: tableGap ? 3 : 2,
      message: input.message,
    })
    pageAttempts = deepened.pages
    hubAttempts = deepened.hub_attempts
    if (deepened.fetched > 0) {
      finalEvidence = deepened.evidence
      pageFetches = deepened.fetched
      pdfFetches = deepened.pdf_fetched
      authoritativeSourceInspected = deepened.pages.some(
        (p) => p.ok && /(?:investor|shareholder|financial|results|\.pdf)/i.test(p.url)
      )
    } else if (tableGap) {
      console.log(
        `[finance-split] table_gap no_page_fetch reason=${tableAssess.reason} gaps=${tableAssess.gaps.join(',')} hub_pdfs=${deepened.hub_pdfs}`
      )
    }
    pageErrors = deepened.pages
      .filter((p) => !p.ok)
      .map((p) => ({ url: p.url, error: p.error }))
  }

  const resultsMiss =
    needsResults && !financeEvidenceHasResultsCue(finalEvidence)
  const tableAfter = assessFinanceTableGaps(finalEvidence, { message: input.message })
  const primaryClasses = new Set(['exchange_or_regulator', 'official_results', 'official_ir'])
  const primaryDiscovered =
    mergedResults.some((result) => primaryClasses.has(financeSourceClass(result.url))) ||
    hubAttempts.length > 0
  const primaryParsed = pageAttempts.some(
    (page) => page.ok && primaryClasses.has(financeSourceClass(page.url))
  )
  const retrievalDiagnostics = buildFinanceRetrievalDiagnostics({
    results: mergedResults,
    unresolvedFields: tableAfter.gaps,
    resultsMiss,
    pageErrors,
    authoritativeSourceInspected,
    primaryDiscovered,
    primaryParsed,
  })
  const sourceAttempts = dedupeFinanceRetrievalAttempts([
    ...mergedResults
      .filter((result) => Boolean(result.url))
      .map((result) => ({
        url: result.url!,
        source_class: financeSourceClass(result.url!),
        outcome: 'discovered' as const,
        extraction_method: 'search' as const,
        reporting_period: inferFinanceReportingPeriod(`${result.title} ${result.excerpt}`),
        publication_date: inferFinancePublicationDate(`${result.title} ${result.excerpt}`),
        error: null,
      })),
    ...pageAttempts.map((page) => ({
      url: page.url,
      source_class: financeSourceClass(page.url),
      outcome: page.ok
        ? ('extracted' as const)
        : /extract|pdf|vision|parse/i.test(page.error ?? '')
          ? ('extract_failed' as const)
          : ('fetch_failed' as const),
      extraction_method: page.extract_kind ?? null,
      reporting_period: null,
      publication_date: null,
      error: page.error ?? null,
    })),
    ...hubAttempts.map((attempt) => ({
      url: attempt.url,
      source_class: financeSourceClass(attempt.url),
      outcome: attempt.ok ? ('fetched' as const) : ('fetch_failed' as const),
      extraction_method: attempt.ok ? ('html' as const) : null,
      reporting_period: null,
      publication_date: null,
      error: attempt.error ?? null,
    })),
  ])
  const retrievalRun: FinanceRetrievalRun = {
    trace_id: input.telemetry?.traceId ?? crypto.randomUUID(),
    user_id: input.telemetry?.userId ?? null,
    idea_id: input.telemetry?.ideaId ?? null,
    entity: entity.legal,
    mode: input.mode,
    started_at: startedAt.toISOString(),
    elapsed_ms: Date.now() - startedMs,
    queries,
    source_attempts: sourceAttempts,
    fields_found: tableAssess.gaps.filter((gap) => !tableAfter.gaps.includes(gap)),
    fields_unresolved: tableAfter.gaps,
    search_passes: quote.passes_run + results.passes_run,
    page_fetches: pageFetches,
    pdf_fetches: pdfFetches,
    vision_fetches: pageAttempts.filter((page) => page.ok && page.extract_kind === 'pdf-vision').length,
    cache_status: 'rebuilt',
    diagnostics: retrievalDiagnostics,
    pack_version: 'finance-implementation-1',
    evidence_timestamp: new Date().toISOString(),
  }
  try {
    await input.telemetry?.onRun?.(retrievalRun)
  } catch (error) {
    console.error('[finance-split] telemetry callback failed:', error)
  }

  console.log(
    `[finance-split] quote_passes=${quote.passes_run} results_passes=${results.passes_run} vendor_prefer=${preferVendorQuote} page_fetches=${pageFetches} pdf_fetches=${pdfFetches} results_miss=${resultsMiss} table_deepen=${tableDeepen} table_gaps=${tableAfter.gaps.slice(0, 5).join(',')} chars=${finalEvidence.length}`
  )

  return {
    results: mergedResults,
    queries,
    ran: quote.ran || results.ran || pageFetches > 0,
    passes_run: quote.passes_run + results.passes_run,
    evidence: finalEvidence || parts.join('\n\n'),
    quote_passes: quote.passes_run,
    results_passes: results.passes_run,
    results_miss: resultsMiss,
    quote_only_retry: quote.quote_only_retry,
    expanded: quote.expanded || results.expanded,
    table_deepen: tableDeepen,
    table_gaps: tableAfter.gaps,
    pdf_fetched: pdfFetches,
    retrieval_diagnostics: retrievalDiagnostics,
    retrieval_run: retrievalRun,
  }
}
