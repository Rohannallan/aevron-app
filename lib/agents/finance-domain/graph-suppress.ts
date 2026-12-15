/**
 * P2 — Graph connection suppression by decision-impact score.
 * Decorative Tesla/NVIDIA links without entity relevance get suppressed.
 */

export type GraphConnectionCandidate = {
  label: string
  /** Optional concept / entity ids */
  id?: string
  /** Why linked */
  reason?: string
}

export type GraphConnectionScored = GraphConnectionCandidate & {
  impact: number
  keep: boolean
  suppress_reason?: string
}

const MEGA_CAPS = /\b(Tesla|NVIDIA|NVDA|TSLA|Apple|Amazon|Microsoft|Google|Alphabet|Meta)\b/i

/**
 * Score 0–1 how much a connection should appear in a finance reply.
 */
export function scoreFinanceGraphConnection(input: {
  candidate: GraphConnectionCandidate
  entity: string | null | undefined
  message: string
  evidenceSnippet?: string
}): GraphConnectionScored {
  const { candidate, entity, message, evidenceSnippet = '' } = input
  const label = candidate.label ?? ''
  const blob = `${label} ${candidate.reason ?? ''}`.toLowerCase()
  const evidence = `${evidenceSnippet} ${message}`.toLowerCase()
  const entTokens = (entity ?? '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 3)

  let impact = 0.35

  // Direct entity token overlap
  if (entTokens.some((t) => blob.includes(t))) impact += 0.4

  // Named in evidence / ask
  if (label.length > 2 && evidence.includes(label.toLowerCase())) impact += 0.25

  // Sector / peer language
  if (/\b(peer|competitor|sector|supplier|customer|comparable)\b/i.test(blob + message)) {
    impact += 0.15
  }

  // Decision-impact words in reason
  if (/\b(valuation|margin|regulation|tariff|demand|risk|catalyst)\b/i.test(blob)) {
    impact += 0.15
  }

  // Decorative mega-cap without entity being them and not in evidence
  if (MEGA_CAPS.test(label) && !MEGA_CAPS.test(entity ?? '')) {
    if (!MEGA_CAPS.test(evidenceSnippet) && !MEGA_CAPS.test(message)) {
      impact -= 0.5
      return {
        ...candidate,
        impact: Math.max(0, Math.min(1, impact)),
        keep: false,
        suppress_reason: 'decorative_mega_cap_without_evidence',
      }
    }
  }

  impact = Math.max(0, Math.min(1, impact))
  const keep = impact >= 0.45
  return {
    ...candidate,
    impact,
    keep,
    suppress_reason: keep ? undefined : 'below_decision_impact_threshold',
  }
}

export function filterFinanceGraphConnections(
  candidates: GraphConnectionCandidate[],
  opts: {
    entity?: string | null
    message: string
    evidenceSnippet?: string
    maxKeep?: number
  }
): GraphConnectionScored[] {
  const scored = candidates.map((c) =>
    scoreFinanceGraphConnection({
      candidate: c,
      entity: opts.entity,
      message: opts.message,
      evidenceSnippet: opts.evidenceSnippet,
    })
  )
  return scored
    .filter((c) => c.keep)
    .sort((a, b) => b.impact - a.impact)
    .slice(0, opts.maxKeep ?? 2)
}

/** Prompt rule for model graph edges */
export function formatFinanceGraphSuppressBlock(): string {
  return [
    'GRAPH CONNECTIONS (impact-gated):',
    '- At most 2 connected thoughts; only if decision-impact score is high (valuation, risk, catalyst, peer with pack evidence).',
    '- Suppress decorative Tesla/NVIDIA/Apple-style links unless the entity is them or they appear as sourced peers in the pack.',
    '- Prefer graph edges that change a measure-next or falsifier.',
  ].join('\n')
}
