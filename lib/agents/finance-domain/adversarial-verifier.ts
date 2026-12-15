/**
 * Stage D — post-write checklist against the live pack.
 *
 * Product policy (2026-08): NEVER replace a finance essay with an empty control-plane dump.
 * Other assistants answer; Explorer must answer too — rewrites strip unsafe claims while keeping analysis.
 * Verdict "block" is telemetry only for catastrophic figure integrity (USD→₹ crore); still returns revised body.
 * Env FINANCE_VERIFIER=off → pass-through.
 */

import type { FinanceLivePack } from './types'
import { getFinanceCalc } from './calc-service'
import { financePackHasUsableQuote } from './thin-pack'
import { isDecisionAsk } from './claim-contract'

export type FinanceVerifierVerdict = 'pass' | 'revise' | 'block'

export type FinanceVerifierFinding = {
  code: string
  severity: 'critical' | 'high' | 'medium'
  message: string
}

export type FinanceVerifierResult = {
  verdict: FinanceVerifierVerdict
  findings: FinanceVerifierFinding[]
  /** Always a user-facing narrative when input had one — rewritten, never engineering refuse */
  text: string
  rewritten: boolean
}

const USD_TINY_INR =
  /\$\s*[\d,]+(?:\.\d+)?\s*(?:million|mn)\b[^.\n]{0,60}(?:₹|Rs\.?)\s*([\d,]+(?:\.\d+)?)\s*(?:crore|cr\.?)/i

function packNumberSet(pack: FinanceLivePack | null): number[] {
  if (!pack) return []
  const blob = [
    pack.raw_evidence ?? '',
    ...(pack.fields ?? []).map((f) => f.value ?? ''),
    ...(pack.calcs ?? []).map((c) => c.display),
    ...(pack.facts ?? []).map((f) =>
      f.value != null ? String(f.value) : f.raw_value ?? ''
    ),
  ].join(' ')
  const nums: number[] = []
  for (const m of blob.matchAll(/([\d]{1,3}(?:,\d{2,3})+|[\d]+(?:\.\d+)?)/g)) {
    const n = Number(m[1].replace(/,/g, ''))
    if (Number.isFinite(n) && n > 0) nums.push(n)
  }
  return nums
}

/** True if claim roughly matches a pack number (or simple gap of two pack nums). */
function figureHasPackLineage(claim: number, packNums: number[]): boolean {
  if (!packNums.length) return false
  for (const p of packNums) {
    if (Math.abs(p - claim) < 0.6) return true
    if (p > 10 && Math.abs(p - claim) / p < 0.02) return true
  }
  // Allow derived gaps (e.g. EBITDA−PAT) when both endpoints are packed
  for (let i = 0; i < packNums.length; i++) {
    for (let j = i + 1; j < packNums.length; j++) {
      const gap = Math.abs(packNums[i]! - packNums[j]!)
      if (gap > 20 && Math.abs(gap - claim) < 1.5) return true
    }
  }
  return false
}

/**
 * Hostile checklist — fix body in place; always return usable analysis.
 */
export function runFinanceAdversarialVerifier(input: {
  text: string
  message: string
  pack?: FinanceLivePack | null
}): FinanceVerifierResult {
  if (process.env.FINANCE_VERIFIER === 'off') {
    return {
      verdict: 'pass',
      findings: [],
      text: input.text,
      rewritten: false,
    }
  }

  const original = (input.text ?? '').trim()
  const pack = input.pack ?? null
  const findings: FinanceVerifierFinding[] = []
  let body = original
  const packNums = packNumberSet(pack)

  const add = (code: string, severity: FinanceVerifierFinding['severity'], message: string) => {
    if (!findings.some((f) => f.code === code)) {
      findings.push({ code, severity, message })
    }
  }

  // Soft: flag crore claims with no nearby pack lineage — do NOT kill the answer
  const croreClaims = body.matchAll(/(?:₹|Rs\.?)\s*([\d,]+(?:\.\d+)?)\s*(?:crore|cr\.?)/gi)
  for (const m of croreClaims) {
    const n = Number(m[1]?.replace(/,/g, ''))
    if (!Number.isFinite(n) || n < 50) continue
    if (!figureHasPackLineage(n, packNums)) {
      add(
        'figure_not_in_pack',
        'medium',
        `₹${n} crore has weak pack lineage — keep but prefer pack-listed figures.`
      )
    }
  }

  // USD→tiny INR shape — rewrite only
  if (USD_TINY_INR.test(body)) {
    add('usd_inr_misread', 'critical', 'Body pairs $ million with tiny ₹ crore — rewritten.')
    body = body.replace(
      USD_TINY_INR,
      '$[amount] million (company ₹ crore line required — USD not converted via memory)'
    )
  }

  // TA without quote — strip S/R lines, keep rest of analysis
  if (
    /\b(support|resistance|invalidation|accumulate\s+near|entry\s+band)\b/i.test(body) &&
    !financePackHasUsableQuote(pack)
  ) {
    add('ta_without_quote', 'high', 'TA/levels without market quote — lines softened.')
    body = body
      .split('\n')
      .map((L) => {
        if (
          /\b(support|resistance|invalidation)\b/i.test(L) &&
          !/not_retrieved|not established|no independent quote/i.test(L)
        ) {
          return L.replace(
            /\b(precise\s+)?(support|resistance|invalidation|entry\s+band)s?\b[^.\n]{0,80}/gi,
            'levels not established without independent quote (not_retrieved)'
          )
        }
        return L
      })
      .join('\n')
  }

  // Decision without framework — soften language, keep research body
  if (
    isDecisionAsk(input.message) &&
    /\b(buy|sell|accumulate|add|trim|exit)\b/i.test(body) &&
    !financePackHasUsableQuote(pack) &&
    !pack?.fields.some((f) => f.key === 'market_cap' && f.status === 'filled')
  ) {
    add(
      'decision_without_framework',
      'high',
      'Precise accumulate/exit bands without quote/mcap — soften to analysis-only.'
    )
    body = body.replace(
      /\b(buy|sell|accumulate|trim|exit)\b([^.\n]{0,40}(?:band|near|at)\s*₹)/gi,
      'hold research judgment$2'
    )
  }

  // Margin Δ — rewrite to pack calc when available; soften qualitative when not
  const dpp = getFinanceCalc(pack, 'ebitda_margin_delta_pp')
  if (dpp?.result != null) {
    const stated = body.match(/~?\s*([\d]+(?:\.\d+)?)\s*(?:pp|percentage\s*points?)/i)
    if (stated) {
      const s = Number(stated[1])
      if (Number.isFinite(s) && Math.abs(Math.abs(s) - Math.abs(dpp.result)) > 3) {
        add('pp_mismatch', 'high', `Stated ${s}pp vs pack calc ${dpp.result.toFixed(1)}pp — rewritten.`)
        body = body.replace(
          /~?\s*[\d]+(?:\.\d+)?\s*(?:pp|percentage\s*points?)/i,
          `~${Math.abs(dpp.result).toFixed(1)}pp (pack calc)`
        )
      }
    }
  } else if (
    (dpp == null || dpp.refused) &&
    /\bmargin\b/i.test(body) &&
    /\b(compress(?:ed|ion)?|contract(?:ed|ion)?|expand(?:ed|ion)?)\b/i.test(body) &&
    !/prior-period margin is not in the pack|no percentage-point (?:compression|expansion) claim|pp claim refused|Δpp not_retrieved|margin level \(Δpp not established/i.test(
      body
    )
  ) {
    add(
      'pp_without_prior',
      'high',
      'Qualitative margin move without pack Δpp — softened wording.'
    )
    body = body
      .split('\n')
      .map((line) => {
        if (
          /prior-period margin is not in the pack|no percentage-point (?:compression|expansion) claim|pp claim refused/i.test(
            line
          )
        ) {
          return line
        }
        if (
          /\bmargin\b/i.test(line) &&
          /\b(compress(?:ed|ion)?|contract(?:ed|ion)?)\b/i.test(line)
        ) {
          return line.replace(
            /\b(margin\s+)?(compress(?:ed|ion)?|contract(?:ed|ion)?|expand(?:ed|ion)?)\b/gi,
            'margin level'
          )
        }
        return line
      })
      .join('\n')
  }

  // NCD as debt — rewrite, never refuse the whole post
  const ncd = pack?.facts?.find((f) => f.metric === 'ncd_facility')
  if (
    ncd &&
    ncd.corporate_action_status !== 'issued' &&
    ncd.corporate_action_status !== 'completed' &&
    /\bNCD\b/i.test(body) &&
    /\bnet\s+debt\b/i.test(body) &&
    /\b(add|increase|raise|adds?\s+to)\b/i.test(body)
  ) {
    add(
      'ncd_debt_fact',
      'high',
      'Unissued NCD treated as present net debt — rewritten to scenario framing.'
    )
    body = body
      .split('\n')
      .map((line) => {
        if (/\bNCD\b/i.test(line) && /\bnet\s+debt\b/i.test(line)) {
          return line
            .replace(
              /\badds?\s+to\s+(?:net\s+)?debt\b/gi,
              'would add to net debt if fully issued'
            )
            .replace(
              /\bincreases?\s+(?:net\s+)?debt\b/gi,
              'would increase net debt only if issued'
            )
            .replace(
              /\braises?\s+(?:net\s+)?debt\b/gi,
              'would raise debt capacity if issued'
            )
        }
        return line
      })
      .join('\n')
    if (!/if fully issued|if issued/i.test(body) && /\bNCD\b/i.test(body)) {
      body += `\n\nNote: NCD facility (status=${ncd.corporate_action_status ?? 'board_approved'}) is not issued debt yet — treat amount as scenario, not current net debt.`
    }
  }

  // Decorative mega-caps — medium only
  if (
    /\b(Tesla|NVIDIA|Apple|Amazon)\b/i.test(body) &&
    pack?.entity &&
    !MEGA_IN_ENTITY(pack.entity) &&
    !/\b(Tesla|NVIDIA|Apple|Amazon)\b/i.test(pack.raw_evidence ?? '') &&
    !/\bpeer\b/i.test(body)
  ) {
    add('decorative_mega_cap', 'medium', 'Decorative mega-cap without pack peer grounding.')
  }

  const critical = findings.filter((f) => f.severity === 'critical').length
  const high = findings.filter((f) => f.severity === 'high').length
  let verdict: FinanceVerifierVerdict = 'pass'
  // "block" is telemetry when USD integrity fails — body is still the rewritten analysis
  if (critical >= 1) verdict = 'block'
  else if (high >= 1 || findings.length) verdict = 'revise'

  const text = body.trim() || original
  return {
    verdict,
    findings,
    text,
    rewritten: text !== original,
  }
}

function MEGA_IN_ENTITY(entity: string): boolean {
  return /\b(Tesla|NVIDIA|Apple|Amazon)\b/i.test(entity)
}
