/** Typed retrieval telemetry: a miss is never silently upgraded to non-disclosure. */

import type { SearchResult } from '@/app/agents/explorer-types'

export type FinanceRetrievalFailureReason =
  | 'source_not_found'
  | 'fetch_failed'
  | 'extract_failed'
  | 'field_not_retrieved'
  | 'field_not_disclosed'
  | 'timeout'

export type FinanceRetrievalFailure = {
  reason: FinanceRetrievalFailureReason
  field?: string
  source?: string
  detail?: string
}

export type FinancePrimaryAuthorityState =
  | 'primary_not_discovered'
  | 'primary_discovered'
  | 'primary_fetch_failed'
  | 'primary_extract_failed'
  | 'primary_parsed_partial'
  | 'primary_parsed_complete'

export type FinanceRetrievalDiagnostics = {
  status: 'complete' | 'partial' | 'miss'
  source_classes: string[]
  fields_unresolved: string[]
  failures: FinanceRetrievalFailure[]
  authoritative_source_inspected: boolean
  primary_authority_state: FinancePrimaryAuthorityState
}

function sourceClass(url: string): string {
  try {
    const u = new URL(url)
    const host = u.hostname.toLowerCase()
    const path = u.pathname.toLowerCase()
    if (/\b(bseindia|nseindia|sec\.gov)\b/.test(host)) return 'exchange_or_regulator'
    if (/^(ir|investors?|shareholders?)\./.test(host) || /investor|annual-report|financial-results/.test(path)) {
      return 'official_ir'
    }
    if (/finance\.yahoo|marketscreener|moneycontrol|screener/.test(host)) return 'market_data'
    if (/reuters|bloomberg|economictimes|livemint|business-standard|cnbc/.test(host)) {
      return 'financial_press'
    }
    if (/\.pdf$/i.test(path)) return 'document'
    return 'web'
  } catch {
    return 'unknown'
  }
}

export function buildFinanceRetrievalDiagnostics(input: {
  results: SearchResult[]
  unresolvedFields: string[]
  resultsMiss: boolean
  pageErrors?: Array<{ url: string; error?: string }>
  authoritativeSourceInspected?: boolean
  timedOut?: boolean
  primaryDiscovered?: boolean
  primaryParsed?: boolean
}): FinanceRetrievalDiagnostics {
  const source_classes = [
    ...new Set(input.results.map((r) => sourceClass(r.url ?? '')).filter(Boolean)),
  ]
  const failures: FinanceRetrievalFailure[] = []

  if (input.timedOut) failures.push({ reason: 'timeout', detail: 'retrieval budget exhausted' })
  if (input.results.length === 0) failures.push({ reason: 'source_not_found' })
  for (const page of input.pageErrors ?? []) {
    const extraction = /extract|pdf|vision|parse/i.test(page.error ?? '')
    failures.push({
      reason: extraction ? 'extract_failed' : 'fetch_failed',
      source: page.url,
      detail: page.error,
    })
  }
  for (const field of input.unresolvedFields) {
    failures.push({ reason: 'field_not_retrieved', field })
  }
  if (input.resultsMiss && !input.unresolvedFields.includes('results_pnl')) {
    failures.push({ reason: 'field_not_retrieved', field: 'results_pnl' })
  }

  const fields_unresolved = [
    ...new Set([
      ...input.unresolvedFields,
      ...(input.resultsMiss ? ['results_pnl'] : []),
    ]),
  ]
  const status =
    input.results.length === 0 && fields_unresolved.length > 0
      ? 'miss'
      : fields_unresolved.length > 0 || failures.length > 0
        ? 'partial'
        : 'complete'
  const primaryFailure = failures.find((failure) =>
    (failure.reason === 'extract_failed' || failure.reason === 'fetch_failed') &&
    Boolean(failure.source) &&
    ['exchange_or_regulator', 'official_results', 'official_ir'].includes(
      sourceClass(failure.source ?? '')
    )
  )
  const primary_authority_state: FinancePrimaryAuthorityState = !input.primaryDiscovered
    ? 'primary_not_discovered'
    : primaryFailure?.reason === 'extract_failed'
      ? 'primary_extract_failed'
      : primaryFailure?.reason === 'fetch_failed'
        ? 'primary_fetch_failed'
        : !input.primaryParsed
          ? 'primary_discovered'
          : fields_unresolved.length > 0
            ? 'primary_parsed_partial'
            : 'primary_parsed_complete'

  return {
    status,
    source_classes,
    fields_unresolved,
    failures,
    authoritative_source_inspected: Boolean(input.authoritativeSourceInspected),
    primary_authority_state,
  }
}

export function canMarkFinanceFieldNotDisclosed(
  diagnostics: FinanceRetrievalDiagnostics,
  field: string
): boolean {
  if (!diagnostics.authoritative_source_inspected) return false
  const explicitlyNotDisclosed = diagnostics.failures.some(
    (f) => f.field === field && f.reason === 'field_not_disclosed'
  )
  if (!explicitlyNotDisclosed) return false
  return !diagnostics.failures.some(
    (f) =>
      (f.field == null || f.field === field) &&
      ['fetch_failed', 'extract_failed', 'timeout', 'source_not_found'].includes(f.reason)
  )
}
