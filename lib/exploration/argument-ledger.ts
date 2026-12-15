import type {
  SessionTension,
  SessionTensionDelta,
  SessionTensionStatus,
} from '@/app/agents/explorer-types'

const TERMINAL_STATUSES = new Set<SessionTensionStatus>([
  'resolved',
  'rejected',
  'superseded',
])

function clean(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const normalized = value.trim().replace(/\s+/g, ' ')
  return normalized || null
}

function stableHash(value: string): string {
  let hash = 2166136261
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}

function tensionIdentity(input: Pick<SessionTensionDelta, 'summary' | 'premise_a' | 'premise_b'>): string {
  return [input.summary, input.premise_a ?? '', input.premise_b ?? '']
    .map((part) => clean(part)?.toLocaleLowerCase() ?? '')
    .join('|')
}

function hasChallengeEvidence(tension: SessionTension): boolean {
  return Boolean(
    tension.premise_a &&
      tension.premise_b &&
      tension.shared_scope &&
      tension.decision_relevance &&
      tension.evidence?.length === 2 &&
      tension.assessment?.version === 'source-scope-v1' &&
      tension.assessment.verdict === 'eligible' &&
      tension.assessment.evidenceValid && tension.assessment.sameScope &&
      tension.assessment.logicallyIncompatible === true && tension.assessment.currentlyRelevant
  )
}

function normalizeStatus(status: unknown): SessionTensionStatus {
  switch (status) {
    case 'active':
    case 'resolved':
    case 'rejected':
    case 'superseded':
    case 'reopened':
      return status
    default:
      return 'proposed'
  }
}

function normalizeTension(
  input: SessionTensionDelta | SessionTension,
  turnNumber: number | null,
  fallback?: SessionTension
): SessionTension | null {
  if (!input || typeof input !== 'object') return null
  const summary = clean(input.summary)
  if (!summary) return null

  const identity = tensionIdentity(input)
  const requestedStatus = normalizeStatus(input.status ?? fallback?.status)
  const candidate: SessionTension = {
    id: clean(input.id) ?? fallback?.id ?? `tension_${stableHash(identity)}`,
    summary,
    premise_a: clean(input.premise_a) ?? fallback?.premise_a ?? null,
    premise_b: clean(input.premise_b) ?? fallback?.premise_b ?? null,
    shared_scope: clean(input.shared_scope) ?? fallback?.shared_scope ?? null,
    decision_relevance:
      clean(input.decision_relevance) ?? fallback?.decision_relevance ?? null,
    status: requestedStatus,
    introduced_at_turn: fallback?.introduced_at_turn ??
      ('introduced_at_turn' in input ? input.introduced_at_turn : turnNumber),
    updated_at_turn: turnNumber ?? fallback?.updated_at_turn ?? null,
    resolution_note: clean(input.resolution_note) ?? fallback?.resolution_note ?? null,
    evidence: input.evidence ?? fallback?.evidence,
    assessment: input.assessment ?? fallback?.assessment,
  }

  // A challenge cannot become active merely because a model labelled it so.
  // It needs two premises, a shared scope, and present decision relevance.
  if ((candidate.status === 'active' || candidate.status === 'reopened') && !hasChallengeEvidence(candidate)) {
    candidate.status = 'proposed'
  }

  if (TERMINAL_STATUSES.has(candidate.status) && !candidate.resolution_note) {
    candidate.status = fallback?.status ?? 'proposed'
  }

  return candidate
}

export function normalizeSessionTensions(
  tensions: SessionTension[] | null | undefined,
  legacyContradictions: string[] | null | undefined
): SessionTension[] {
  const normalized: SessionTension[] = []
  const seen = new Set<string>()

  for (const tension of Array.isArray(tensions) ? tensions : []) {
    if (!tension || typeof tension !== 'object') continue
    const item = normalizeTension(tension, tension.updated_at_turn ?? null)
    if (!item || seen.has(item.id)) continue
    seen.add(item.id)
    normalized.push(item)
  }

  // Old rows did not contain enough evidence to justify an active challenge.
  // Preserve them as proposals so they remain inspectable but are not injected
  // into every subsequent response as unresolved fact.
  for (const summary of Array.isArray(legacyContradictions) ? legacyContradictions : []) {
    if (normalized.some((item) => clean(item.summary)?.toLowerCase() === clean(summary)?.toLowerCase())) continue
    const item = normalizeTension({ summary, status: 'proposed' }, null)
    if (!item || seen.has(item.id)) continue
    seen.add(item.id)
    normalized.push(item)
  }

  return normalized
}

export function mergeSessionTensions(
  existing: SessionTension[],
  updates: SessionTensionDelta[] | undefined,
  legacyAdditions: string[] | undefined,
  turnNumber: number | null = null
): SessionTension[] {
  const merged = normalizeSessionTensions(existing, [])
  const byId = new Map(merged.map((item) => [item.id, item]))
  const byIdentity = new Map(
    merged.map((item) => [tensionIdentity(item), item.id])
  )

  const candidates: SessionTensionDelta[] = [
    ...(Array.isArray(updates) ? updates : []),
    ...(Array.isArray(legacyAdditions) ? legacyAdditions : []).map((summary) => ({ summary, status: 'proposed' as const })),
  ]

  for (const update of candidates) {
    if (!update || typeof update !== 'object' || !clean(update.summary)) continue
    const explicitId = clean(update.id)
    const identity = tensionIdentity(update)
    const summaryMatch = [...byId.values()].find(
      (item) => clean(item.summary)?.toLowerCase() === clean(update.summary)?.toLowerCase()
    )
    const existingId = (explicitId && byId.has(explicitId) ? explicitId : undefined) ??
      byIdentity.get(identity) ?? summaryMatch?.id
    const previous = existingId ? byId.get(existingId) : undefined
    const next = normalizeTension(update, turnNumber, previous)
    if (!next) continue
    if (previous) next.id = previous.id

    if (previous && TERMINAL_STATUSES.has(previous.status)) {
      const explicitlyReopened = update.status === 'reopened' && hasChallengeEvidence(next) &&
        Boolean(clean(update.resolution_note)) &&
        update.resolution_note !== previous.resolution_note &&
        next.evidence?.some((ref) => !previous.evidence?.some((old) =>
          old.sourceId === ref.sourceId && old.contentHash === ref.contentHash && old.quote === ref.quote)) &&
        (next.premise_a !== previous.premise_a || next.premise_b !== previous.premise_b || next.shared_scope !== previous.shared_scope)
      if (!explicitlyReopened && !TERMINAL_STATUSES.has(next.status)) continue
    }

    byId.set(next.id, next)
    byIdentity.set(identity, next.id)
  }

  return [...byId.values()]
}

export function activeSessionTensions(tensions: SessionTension[]): SessionTension[] {
  return tensions.filter(
    (tension) =>
      (tension.status === 'active' || tension.status === 'reopened') &&
      hasChallengeEvidence(tension)
  )
}

export function closedSessionTensions(tensions: SessionTension[]): SessionTension[] {
  return tensions.filter((tension) => TERMINAL_STATUSES.has(tension.status))
}

export function serializeArgumentLedger(tensions: SessionTension[]): string | null {
  const active = activeSessionTensions(tensions)
  const closed = closedSessionTensions(tensions)
  const proposed = tensions.filter((item) => item.status === 'proposed').slice(-5)
  if (active.length === 0 && closed.length === 0 && proposed.length === 0) return null

  const sections: string[] = ['SESSION ARGUMENT LEDGER']
  if (proposed.length > 0) sections.push(
    'UNVALIDATED CANDIDATES — not established contradictions; assess only if relevant:\n' +
      proposed.map((item) => `- [${item.id}] ${item.summary}`).join('\n')
  )
  if (active.length > 0) {
    sections.push(
      'ACTIVE — challenge only if still relevant to the current message:\n' +
        active
          .map(
            (item) =>
              `- [${item.id}] ${item.summary}\n  A: ${item.premise_a}\n  B: ${item.premise_b}\n  Shared scope: ${item.shared_scope}\n  Why it matters now: ${item.decision_relevance}`
          )
          .join('\n')
    )
  }
  if (closed.length > 0) {
    sections.push(
      'RESOLVED OR REJECTED — do not reopen without materially new evidence:\n' +
        closed
          .map((item) => `- [${item.id}; ${item.status}] ${item.summary}: ${item.resolution_note}`)
          .join('\n')
    )
  }
  return sections.join('\n\n')
}
