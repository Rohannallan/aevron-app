import type { SupabaseClient } from '@supabase/supabase-js'
import type { FinanceMode } from './types'
import type { FinanceRetrievalDiagnostics } from './retrieval-diagnostics'

export type FinanceSourceClass =
  | 'exchange_or_regulator'
  | 'official_results'
  | 'official_ir'
  | 'market_data'
  | 'financial_press'
  | 'document'
  | 'web'
  | 'unknown'

export type FinanceRetrievalAttempt = {
  url: string
  source_class: FinanceSourceClass
  outcome: 'discovered' | 'fetched' | 'fetch_failed' | 'extracted' | 'extract_failed'
  extraction_method: 'search' | 'html' | 'pdf' | 'pdf-vision' | null
  reporting_period: string | null
  publication_date: string | null
  error: string | null
}

export type FinanceRetrievalRun = {
  trace_id: string
  user_id: string | null
  idea_id: string | null
  entity: string
  mode: FinanceMode
  started_at: string
  elapsed_ms: number
  queries: string[]
  source_attempts: FinanceRetrievalAttempt[]
  fields_found: string[]
  fields_unresolved: string[]
  search_passes: number
  page_fetches: number
  pdf_fetches: number
  vision_fetches: number
  cache_status: 'not_applicable' | 'hit' | 'rebuilt'
  diagnostics: FinanceRetrievalDiagnostics
  pack_version: string
  evidence_timestamp: string
}

export function financeSourceClass(url: string): FinanceSourceClass {
  try {
    const u = new URL(url)
    const host = u.hostname.toLowerCase()
    const path = u.pathname.toLowerCase()
    if (/bseindia|nseindia|sec\.gov/.test(host)) return 'exchange_or_regulator'
    if (/reuters|bloomberg|economictimes|livemint|business-standard|cnbc/.test(host)) {
      return 'financial_press'
    }
    if (/finance\.yahoo|marketscreener|moneycontrol|screener/.test(host)) return 'market_data'
    if (/results|earnings|quarterly|financial-results/.test(path)) return 'official_results'
    if (/^(ir|investors?|shareholders?)\./.test(host) || /investor|annual-report/.test(path)) {
      return 'official_ir'
    }
    if (/\.pdf$/i.test(path)) return 'document'
    return 'web'
  } catch {
    return 'unknown'
  }
}

export function inferFinanceReportingPeriod(text: string): string | null {
  return text.match(/\b(?:Q[1-4]\s*FY?\s*\d{2,4}|FY\s*\d{2,4})\b/i)?.[0] ?? null
}

export function inferFinancePublicationDate(text: string): string | null {
  const iso = text.match(/\b(20\d{2})-(0[1-9]|1[0-2])-([0-2]\d|3[01])\b/)?.[0]
  if (iso) return iso
  const long = text.match(/\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+([0-2]?\d|3[01]),?\s+(20\d{2})\b/i)
  if (!long) return null
  const parsed = new Date(long[0])
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10)
}

export function dedupeFinanceRetrievalAttempts(
  attempts: FinanceRetrievalAttempt[]
): FinanceRetrievalAttempt[] {
  const rank = { extracted: 5, fetched: 4, extract_failed: 3, fetch_failed: 2, discovered: 1 }
  const byUrl = new Map<string, FinanceRetrievalAttempt>()
  for (const attempt of attempts) {
    const key = attempt.url.replace(/\/$/, '').toLowerCase()
    const prior = byUrl.get(key)
    if (!prior || rank[attempt.outcome] > rank[prior.outcome]) byUrl.set(key, attempt)
  }
  return [...byUrl.values()]
}

const SOURCE_LADDER: FinanceSourceClass[] = [
  'exchange_or_regulator',
  'official_results',
  'official_ir',
  'market_data',
  'financial_press',
  'document',
  'web',
  'unknown',
]

export function rankFinanceSourcesByAuthority<T extends { url: string }>(items: T[]): T[] {
  return [...items].sort(
    (a, b) =>
      SOURCE_LADDER.indexOf(financeSourceClass(a.url)) -
      SOURCE_LADDER.indexOf(financeSourceClass(b.url))
  )
}

/** Best-effort persistence: observability must never break the user response. */
export async function persistFinanceRetrievalRun(
  supabase: SupabaseClient,
  run: FinanceRetrievalRun
): Promise<{ ok: boolean; error?: string }> {
  if (!run.user_id) return { ok: false, error: 'user_id_missing' }
  const { error } = await supabase.from('finance_retrieval_runs').insert({
    trace_id: run.trace_id,
    user_id: run.user_id,
    idea_id: run.idea_id || null,
    entity: run.entity,
    finance_mode: run.mode,
    started_at: run.started_at,
    elapsed_ms: run.elapsed_ms,
    queries: run.queries,
    source_attempts: run.source_attempts,
    fields_found: run.fields_found,
    fields_unresolved: run.fields_unresolved,
    search_passes: run.search_passes,
    page_fetches: run.page_fetches,
    pdf_fetches: run.pdf_fetches,
    vision_fetches: run.vision_fetches,
    cache_status: run.cache_status,
    diagnostics: run.diagnostics,
    pack_version: run.pack_version,
    evidence_timestamp: run.evidence_timestamp,
  })
  if (error) {
    console.error('[finance-retrieval-run] persist failed:', error.message)
    return { ok: false, error: error.message }
  }
  return { ok: true }
}

export type FinanceRetrievalServiceMetrics = {
  total: number
  official_discovery_rate: number
  disclosed_field_extraction_rate: number
  typed_miss_rate: number
  false_not_disclosed_count: number
}

export type FinanceRegressionFailureDomain = 'retrieval' | 'reasoning'

export function classifyFinanceRegressionFailure(input: {
  diagnostics: FinanceRetrievalDiagnostics
  finalAnswerViolationCodes: string[]
}): FinanceRegressionFailureDomain | null {
  if (
    input.diagnostics.status !== 'complete' ||
    input.diagnostics.failures.some((failure) => failure.reason !== 'field_not_disclosed')
  ) return 'retrieval'
  if (input.finalAnswerViolationCodes.length > 0) return 'reasoning'
  return null
}

export const FINANCE_RETRIEVAL_SERVICE_TARGETS = {
  official_discovery_rate: 0.95,
  disclosed_field_extraction_rate: 0.9,
  typed_miss_rate: 1,
  false_not_disclosed_count: 0,
} as const

export function financeRetrievalServiceTargetsMet(
  metrics: FinanceRetrievalServiceMetrics
): boolean {
  return (
    metrics.total > 0 &&
    metrics.official_discovery_rate >= FINANCE_RETRIEVAL_SERVICE_TARGETS.official_discovery_rate &&
    metrics.disclosed_field_extraction_rate >= FINANCE_RETRIEVAL_SERVICE_TARGETS.disclosed_field_extraction_rate &&
    metrics.typed_miss_rate >= FINANCE_RETRIEVAL_SERVICE_TARGETS.typed_miss_rate &&
    metrics.false_not_disclosed_count === 0
  )
}

export function calculateFinanceRetrievalServiceMetrics(
  runs: FinanceRetrievalRun[]
): FinanceRetrievalServiceMetrics {
  if (!runs.length) {
    return { total: 0, official_discovery_rate: 0, disclosed_field_extraction_rate: 0, typed_miss_rate: 0, false_not_disclosed_count: 0 }
  }
  const official = runs.filter((run) =>
    run.source_attempts.some((a) =>
      ['exchange_or_regulator', 'official_results', 'official_ir'].includes(a.source_class)
    )
  ).length
  const fieldTotal = runs.reduce((n, run) => n + run.fields_found.length + run.fields_unresolved.length, 0)
  const found = runs.reduce((n, run) => n + run.fields_found.length, 0)
  const misses = runs.filter((run) =>
    run.diagnostics.failures.every((failure) => Boolean(failure.reason))
  ).length
  const falseNotDisclosed = runs.reduce(
    (n, run) => n + run.diagnostics.failures.filter((f) =>
      f.reason === 'field_not_disclosed' && !run.diagnostics.authoritative_source_inspected
    ).length,
    0
  )
  return {
    total: runs.length,
    official_discovery_rate: official / runs.length,
    disclosed_field_extraction_rate: fieldTotal ? found / fieldTotal : 1,
    typed_miss_rate: misses / runs.length,
    false_not_disclosed_count: falseNotDisclosed,
  }
}

export async function loadFinanceRetrievalServiceMetrics(
  supabase: SupabaseClient,
  userId: string,
  sinceIso: string
): Promise<{ metrics: FinanceRetrievalServiceMetrics; targets_met: boolean; error?: string }> {
  const { data, error } = await supabase
    .from('finance_retrieval_runs')
    .select('*')
    .eq('user_id', userId)
    .gte('created_at', sinceIso)
    .order('created_at', { ascending: false })
    .limit(500)
  if (error) {
    return {
      metrics: calculateFinanceRetrievalServiceMetrics([]),
      targets_met: false,
      error: error.message,
    }
  }
  const runs = (data ?? []).map((row) => ({
    trace_id: row.trace_id,
    user_id: row.user_id,
    idea_id: row.idea_id,
    entity: row.entity,
    mode: row.finance_mode,
    started_at: row.started_at,
    elapsed_ms: row.elapsed_ms,
    queries: row.queries,
    source_attempts: row.source_attempts,
    fields_found: row.fields_found,
    fields_unresolved: row.fields_unresolved,
    search_passes: row.search_passes,
    page_fetches: row.page_fetches,
    pdf_fetches: row.pdf_fetches,
    vision_fetches: row.vision_fetches,
    cache_status: row.cache_status,
    diagnostics: row.diagnostics,
    pack_version: row.pack_version,
    evidence_timestamp: row.evidence_timestamp,
  })) as FinanceRetrievalRun[]
  const metrics = calculateFinanceRetrievalServiceMetrics(runs)
  return { metrics, targets_met: financeRetrievalServiceTargetsMet(metrics) }
}
