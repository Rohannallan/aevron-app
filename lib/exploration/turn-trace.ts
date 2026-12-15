import type { ExplorerClaimRecord, ExplorerTurnDiagnostics } from './turn-diagnostics'

/**
 * Request-scoped collector for one turn attempt. Constructed inside
 * runExplorerTurn's stream (never a module-level singleton) so concurrent
 * turns cannot read or overwrite each other's trace.
 *
 * Everything here is metadata: ids, counts, short labels, URLs. Claim text,
 * quotes, prompts, responses and reasoning must never be recorded.
 */
export class TurnTrace {
  model: string
  provider: string
  version: string
  route: string
  tools: string[] = []
  retrieval: {
    requested: number
    returned: number
    sourceIds: string[]
    reasons: { id: string; reason: string }[]
  } = { requested: 0, returned: 0, sourceIds: [], reasons: [] }
  /** URLs only — never fetched page bodies or search excerpts. */
  webSources: string[] = []
  classifierMode?: string
  challengeVerdict?: string
  verification: {
    status: ExplorerTurnDiagnostics['verification']['status']
    checks: string[]
    claims: ExplorerClaimRecord[]
  } = { status: 'not_run', checks: [], claims: [] }
  repetition: { detected: boolean; repaired: boolean } = { detected: false, repaired: false }
  timing: { totalMs: number; firstTokenMs?: number } = { totalMs: 0 }
  tokens: { input?: number; output?: number; cached?: number } = {}

  constructor(input: { model: string; provider: string; version: string; route: string }) {
    this.model = input.model
    this.provider = input.provider
    this.version = input.version
    this.route = input.route
  }

  recordTool(name: string): void {
    const trimmed = name.trim()
    if (trimmed && !this.tools.includes(trimmed)) this.tools.push(trimmed)
  }

  recordWebSource(url: string): void {
    const trimmed = url.trim()
    if (trimmed && !this.webSources.includes(trimmed) && this.webSources.length < 40) {
      this.webSources.push(trimmed)
    }
  }

  recordRetrieval(requested: number, sources: { id: string; reason?: string | null }[]): void {
    this.retrieval = {
      requested,
      returned: sources.length,
      sourceIds: sources.map((source) => source.id),
      reasons: sources.flatMap((source) => source.reason ? [{ id: source.id, reason: source.reason }] : []),
    }
  }

  /** Replaces the set: the last mapping wins, so persisted claims describe the final answer. */
  recordVerificationClaims(claims: ExplorerClaimRecord[]): void {
    this.verification.claims = claims
  }

  toDiagnostics(): ExplorerTurnDiagnostics {
    return {
      model: this.model, provider: this.provider, version: this.version, route: this.route,
      tools: [...this.tools],
      retrieval: { requested: this.retrieval.requested, returned: this.retrieval.returned,
        sourceIds: [...this.retrieval.sourceIds], reasons: this.retrieval.reasons.map((entry) => entry.reason) },
      verification: { status: this.verification.status, checks: [...this.verification.checks],
        claims: [...this.verification.claims] },
      repetition: { ...this.repetition },
      timing: { ...this.timing },
      tokens: { ...this.tokens },
      webSources: [...this.webSources],
      classifierMode: this.classifierMode,
      challengeVerdict: this.challengeVerdict,
    }
  }
}
