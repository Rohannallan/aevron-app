/**
 * P0.5 — Retrieval completeness pass.
 * When mode-required metrics are missing, re-scan evidence with synonym
 * extractors before allowing "not_retrieved" / cash-missing narratives.
 * Does not invent numbers outside evidence.
 */

import type { FinanceLiveField, FinanceLiveFieldKey, FinanceLivePack, FinanceMode } from './types'
import { extractFinanceFacts } from './fact-extract'
import { projectFinanceFactsToFields } from './fact-project'
import { attachFinanceCalcsToPack } from './calc-service'
import { gapsFromFields } from './extract-live-fields'

export type CompletenessMiss = {
  key: FinanceLiveFieldKey | string
  reason: string
  attempted: string[]
}

export type CompletenessPassResult = {
  pack: FinanceLivePack
  recovered: string[]
  stillMissing: CompletenessMiss[]
  secondPassRan: boolean
}

const CASH_SYNONYM_RE =
  /\b(OCF|FCF|operating\s+cash(?:\s*flow)?|free\s+cash(?:\s*flow)?|cash\s+(?:from|generated\s+from)\s+operat|cash\s+flow\s+from\s+operat)\b/i

const SEGMENT_SYNONYM_RE =
  /\b(segment|business\s+mix|RE\s+Services|division|vertical)\b/i

function fieldStatus(pack: FinanceLivePack, key: string): FinanceLiveField | undefined {
  return pack.fields.find((f) => f.key === key)
}

function isMissing(f: FinanceLiveField | undefined): boolean {
  return !f || f.status === 'not_retrieved' || f.status === 'unclear' || !f.value?.trim()
}

/** Mode-sensitive keys we try hard to recover before marking typed miss. */
export function completenessTargetsForMode(mode: FinanceMode): FinanceLiveFieldKey[] {
  switch (mode) {
    case 'technical':
      return ['last_price', 'session_change', 'support_resistance']
    case 'sector':
      return ['peers', 'sector_definition', 'cycle_snapshot']
    case 'fundamental':
    case 'company':
    case 'verdict':
      return [
        'revenue',
        'ebitda_or_op',
        'pat',
        'ocf_fcf',
        'period',
        'business_mix',
      ]
    default:
      return ['revenue', 'ebitda_or_op', 'ocf_fcf']
  }
}

/**
 * Re-extract from full evidence when key fields still not filled.
 * Marks typed misses with retrieval rationale (not "not disclosed").
 */
export function runFinanceCompletenessPass(
  pack: FinanceLivePack,
  opts?: { message?: string | null; mode?: FinanceMode }
): CompletenessPassResult {
  const mode = opts?.mode ?? pack.mode
  const message = opts?.message ?? ''
  const targets = completenessTargetsForMode(mode)
  const needs = targets.filter((k) => isMissing(fieldStatus(pack, k)))
  const evidence = pack.raw_evidence ?? ''
  // Always re-scan when filing tables may answer "unresolved" narratives even if P&L is filled
  const tableHints =
    /\b(segment|non[-\s]?controlling|attributable to|EBITDA\s+margin|net\s+debt|finance\s+cost|MW\b|RE\s+Services|Power\s+Sales|ROIC|cost\s+of\s+(?:project\s+)?debt)\b/i.test(
      evidence
    )
  if (!needs.length && !tableHints) {
    return { pack, recovered: [], stillMissing: [], secondPassRan: false }
  }
  const recovered: string[] = []
  let next = pack

  // Always re-run Stage A over full evidence + message (synonym-rich extract)
  const blob = [message, evidence].filter(Boolean).join('\n\n')
  if (blob.trim()) {
    const facts = extractFinanceFacts(blob, {
      entity: pack.entity,
      message,
    })
    if (facts.length) {
      const fields = projectFinanceFactsToFields(pack.fields, facts)
      const gaps = gapsFromFields(fields).filter((k) => k !== 'graph_prior')
      next = {
        ...pack,
        fields,
        facts: [...(pack.facts ?? []), ...facts].slice(0, 80),
        gaps,
      }
      for (const k of needs) {
        if (!isMissing(fieldStatus(next, k)) && isMissing(fieldStatus(pack, k))) {
          recovered.push(k)
        }
      }
    }
  }

  // Cash: if evidence still has OCF/FCF language and ocf_fcf empty, last-chance parse
  if (isMissing(fieldStatus(next, 'ocf_fcf')) && CASH_SYNONYM_RE.test(evidence)) {
    const cashLine = evidence.match(
      /(?:OCF|FCF|operating\s+cash(?:\s*flow)?|free\s+cash(?:\s*flow)?)[^\n₹$]{0,40}(?:₹|Rs\.?|\$)?\s*[−–-]?\s*[\d,.]+\s*(?:crore|cr\.?|million|mn)?/i
    )
    if (cashLine) {
      const fields = next.fields.map((f) =>
        f.key === 'ocf_fcf'
          ? {
              ...f,
              status: 'filled' as const,
              value: cashLine[0].slice(0, 160),
              source: 'completeness_pass',
            }
          : f
      )
      next = { ...next, fields, gaps: gapsFromFields(fields).filter((k) => k !== 'graph_prior') }
      if (!recovered.includes('ocf_fcf')) recovered.push('ocf_fcf')
    }
  }

  // Segment / business mix last-chance
  if (
    isMissing(fieldStatus(next, 'business_mix')) &&
    SEGMENT_SYNONYM_RE.test(evidence)
  ) {
    const segFacts = (next.facts ?? []).filter((f) => f.segment && f.segment !== 'group')
    if (segFacts.length) {
      const line = segFacts
        .slice(0, 6)
        .map((f) => `${f.segment}: ${f.value ?? '?'} ${f.unit}`)
        .join('; ')
      const fields = next.fields.map((f) =>
        f.key === 'business_mix'
          ? {
              ...f,
              status: 'filled' as const,
              value: line.slice(0, 400),
              source: 'completeness_pass',
            }
          : f
      )
      next = { ...next, fields, gaps: gapsFromFields(fields).filter((k) => k !== 'graph_prior') }
      if (!recovered.includes('business_mix')) recovered.push('business_mix')
    }
  }

  // Rebuild calcs after recovery
  next = attachFinanceCalcsToPack(next)

  const stillMissing: CompletenessMiss[] = []
  for (const k of targets) {
    if (isMissing(fieldStatus(next, k))) {
      const attempts: string[] = ['stage_a_extract', 'synonym_rescan']
      if (k === 'ocf_fcf') attempts.push('cashflow_synonyms')
      if (k === 'business_mix') attempts.push('segment_lines')
      stillMissing.push({
        key: k,
        reason:
          evidence.trim().length < 40
            ? 'evidence_thin_after_search'
            : 'not_found_in_retrieved_evidence',
        attempted: attempts,
      })
    }
  }

  // Annotate source_notes with typed miss (never "not disclosed")
  if (stillMissing.length) {
    const missNote = `COMPLETENESS: still not_retrieved after second pass: ${stillMissing
      .map((m) => `${m.key}(${m.reason})`)
      .join(', ')}`
    next = {
      ...next,
      source_notes: [...next.source_notes, missNote].slice(-12),
    }
  }
  if (recovered.length) {
    next = {
      ...next,
      source_notes: [
        ...next.source_notes,
        `COMPLETENESS: recovered ${recovered.join(', ')} on second pass`,
      ].slice(-12),
    }
  }

  return {
    pack: next,
    recovered,
    stillMissing,
    secondPassRan: true,
  }
}

/** Prompt block: what is still open after completeness. */
export function formatCompletenessMissBlock(
  result: CompletenessPassResult | { stillMissing: CompletenessMiss[] }
): string | null {
  if (!result.stillMissing.length) return null
  return [
    'COMPLETENESS PASS — remaining gaps (typed miss after synonym rescan; NOT "not disclosed"):',
    ...result.stillMissing.map(
      (m) => `- ${m.key}: ${m.reason} (tried: ${m.attempted.join(', ')})`
    ),
    'Do not claim cash/segment/P&L "missing" if another pack field already carries the figure.',
  ].join('\n')
}
