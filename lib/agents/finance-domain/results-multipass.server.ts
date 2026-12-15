/**
 * Server-only multi-pass results search + page/PDF deepen.
 * Not re-exported from finance-domain barrel (keeps client bundles free of pdf-parse).
 */

import type { SearchResult } from '@/app/agents/explorer-types'
import { executeSearch, serializeSearchResults } from '@/app/agents/explorer-search'
import type { FinanceMode } from './types'
import {
  resolveFinanceEntity,
  filterWrongEntitySearchResults,
  mergeFinanceSearchResults,
  financeEvidenceIsOnTarget,
  financeEvidenceLooksThin,
} from './multi-pass-search'
import { deepenFinanceSearchWithPages } from './page-deepen.server'
import {
  messageNeedsResultsSearch,
  buildFinanceResultsQueryPasses,
  buildFinanceResultsAdaptivePasses,
  financeEvidenceHasResultsCue,
  formatFinanceResultsMissNote,
  resolveResultsSearchModel,
  resolveResultsEscalateModel,
  shouldEscalateResultsSearch,
  FINANCE_RESULTS_MULTI_PASS_MAX,
  FINANCE_RESULTS_MULTI_PASS_RESULTS_PER,
  FINANCE_RESULTS_MULTI_PASS_TIMEOUT_MS,
  FINANCE_RESULTS_MULTI_PASS_ADAPTIVE_RESERVE_MS,
} from './results-fetch'

async function runResultsPassBatch(
  message: string,
  queries: string[],
  per: number,
  batches: SearchResult[][],
  usedQueries: string[],
  deadline: number,
  model?: string
): Promise<boolean> {
  for (const q of queries) {
    if (Date.now() >= deadline) {
      console.warn('[finance-results] deadline reached — stopping')
      return false
    }
    usedQueries.push(q)
    const batch = await executeSearch(q, per, {
      finance: true,
      entityLock: resolveFinanceEntity(message).legal,
      model,
    })
    const filtered = filterWrongEntitySearchResults(message, batch)
    batches.push(filtered)
    console.log(
      `[finance-results] pass=${usedQueries.length} query="${q}" hits=${batch.length} kept=${filtered.length}`
    )
    const mergedSoFar = mergeFinanceSearchResults(batches)
    const evidenceSoFar = serializeSearchResults(
      mergedSoFar,
      usedQueries.join(' | ')
    )
    if (
      financeEvidenceIsOnTarget(message, evidenceSoFar) &&
      financeEvidenceHasResultsCue(evidenceSoFar) &&
      !financeEvidenceLooksThin(evidenceSoFar)
    ) {
      return true
    }
  }
  return false
}

export async function runFinanceResultsMultiPassSearch(input: {
  message: string
  mode?: FinanceMode
  maxPasses?: number
  resultsPerPass?: number
  timeoutMs?: number
}): Promise<{
  results: SearchResult[]
  queries: string[]
  ran: boolean
  passes_run: number
  evidence: string
  expanded: boolean
  results_miss: boolean
}> {
  if (!messageNeedsResultsSearch(input.message)) {
    return {
      results: [],
      queries: [],
      ran: false,
      passes_run: 0,
      evidence: '',
      expanded: false,
      results_miss: false,
    }
  }

  const maxPasses = input.maxPasses ?? FINANCE_RESULTS_MULTI_PASS_MAX
  const per = input.resultsPerPass ?? FINANCE_RESULTS_MULTI_PASS_RESULTS_PER
  const timeoutMs = input.timeoutMs ?? FINANCE_RESULTS_MULTI_PASS_TIMEOUT_MS
  const deadline = Date.now() + timeoutMs
  const model = resolveResultsSearchModel()
  console.log(`[finance-results] search_model=${model}`)
  const planned = buildFinanceResultsQueryPasses(input.message).slice(0, maxPasses)
  const batches: SearchResult[][] = []
  const usedQueries: string[] = []

  let hit = await runResultsPassBatch(
    input.message,
    planned,
    per,
    batches,
    usedQueries,
    deadline,
    model
  )

  let expanded = false
  if (!hit) {
    const prior = serializeSearchResults(
      mergeFinanceSearchResults(batches),
      usedQueries.join(' | ')
    )
    const remaining = deadline - Date.now()
    if (remaining >= FINANCE_RESULTS_MULTI_PASS_ADAPTIVE_RESERVE_MS * 0.4) {
      expanded = true
      const adaptive = buildFinanceResultsAdaptivePasses(input.message, prior)
      console.log(
        `[finance-results] adaptive=${adaptive.length} remaining_ms=${remaining}`
      )
      hit = await runResultsPassBatch(
        input.message,
        adaptive,
        per,
        batches,
        usedQueries,
        deadline,
        model
      )
    }
  }

  let results = filterWrongEntitySearchResults(
    input.message,
    mergeFinanceSearchResults(batches)
  )
  let evidence = serializeSearchResults(results, usedQueries.join(' | '))
  const entity = resolveFinanceEntity(input.message)
  let resultsMiss = !financeEvidenceHasResultsCue(evidence)
  const { assessFinanceTableGaps } = await import('./table-completeness')
  let tableAssess = assessFinanceTableGaps(evidence, { message: input.message })

  let pageFetches = 0
  if (
    (resultsMiss || tableAssess.needsTableDeepen) &&
    deadline - Date.now() >= 6_000
  ) {
    const deepened = await deepenFinanceSearchWithPages({
      results,
      evidence,
      shouldDeepen: true,
      maxPages: tableAssess.needsTableDeepen ? 3 : 2,
      message: input.message,
    })
    if (deepened.fetched > 0) {
      evidence = deepened.evidence
      pageFetches = deepened.fetched
      resultsMiss = !financeEvidenceHasResultsCue(evidence)
      tableAssess = assessFinanceTableGaps(evidence, { message: input.message })
    }
  }

  let escalated = false
  if (
    shouldEscalateResultsSearch(input.message, resultsMiss) &&
    deadline - Date.now() >= 12_000
  ) {
    escalated = true
    const escalateModel = resolveResultsEscalateModel()
    const escalateQueries = buildFinanceResultsQueryPasses(input.message).slice(0, 2)
    console.log(
      `[finance-results] escalate_sonnet queries=${escalateQueries.length} remaining_ms=${deadline - Date.now()}`
    )
    hit =
      (await runResultsPassBatch(
        input.message,
        escalateQueries,
        Math.min(per, 5),
        batches,
        usedQueries,
        deadline,
        escalateModel
      )) || hit
    results = filterWrongEntitySearchResults(
      input.message,
      mergeFinanceSearchResults(batches)
    )
    evidence = serializeSearchResults(results, usedQueries.join(' | '))
    resultsMiss = !financeEvidenceHasResultsCue(evidence)
  }

  if (resultsMiss) {
    const miss = formatFinanceResultsMissNote(entity)
    evidence = evidence.trim() ? `${evidence}\n\n${miss}` : miss
  }

  console.log(
    `[finance-results] done passes=${usedQueries.length} hit=${hit} expanded=${expanded} page_fetches=${pageFetches} escalated=${escalated} miss=${resultsMiss} chars=${evidence.length}`
  )

  return {
    results,
    queries: usedQueries,
    ran: true,
    passes_run: usedQueries.length,
    evidence,
    expanded,
    results_miss: resultsMiss,
  }
}
