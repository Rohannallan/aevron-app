import type { SupabaseClient } from '@supabase/supabase-js'

/** Outcome of one floor-mandated claim. Never accompanied by claim text, quote or span. */
export type ExplorerClaimVerdict = 'supported' | 'partially_supported' | 'unsupported' |
  'source_missing' | 'verification_unavailable' | 'removed_from_final'
export type ExplorerClaimRecord = { claimId: string; verdict: ExplorerClaimVerdict }

/** A closed metadata schema: never pass prompt, response, provider errors or reasoning here. */
export type ExplorerTurnDiagnostics = {
  model: string
  provider: string
  version: string
  route: string
  tools: string[]
  /** reasons: short selection labels only (e.g. same_scope_supports), never idea text. */
  retrieval: { requested: number; returned: number; sourceIds: string[]; reasons?: string[] }
  verification: { status: 'not_run' | 'passed' | 'flagged' | 'unavailable'; checks: string[]
    claims?: ExplorerClaimRecord[] }
  repetition: { detected: boolean; repaired: boolean }
  timing: { totalMs: number; firstTokenMs?: number }
  tokens: { input?: number; output?: number; cached?: number }
  /** Cited web URLs (origin + path only) — never page text or excerpts. */
  webSources?: string[]
  classifierMode?: string
  challengeVerdict?: string
}

const label = (value: string) => value.replace(/[^a-zA-Z0-9_.:/ -]/g, '').slice(0, 96)
const shortLabel = (value: string) => value.replace(/[^a-zA-Z0-9_.:-]/g, '').slice(0, 40)
const count = (value: number | undefined) => value === undefined ? undefined : Math.max(0, Math.round(Number.isFinite(value) ? value : 0))
const CLAIM_VERDICTS = new Set<ExplorerClaimVerdict>(['supported', 'partially_supported', 'unsupported',
  'source_missing', 'verification_unavailable', 'removed_from_final'])
/** Origin + path only: query strings and fragments may carry user-identifying data. */
const webSource = (value: string): string | null => {
  try {
    const url = new URL(value.trim())
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return `${url.protocol}//${url.hostname.toLowerCase()}${url.pathname}`.slice(0, 200)
  } catch { return null }
}
export function sanitizeExplorerDiagnostics(input: ExplorerTurnDiagnostics): ExplorerTurnDiagnostics {
  const reasons = input.retrieval.reasons?.slice(0, 40).map(shortLabel).filter(Boolean)
  const claims = input.verification.claims?.filter((claim) => CLAIM_VERDICTS.has(claim.verdict))
    .slice(0, 100).map((claim) => ({ claimId: shortLabel(claim.claimId), verdict: claim.verdict }))
  const webSources = input.webSources?.map(webSource).filter((url): url is string => Boolean(url)).slice(0, 20)
  return {
    model: label(input.model), provider: label(input.provider), version: label(input.version), route: label(input.route),
    tools: input.tools.slice(0, 40).map(label),
    retrieval: { requested: count(input.retrieval.requested) ?? 0, returned: count(input.retrieval.returned) ?? 0,
      sourceIds: input.retrieval.sourceIds.filter(id => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 100),
      ...(reasons?.length ? { reasons } : {}) },
    verification: { status: input.verification.status, checks: input.verification.checks.slice(0, 40).map(label),
      ...(claims?.length ? { claims } : {}) },
    repetition: { detected: Boolean(input.repetition.detected), repaired: Boolean(input.repetition.repaired) },
    timing: { totalMs: count(input.timing.totalMs) ?? 0, firstTokenMs: count(input.timing.firstTokenMs) },
    tokens: { input: count(input.tokens.input), output: count(input.tokens.output), cached: count(input.tokens.cached) },
    ...(webSources?.length ? { webSources } : {}),
    ...(input.classifierMode ? { classifierMode: shortLabel(input.classifierMode) } : {}),
    ...(input.challengeVerdict ? { challengeVerdict: shortLabel(input.challengeVerdict) } : {}),
  }
}

export async function recordExplorerTurnDiagnostics(supabase: SupabaseClient, input: {
  sessionId: string; userId: string; assistantMessageId: string; attempt: number; diagnostics: ExplorerTurnDiagnostics
}): Promise<boolean> {
  const { error } = await supabase.from('explorer_turn_diagnostics').upsert({
    session_id: input.sessionId, user_id: input.userId, assistant_message_id: input.assistantMessageId,
    attempt: Math.max(1, Math.floor(input.attempt)), metadata: sanitizeExplorerDiagnostics(input.diagnostics),
  }, { onConflict: 'assistant_message_id,attempt' })
  return !error
}
