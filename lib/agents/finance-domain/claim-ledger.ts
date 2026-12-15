/**
 * P0.6 — Claim ledger: every material figure/assertion has a claim type.
 * reported | calculated | management | estimate | inference | scenario
 */

import type { FinanceCalcResult, FinanceFact, FinanceLivePack } from './types'
import { buildFinanceCalcLedger } from './calc-service'

export type FinanceClaimType =
  | 'reported'
  | 'calculated'
  | 'management'
  | 'estimate'
  | 'inference'
  | 'scenario'

export type FinanceClaimLedgerRow = {
  claim_type: FinanceClaimType
  metric: string
  display: string
  wording_rule: string
  source_ref?: string | null
}

function typeFromFact(f: FinanceFact): FinanceClaimType {
  if (f.accounting_type === 'estimated') return 'estimate'
  if (f.source_quality === 'management') return 'management'
  if (f.corporate_action_status && f.corporate_action_status !== 'issued' && f.corporate_action_status !== 'completed') {
    return 'scenario'
  }
  if (f.source_quality === 'filing' || f.source_quality === 'presentation') return 'reported'
  if (f.source_quality === 'media' || f.source_quality === 'vendor') return 'reported'
  return 'reported'
}

function wordingForType(t: FinanceClaimType): string {
  switch (t) {
    case 'reported':
      return 'State as reported/filed figure with period+scope.'
    case 'calculated':
      return 'State as pack-computed only; show formula lineage (do not invent alt math).'
    case 'management':
      return 'Label as management commentary — not audited fact.'
    case 'estimate':
      return 'Label estimate; never present as reported.'
    case 'inference':
      return 'Label inference; soft language only.'
    case 'scenario':
      return 'Must use "if / scenario / fully issued" framing — never present as present-period fact.'
  }
}

/**
 * Build internal claim ledger from Stage A facts + Stage B calcs.
 */
export function buildFinanceClaimLedger(pack: FinanceLivePack | null | undefined): FinanceClaimLedgerRow[] {
  if (!pack) return []
  const rows: FinanceClaimLedgerRow[] = []

  for (const f of (pack.facts ?? []).slice(0, 40)) {
    const t = typeFromFact(f)
    const val =
      f.value != null
        ? `${f.currency} ${f.value} ${f.unit}`
        : f.raw_value ?? 'null'
    const statusBit =
      f.corporate_action_status && f.corporate_action_status !== 'n_a'
        ? ` status=${f.corporate_action_status}`
        : ''
    rows.push({
      claim_type: t,
      metric: f.metric,
      display: `${f.label}: ${val}${f.period ? ` (${f.period})` : ''}${statusBit}`,
      wording_rule: wordingForType(t),
      source_ref: f.source_ref,
    })
  }

  const calcs = pack.calcs?.length ? pack.calcs : buildFinanceCalcLedger(pack)
  for (const c of calcs.slice(0, 20)) {
    if (c.refused) {
      rows.push({
        claim_type: 'scenario',
        metric: c.metric,
        display: c.display,
        wording_rule: `REFUSED calc — do not invent; ${c.refused}`,
      })
      continue
    }
    rows.push({
      claim_type: 'calculated',
      metric: c.metric,
      display: c.display,
      wording_rule: wordingForType('calculated'),
    })
  }

  return rows
}

export function formatFinanceClaimLedgerBlock(
  rows: FinanceClaimLedgerRow[] | undefined
): string {
  if (!rows?.length) {
    return 'FINANCE CLAIM LEDGER: empty — fail closed; do not invent material claims.'
  }
  const lines = rows.slice(0, 36).map((r) => {
    return `- [${r.claim_type}] ${r.metric}: ${r.display} · ${r.wording_rule}`
  })
  return [
    'FINANCE CLAIM LEDGER (Stage C — only assert rows listed; speculative → inference/scenario)',
    'Wording: reported=fact; calculated=from calc ledger; management=labeled; scenario=if-framing; inference=soft.',
    ...lines,
  ].join('\n')
}

/** Evidence chips for user-facing short footer (P1.3) — optional single line. */
export function formatFinanceEvidenceStrengthChip(
  pack: FinanceLivePack | null | undefined
): string {
  const rows = buildFinanceClaimLedger(pack)
  const verified = rows.filter((r) => r.claim_type === 'reported' || r.claim_type === 'calculated').length
  const inferences = rows.filter((r) => r.claim_type === 'inference' || r.claim_type === 'scenario').length
  const gaps = pack?.gaps?.length ?? 0
  return `Evidence: Verified ${verified} · Inferences/scenarios ${inferences} · Gaps ${gaps}`
}

/**
 * Post-write: speculative status language without ledger support.
 */
export function enforceFinanceClaimLedgerContract(input: {
  text: string
  pack?: FinanceLivePack | null
}): { text: string; rewritten: boolean; violations: { code: string; message: string }[] } {
  const original = (input.text ?? '').trim()
  const pack = input.pack ?? null
  const violations: { code: string; message: string }[] = []
  if (!original) return { text: original, rewritten: false, violations }

  const ncd = pack?.facts?.find((f) => f.metric === 'ncd_facility')
  const ncdNotIssued =
    ncd &&
    ncd.corporate_action_status !== 'issued' &&
    ncd.corporate_action_status !== 'completed'

  const out: string[] = []
  let rewrittenAny = false
  let ncdNote = false

  for (const line of original.split('\n')) {
    let L = line

    // Causation without evidence → soft verb only (never mid-sentence parentheses — they garble model prose).
    if (
      /\b(caused by|due to|driven by|because of)\b/i.test(L) &&
      /\b(margin|EBITDA|PAT|revenue)\b/i.test(L) &&
      !/\b(per\s+(?:management|filing|release)|company\s+said|disclosed)\b/i.test(L)
    ) {
      L = L
        .replace(/\bcaused by\b/gi, 'consistent with')
        .replace(/\bdue to\b/gi, 'with')
        .replace(/\bdriven by\b/gi, 'alongside')
        .replace(/\bbecause of\b/gi, 'with')
      if (!/\(inference\)/i.test(L)) {
        L = L.replace(/\.\s*$/, '') + ' (inference — not pack-proven).'
      }
      violations.push({
        code: 'speculative_causation',
        message: 'Causal language without pack support softened to inference.',
      })
      rewrittenAny = true
    }

    // Speculative "unresolved" for already-reconciled PAT / segment mix
    if (
      /\bunresolved\b/i.test(L) &&
      /\b(PAT|margin|mix|discrepanc|anomaly)\b/i.test(L)
    ) {
      const nciOk =
        pack?.facts?.some((f) => f.metric === 'pat_owners' && f.value != null) &&
        pack?.facts?.some((f) => f.metric === 'pat_nci' && f.value != null)
      const segOk =
        pack?.facts?.some(
          (f) => f.metric === 'ebitda_margin' && f.segment !== 'group'
        ) ||
        pack?.fields.some(
          (f) => f.key === 'business_mix' && f.status === 'filled' && /margin/i.test(String(f.value))
        )
      if (nciOk && /\bPAT|profit|₹\s*[\d]/i.test(L)) {
        out.push(
          'PAT owners vs total consol is a verified NCI attribution split in the fact ledger — not an unresolved discrepancy.'
        )
        violations.push({
          code: 'false_unresolved_disclosure',
          message: 'Body called PAT split unresolved while NCI facts are packed.',
        })
        rewrittenAny = true
        continue
      }
      if (segOk && /\b(margin|mix|segment)\b/i.test(L)) {
        out.push(
          'Segment margins / mix are disclosed in the fact ledger — do not label as unresolved; state mix effect if consol Δpp is pack-computed.'
        )
        violations.push({
          code: 'false_unresolved_disclosure',
          message: 'Body called segment mix unresolved while segment facts are packed.',
        })
        rewrittenAny = true
        continue
      }
    }

    // D&A does not "inflate EBITDA" — technical confusion
    if (/\bD\s*&?\s*A\b|\bdepreciation\b/i.test(L) && /\binflat(?:e|es|ing)\s+EBITDA\b/i.test(L)) {
      L =
        'Without cash-flow data it is not possible to determine how much adjusted EBITDA converted into cash after WC, interest, taxes and capex (EBITDA already excludes D&A by definition).'
      violations.push({
        code: 'false_accounting_claim',
        message: 'D&A inflates EBITDA claim rewritten.',
      })
      rewrittenAny = true
    }

    // Adds debt / leverage fact for unissued NCD
    if (
      ncdNotIssued &&
      /\b(NCD|non[-\s]?convertible|debenture)\b/i.test(L) &&
      /\b(adds?\s+to\s+(?:net\s+)?debt|increases?\s+leverage|raises?\s+net\s+debt)\b/i.test(L)
    ) {
      if (!ncdNote) {
        out.push(
          `NCD facility (status=${ncd!.corporate_action_status}) is not issued debt — if fully issued it would add facilities capacity; do not mark as current net debt.`
        )
        ncdNote = true
      }
      violations.push({
        code: 'scenario_as_fact',
        message: 'Unissued NCD debt language rewritten as scenario.',
      })
      rewrittenAny = true
      continue
    }

    out.push(L)
  }

  const text = out.join('\n').trim()
  return { text, rewritten: rewrittenAny || text !== original, violations }
}
