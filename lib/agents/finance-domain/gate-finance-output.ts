/**
 * Phase F / Fix-1 / R3 — hard finance output gate.
 * Primary path is the claim↔pack contract rewriter: the BODY is rewritten
 * in place. R3: CORRECTION footer is logs/telemetry only — never user-facing.
 * gatedText === rewrittenText (body authority, no footer).
 * OS: claim ledger + adversarial verifier after core contracts.
 */

import type { FinanceLivePack } from './types'
import type { SupabaseClient } from '@supabase/supabase-js'
import { type ValuationComputeResult } from './compute-valuation'
import {
  enforceFinanceClaimContract,
  type FinanceClaimViolation,
  type FinanceClaimViolationCode,
} from './claim-contract'
import { enforceFinanceClaimLedgerContract } from './claim-ledger'
import { runFinanceAdversarialVerifier } from './adversarial-verifier'
import { enforceFinanceFinalQualityContract } from './final-quality-contract'

export type FinanceGateViolation = FinanceClaimViolation

export type FinanceGateResult = {
  gateRunId: string
  policyVersion: 'finance-implementation-5'
  deploymentSha: string
  ok: boolean
  violations: FinanceGateViolation[]
  /**
   * User-facing text = rewritten body only (R3: never append CORRECTION footer).
   * Alias of rewrittenText for persist/stream paths.
   */
  gatedText: string
  /** Rewritten body only — user-facing authority, no footer */
  rewrittenText: string
  /** True when the contract changed the body */
  rewritten: boolean
  /** Telemetry / logs only — never stream or persist into narrative fields */
  correctionFooter: string | null
  compute: ValuationComputeResult | null
  /** pass | revise | block from adversarial verifier */
  verifierVerdict?: 'pass' | 'revise' | 'block'
}

/**
 * Scan model prose against pack + deterministic compute and REWRITE it.
 */
export function gateFinanceValuationOutput(input: {
  text: string
  message: string
  pack?: FinanceLivePack | null
}): FinanceGateResult {
  const gateRunId = crypto.randomUUID()
  const deploymentSha =
    process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GIT_COMMIT_SHA ?? 'unknown'
  const contract = enforceFinanceClaimContract(input)
  const ledger = enforceFinanceClaimLedgerContract({
    text: contract.text,
    pack: input.pack,
  })
  const violations: FinanceGateViolation[] = [...contract.violations]
  for (const v of ledger.violations) {
    violations.push({
      code: v.code as FinanceClaimViolationCode,
      message: v.message,
      severity: 'high',
    })
  }

  const verified = runFinanceAdversarialVerifier({
    text: ledger.text,
    message: input.message,
    pack: input.pack,
  })
  for (const f of verified.findings) {
    violations.push({
      code: (f.code === 'decorative_mega_cap'
        ? 'verifier_block'
        : f.code) as FinanceClaimViolationCode,
      message: f.message,
      severity: f.severity === 'medium' ? 'high' : f.severity,
    })
  }

  const quality = enforceFinanceFinalQualityContract(verified.text)
  for (const finding of quality.violations) {
    violations.push({
      code: finding.code,
      message: finding.message,
      severity: finding.severity,
    })
  }
  const text = quality.text
  const rewritten =
    contract.rewritten || ledger.rewritten || verified.rewritten || quality.rewritten || text !== (input.text ?? '').trim()
  const ok = violations.length === 0 && verified.verdict === 'pass'
  const correctionFooter = ok
    ? null
    : formatFinanceGateCorrection(violations, contract.compute)

  return {
    gateRunId,
    policyVersion: 'finance-implementation-5',
    deploymentSha,
    ok,
    violations,
    gatedText: text,
    rewrittenText: text,
    rewritten,
    correctionFooter,
    compute: contract.compute,
    verifierVerdict: verified.verdict,
  }
}

export function formatFinanceGateCorrection(
  violations: FinanceGateViolation[],
  compute: ValuationComputeResult | null
): string {
  const lines = [
    'CORRECTION (finance output gate — treat as authoritative over any conflicting prose above):',
  ]
  for (const v of violations) {
    lines.push(`- [${v.code}] ${v.message}`)
  }
  if (
    compute?.refuseEvMultiple ||
    violations.some((v) => v.code === 'invented_ev_multiple')
  ) {
    lines.push(
      '- Do not use EV/EBITDA or invented Nx bands until market_cap (and net_debt for full EV) are retrieved.'
    )
  }
  if (
    compute?.refusePeerMultiples ||
    violations.some((v) => v.code === 'invented_peer_multiple')
  ) {
    lines.push('- Do not cite invented peer multiples; peers were not_retrieved.')
  }
  if (violations.some((v) => v.code === 'false_absence')) {
    lines.push(
      '- Gaps are RESULTS MISS / not_retrieved after search — never "not filed / not indexed / pull BSE yourself".'
    )
  }
  if (violations.some((v) => v.code === 'price_levels_without_quote')) {
    lines.push(
      '- No precise entry/support/resistance/invalidation ₹ bands when independent quote is not_retrieved.'
    )
  }
  if (violations.some((v) => v.code === 'fake_ta_from_range')) {
    lines.push(
      '- 52-week high/low is range context only — not established support/resistance or accumulation.'
    )
  }
  if (violations.some((v) => v.code === 'stale_proof_point')) {
    lines.push(
      '- Do not call an already-reported quarter the "next proof point".'
    )
  }
  lines.push(
    '- Listing: follow LISTING FACT / registry — unknown ≠ unlisted; listed ≠ "no live quote".'
  )
  lines.push(
    '- Gaps are not_retrieved after search, not proof the company withheld disclosure.'
  )
  return lines.join('\n')
}

/** Apply gate; returns rewritten text always (unchanged if ok). */
export function applyFinanceOutputGate(input: {
  text: string
  message: string
  pack?: FinanceLivePack | null
}): FinanceGateResult {
  return gateFinanceValuationOutput(input)
}

/**
 * Agent persist helper — gate flattened prose; return input_context patch.
 * correctionFooter is for logs only; narrative fields use rewritten body.
 */
export function financeOutputGateForPersist(input: {
  text: string
  message: string
  pack?: FinanceLivePack | null
  /** Skip when agent has no finance capability this turn */
  enabled?: boolean
}): {
  ok: boolean
  violations: FinanceGateViolation[]
  correctionFooter: string | null
  inputContextFields: Record<string, unknown>
  gateRunId?: string
  policyVersion?: string
  deploymentSha?: string
} {
  if (input.enabled === false) {
    return { ok: true, violations: [], correctionFooter: null, inputContextFields: {} }
  }
  const result = applyFinanceOutputGate({
    text: input.text,
    message: input.message,
    pack: input.pack,
  })
  if (result.ok) {
    return {
      ok: true,
      violations: [],
      correctionFooter: null,
      inputContextFields: {
        finance_output_gate: {
          ok: true,
          violations: [],
          gate_run_id: result.gateRunId,
          policy_version: result.policyVersion,
          deployment_sha: result.deploymentSha,
        },
      },
      gateRunId: result.gateRunId,
      policyVersion: result.policyVersion,
      deploymentSha: result.deploymentSha,
    }
  }
  // Log-only footer reference in input_context; never append to narrative
  if (result.correctionFooter) {
    console.warn(
      `[finance-output-gate] violations=${result.violations.map((v) => v.code).join(',')} footer_len=${result.correctionFooter.length}`
    )
  }
  return {
    ok: false,
    violations: result.violations,
    correctionFooter: result.correctionFooter,
    inputContextFields: {
      finance_output_gate: {
        gate_run_id: result.gateRunId,
        policy_version: result.policyVersion,
        deployment_sha: result.deploymentSha,
        ok: false,
        rewritten: result.rewritten,
        violations: result.violations.map((v) => ({
          code: v.code,
          severity: v.severity,
          message: v.message,
        })),
        correction_footer_logged: Boolean(result.correctionFooter),
      },
    },
    gateRunId: result.gateRunId,
    policyVersion: result.policyVersion,
    deploymentSha: result.deploymentSha,
  }
}

export async function persistFinanceOutputGateRun(
  supabase: SupabaseClient,
  input: {
    gateRunId: string
    userId: string
    ideaId?: string | null
    agent: string
    resultOk: boolean
    violations: FinanceGateViolation[]
    pack?: FinanceLivePack | null
    policyVersion?: string
    deploymentSha?: string
  }
): Promise<void> {
  const { error } = await supabase.from('finance_output_gate_runs').insert({
    gate_run_id: input.gateRunId,
    user_id: input.userId,
    idea_id: input.ideaId ?? null,
    agent: input.agent,
    policy_version: input.policyVersion ?? 'finance-implementation-2',
    deployment_sha: input.deploymentSha ?? 'unknown',
    retrieval_trace_id: input.pack?.retrieval_trace_id ?? null,
    primary_authority_state: input.pack?.primary_authority_state ?? 'primary_not_verified',
    ok: input.resultOk,
    violation_codes: input.violations.map((violation) => violation.code),
  })
  if (error) console.error('[finance-output-gate] persist run failed:', error.message)
}

/**
 * Rewrite a single narrative field through the claim contract.
 * R3: never append CORRECTION footer to user-facing narrative.
 */
export function rewriteFinanceNarrative(
  narrative: string,
  input: {
    message: string
    pack?: FinanceLivePack | null
    /** Ignored for user-facing text (R3 footer death) — kept for call-site compat */
    correctionFooter?: string | null
  }
): string {
  const gated = applyFinanceOutputGate({
    text: narrative ?? '',
    message: input.message,
    pack: input.pack,
  })
  return gated.rewrittenText || (narrative ?? '')
}

/** FI2: sanitize every user-visible string in a structured agent output. */
export function rewriteFinanceObjectNarrativesInPlace(
  value: unknown,
  input: { message: string; pack?: FinanceLivePack | null }
): void {
  if (!value || typeof value !== 'object') return
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const item = value[index]
      if (typeof item === 'string') value[index] = rewriteFinanceNarrative(item, input)
      else rewriteFinanceObjectNarrativesInPlace(item, input)
    }
    return
  }
  const record = value as Record<string, unknown>
  for (const [key, item] of Object.entries(record)) {
    if (typeof item === 'string') {
      if (/^(id|idea_id|source_url|url|created_at|updated_at)$/i.test(key)) continue
      record[key] = rewriteFinanceNarrative(item, input)
    } else {
      rewriteFinanceObjectNarrativesInPlace(item, input)
    }
  }
}

/**
 * @deprecated R3 — footer must not be appended to user-facing narrative.
 * Kept as a no-op that returns narrative unchanged (ignores footer).
 */
export function appendFinanceGateCorrection(
  narrative: string,
  _correctionFooter: string | null
): string {
  return narrative
}
