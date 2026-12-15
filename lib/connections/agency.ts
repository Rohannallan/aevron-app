import { FAMILY_EDGE_TYPES } from '@/lib/connections/sort-connections-for-display'

/** Days before Tagger/Connector may re-propose a user-dismissed pair. */
export const CONNECTION_DISMISS_COOLDOWN_DAYS = 30

/** Days a theme block stays active after dismiss clusters. */
export const CONNECTION_THEME_BLOCK_DAYS = 21

/** Default Connector archive floor; raised when aggressiveness drops (pickier). */
export const DEFAULT_CONNECTION_AGGRESSIVENESS = 1

export type ConnectionAgencyAction =
  | 'connection.helpful'
  | 'connection.dismiss'
  | 'connection.restore'
  | 'connection.form'
  | 'connection.pin'
  | 'connection.unpin'
  | 'connection.rewire'
  | 'connection.reparent'
  | 'connection.insight_edit'
  | 'connection.exclude'
  | 'connection.include'

export type ConnectionDismissReason =
  | 'wrong_pair'
  | 'weak_insight'
  | 'not_useful_now'

export type DismissedPairPrior = {
  key: string
  until: string
  themes?: string[]
}

export type BoostedPairPrior = {
  key: string
  /** Relative weight: form ≈ 2, pin ≈ 1.5, helpful ≈ 1.1 */
  weight: number
  themes?: string[]
}

export type ThemeBlockPrior = {
  theme: string
  until: string
  count: number
}

export type ThemeBoostPrior = {
  theme: string
  weight: number
}

export type ClaimVerdict = 'keep' | 'kill'

export type ClaimPriorSource = 'implication' | 'synthesis' | 'thread_entailed'

export type ClaimPrior = {
  key: string
  claim: string
  at: string
  source: ClaimPriorSource
  source_id?: string | null
}

export type ConnectionPriors = {
  dismissed_pairs: DismissedPairPrior[]
  boosted_pairs: BoostedPairPrior[]
  /**
   * How eager Connector is to keep mid-band edges (0.55–1.2).
   * Lower = pickier (higher effective archive threshold).
   */
  aggressiveness: number
  theme_blocks: ThemeBlockPrior[]
  theme_boosts: ThemeBoostPrior[]
  /** Soft flag after a dismiss cluster — Connector logs + stays picky without freezing. */
  recalibrating_until?: string | null
  /** Premise-pair keys whose C the thinker killed — do not re-surface. */
  killed_claims: ClaimPrior[]
  /** Premise-pair keys whose C the thinker kept — may become live_question. */
  accepted_claims: ClaimPrior[]
  updated_at: string
}

/** Canonical undirected pair key (sorted UUIDs). */
export function connectionPairKey(ideaA: string, ideaB: string): string {
  const a = ideaA.trim().toLowerCase()
  const b = ideaB.trim().toLowerCase()
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

/** Kill key for a thread-scoped entailed claim row. */
export function threadEntailedClaimKey(entailedClaimId: string): string {
  return `thread_entailed:${entailedClaimId.trim()}`
}

export function isFamilyRelationship(relationshipType: string | null | undefined): boolean {
  return FAMILY_EDGE_TYPES.has(relationshipType ?? '')
}

function clampAggressiveness(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_CONNECTION_AGGRESSIVENESS
  return Math.min(1.2, Math.max(0.55, n))
}

function normalizeTheme(theme: string): string {
  return theme.trim().toLowerCase()
}

export const MAX_KILLED_CLAIMS = 200
export const MAX_ACCEPTED_CLAIMS = 100

export function synthesisClaimKey(synthesisId: string): string {
  return `synthesis:${synthesisId.trim()}`
}

function parseClaimPriors(raw: unknown): ClaimPrior[] {
  if (!Array.isArray(raw)) return []
  const out: ClaimPrior[] = []
  for (const p of raw) {
    if (!p || typeof p !== 'object') continue
    const row = p as Record<string, unknown>
    if (typeof row.key !== 'string' || typeof row.claim !== 'string') continue
    const source =
      row.source === 'synthesis' ||
      row.source === 'implication' ||
      row.source === 'thread_entailed'
        ? row.source
        : 'implication'
    out.push({
      key: row.key,
      claim: row.claim,
      at: typeof row.at === 'string' ? row.at : new Date(0).toISOString(),
      source,
      source_id: typeof row.source_id === 'string' ? row.source_id : null,
    })
  }
  return out
}

export function parseConnectionPriors(raw: unknown): ConnectionPriors {
  if (!raw || typeof raw !== 'object') {
    return {
      dismissed_pairs: [],
      boosted_pairs: [],
      aggressiveness: DEFAULT_CONNECTION_AGGRESSIVENESS,
      theme_blocks: [],
      theme_boosts: [],
      recalibrating_until: null,
      killed_claims: [],
      accepted_claims: [],
      updated_at: new Date(0).toISOString(),
    }
  }
  const obj = raw as Record<string, unknown>
  const pairs = Array.isArray(obj.dismissed_pairs) ? obj.dismissed_pairs : []
  const dismissed_pairs: DismissedPairPrior[] = []
  for (const p of pairs) {
    if (!p || typeof p !== 'object') continue
    const row = p as Record<string, unknown>
    if (typeof row.key !== 'string' || typeof row.until !== 'string') continue
    dismissed_pairs.push({
      key: row.key,
      until: row.until,
      themes: Array.isArray(row.themes)
        ? row.themes.filter((t): t is string => typeof t === 'string')
        : undefined,
    })
  }
  const boosts = Array.isArray(obj.boosted_pairs) ? obj.boosted_pairs : []
  const boosted_pairs: BoostedPairPrior[] = []
  for (const p of boosts) {
    if (!p || typeof p !== 'object') continue
    const row = p as Record<string, unknown>
    if (typeof row.key !== 'string') continue
    const weight = typeof row.weight === 'number' && Number.isFinite(row.weight) ? row.weight : 1
    boosted_pairs.push({
      key: row.key,
      weight,
      themes: Array.isArray(row.themes)
        ? row.themes.filter((t): t is string => typeof t === 'string')
        : undefined,
    })
  }

  const theme_blocks: ThemeBlockPrior[] = []
  const rawBlocks = Array.isArray(obj.theme_blocks) ? obj.theme_blocks : []
  for (const b of rawBlocks) {
    if (!b || typeof b !== 'object') continue
    const row = b as Record<string, unknown>
    if (typeof row.theme !== 'string' || typeof row.until !== 'string') continue
    theme_blocks.push({
      theme: normalizeTheme(row.theme),
      until: row.until,
      count:
        typeof row.count === 'number' && Number.isFinite(row.count)
          ? Math.max(1, Math.floor(row.count))
          : 1,
    })
  }

  const theme_boosts: ThemeBoostPrior[] = []
  const rawBoosts = Array.isArray(obj.theme_boosts) ? obj.theme_boosts : []
  for (const b of rawBoosts) {
    if (!b || typeof b !== 'object') continue
    const row = b as Record<string, unknown>
    if (typeof row.theme !== 'string') continue
    const weight =
      typeof row.weight === 'number' && Number.isFinite(row.weight) ? row.weight : 1
    theme_boosts.push({ theme: normalizeTheme(row.theme), weight })
  }

  return {
    dismissed_pairs,
    boosted_pairs,
    aggressiveness: clampAggressiveness(
      typeof obj.aggressiveness === 'number'
        ? obj.aggressiveness
        : DEFAULT_CONNECTION_AGGRESSIVENESS
    ),
    theme_blocks,
    theme_boosts: theme_boosts.slice(0, 40),
    recalibrating_until:
      typeof obj.recalibrating_until === 'string' ? obj.recalibrating_until : null,
    killed_claims: parseClaimPriors(obj.killed_claims).slice(-MAX_KILLED_CLAIMS),
    accepted_claims: parseClaimPriors(obj.accepted_claims).slice(-MAX_ACCEPTED_CLAIMS),
    updated_at:
      typeof obj.updated_at === 'string' ? obj.updated_at : new Date(0).toISOString(),
  }
}

/** Prune expired dismissals / theme blocks and gently decay aggressiveness toward 1. */
export function pruneExpiredDismissedPairs(
  priors: ConnectionPriors,
  now = new Date()
): ConnectionPriors {
  const nowMs = now.getTime()
  const dismissed_pairs = priors.dismissed_pairs.filter((p) => {
    const until = Date.parse(p.until)
    return Number.isFinite(until) && until > nowMs
  })
  const theme_blocks = (priors.theme_blocks ?? []).filter((b) => {
    const until = Date.parse(b.until)
    return Number.isFinite(until) && until > nowMs
  })

  // Decay aggressiveness halfway toward default when idle > 7 days
  let aggressiveness = clampAggressiveness(
    priors.aggressiveness ?? DEFAULT_CONNECTION_AGGRESSIVENESS
  )
  const updatedMs = Date.parse(priors.updated_at)
  if (Number.isFinite(updatedMs) && nowMs - updatedMs > 7 * 24 * 60 * 60 * 1000) {
    aggressiveness = clampAggressiveness(
      aggressiveness + (DEFAULT_CONNECTION_AGGRESSIVENESS - aggressiveness) * 0.35
    )
  }

  const recalibrating_until =
    priors.recalibrating_until && Date.parse(priors.recalibrating_until) > nowMs
      ? priors.recalibrating_until
      : null

  return {
    ...priors,
    dismissed_pairs,
    boosted_pairs: priors.boosted_pairs ?? [],
    theme_blocks,
    theme_boosts: priors.theme_boosts ?? [],
    aggressiveness,
    recalibrating_until,
  }
}

export function isPairDismissed(
  priors: ConnectionPriors,
  ideaA: string,
  ideaB: string,
  now = new Date()
): boolean {
  const key = connectionPairKey(ideaA, ideaB)
  const pruned = pruneExpiredDismissedPairs(priors, now)
  return pruned.dismissed_pairs.some((p) => p.key === key)
}

function withThemeBlocks(
  priors: ConnectionPriors,
  themes: string[],
  now: Date
): ThemeBlockPrior[] {
  const until = new Date(
    now.getTime() + CONNECTION_THEME_BLOCK_DAYS * 24 * 60 * 60 * 1000
  ).toISOString()
  const map = new Map(
    (priors.theme_blocks ?? []).map((b) => [normalizeTheme(b.theme), { ...b }])
  )
  for (const raw of themes.slice(0, 12)) {
    const theme = normalizeTheme(raw)
    if (!theme) continue
    const existing = map.get(theme)
    if (existing) {
      map.set(theme, {
        theme,
        until,
        count: Math.min(20, existing.count + 1),
      })
    } else {
      map.set(theme, { theme, until, count: 1 })
    }
  }
  return [...map.values()].slice(-40)
}

function withThemeBoosts(
  priors: ConnectionPriors,
  themes: string[],
  delta: number
): ThemeBoostPrior[] {
  const map = new Map(
    (priors.theme_boosts ?? []).map((b) => [normalizeTheme(b.theme), { ...b }])
  )
  for (const raw of themes.slice(0, 12)) {
    const theme = normalizeTheme(raw)
    if (!theme) continue
    const existing = map.get(theme)
    const weight = Math.min(3, (existing?.weight ?? 1) + delta)
    map.set(theme, { theme, weight })
  }
  return [...map.values()].slice(-40)
}

/**
 * After dismiss: pair cooldown + theme blocks + pickier aggressiveness.
 * Cluster of recent dismissals → mild recalibration window (not a freeze).
 */
export function withDismissedPair(
  priors: ConnectionPriors,
  ideaA: string,
  ideaB: string,
  themes: string[] = [],
  now = new Date()
): ConnectionPriors {
  const key = connectionPairKey(ideaA, ideaB)
  const until = new Date(
    now.getTime() + CONNECTION_DISMISS_COOLDOWN_DAYS * 24 * 60 * 60 * 1000
  ).toISOString()
  const pruned = pruneExpiredDismissedPairs(priors, now)
  const rest = pruned.dismissed_pairs.filter((p) => p.key !== key)
  const dismissed_pairs = [...rest, { key, until, themes: themes.slice(0, 12) }]

  let aggressiveness = clampAggressiveness(pruned.aggressiveness - 0.05)
  let recalibrating_until = pruned.recalibrating_until ?? null

  // Recalibration: ≥5 active dismiss cooldowns → stay picky for 3 days
  if (dismissed_pairs.length >= 5) {
    aggressiveness = Math.min(aggressiveness, 0.75)
    recalibrating_until = new Date(
      now.getTime() + 3 * 24 * 60 * 60 * 1000
    ).toISOString()
    console.info(
      '[connection-priors] recalibrating after dismiss cluster count=',
      dismissed_pairs.length
    )
  }

  return {
    ...pruned,
    dismissed_pairs,
    boosted_pairs: pruned.boosted_pairs.filter((p) => p.key !== key),
    aggressiveness,
    theme_blocks: withThemeBlocks(pruned, themes, now),
    theme_boosts: pruned.theme_boosts,
    recalibrating_until,
    updated_at: now.toISOString(),
  }
}

export function withoutDismissedPair(
  priors: ConnectionPriors,
  ideaA: string,
  ideaB: string,
  now = new Date()
): ConnectionPriors {
  const key = connectionPairKey(ideaA, ideaB)
  const pruned = pruneExpiredDismissedPairs(priors, now)
  return {
    ...pruned,
    dismissed_pairs: pruned.dismissed_pairs.filter((p) => p.key !== key),
    aggressiveness: clampAggressiveness(pruned.aggressiveness + 0.03),
    updated_at: now.toISOString(),
  }
}

export function withBoostedPair(
  priors: ConnectionPriors,
  ideaA: string,
  ideaB: string,
  weight: number,
  themes: string[] = [],
  now = new Date()
): ConnectionPriors {
  const key = connectionPairKey(ideaA, ideaB)
  const pruned = pruneExpiredDismissedPairs(priors, now)
  const existing = pruned.boosted_pairs.find((p) => p.key === key)
  const nextWeight = Math.max(existing?.weight ?? 0, weight)
  const rest = pruned.boosted_pairs.filter((p) => p.key !== key)
  return {
    ...pruned,
    dismissed_pairs: pruned.dismissed_pairs.filter((p) => p.key !== key),
    boosted_pairs: [
      ...rest,
      { key, weight: nextWeight, themes: themes.slice(0, 12) },
    ].slice(-100),
    aggressiveness: clampAggressiveness(pruned.aggressiveness + 0.02),
    theme_blocks: pruned.theme_blocks,
    theme_boosts: withThemeBoosts(pruned, themes, 0.15),
    recalibrating_until: pruned.recalibrating_until,
    updated_at: now.toISOString(),
  }
}

export function isClaimKilled(priors: ConnectionPriors, key: string): boolean {
  if (!key) return false
  return (priors.killed_claims ?? []).some((c) => c.key === key)
}

export function isPairClaimKilled(
  priors: ConnectionPriors,
  ideaA: string,
  ideaB: string
): boolean {
  if (!ideaA || !ideaB) return false
  return isClaimKilled(priors, connectionPairKey(ideaA, ideaB))
}

export function isClaimJudged(priors: ConnectionPriors, key: string): boolean {
  if (!key) return false
  if (isClaimKilled(priors, key)) return true
  return (priors.accepted_claims ?? []).some((c) => c.key === key)
}

export function withClaimVerdict(
  priors: ConnectionPriors,
  prior: ClaimPrior,
  verdict: ClaimVerdict,
  now = new Date()
): ConnectionPriors {
  const pruned = pruneExpiredDismissedPairs(priors, now)
  const next: ClaimPrior = { ...prior, at: now.toISOString() }
  if (verdict === 'kill') {
    return {
      ...pruned,
      killed_claims: [
        ...(pruned.killed_claims ?? []).filter((c) => c.key !== next.key),
        next,
      ].slice(-MAX_KILLED_CLAIMS),
      accepted_claims: (pruned.accepted_claims ?? []).filter((c) => c.key !== next.key),
      updated_at: now.toISOString(),
    }
  }
  return {
    ...pruned,
    accepted_claims: [
      ...(pruned.accepted_claims ?? []).filter((c) => c.key !== next.key),
      next,
    ].slice(-MAX_ACCEPTED_CLAIMS),
    killed_claims: (pruned.killed_claims ?? []).filter((c) => c.key !== next.key),
    updated_at: now.toISOString(),
  }
}

/** Derive connection taste phase (mirrors development feedback_phase). */
export type ConnectionFeedbackPhase = 'learning' | 'confident' | 'recalibrating'

export function connectionFeedbackPhase(
  priors: ConnectionPriors,
  now = new Date()
): ConnectionFeedbackPhase {
  const pruned = pruneExpiredDismissedPairs(priors, now)
  if (
    pruned.recalibrating_until &&
    Date.parse(pruned.recalibrating_until) > now.getTime()
  ) {
    return 'recalibrating'
  }
  // Enough positive overrides + not picky → confident
  if (
    (pruned.boosted_pairs?.length ?? 0) >= 8 &&
    (pruned.aggressiveness ?? DEFAULT_CONNECTION_AGGRESSIVENESS) >= 0.95
  ) {
    return 'confident'
  }
  return 'learning'
}

/** Effective archive threshold: pickier users archive sooner. */
export function archiveThresholdForPriors(
  baseThreshold: number,
  priors: ConnectionPriors
): number {
  const pruned = pruneExpiredDismissedPairs(priors)
  const agg = pruned.aggressiveness ?? DEFAULT_CONNECTION_AGGRESSIVENESS
  // aggressiveness 1 → base; 0.55 → base + ~0.12; 1.2 → base - ~0.05
  const delta = (1 - agg) * 0.27
  return Math.min(0.55, Math.max(0.2, baseThreshold + delta))
}

/**
 * Adjust Connector score from priors (theme block/boost + pair boost).
 * Does not invent scores — only gentle multipliers.
 */
export function applyPriorsToConnectionScore(
  rawScore: number,
  priors: ConnectionPriors,
  ideaAThemes: string[],
  ideaBThemes: string[],
  ideaAId: string,
  ideaBId: string
): number {
  const pruned = pruneExpiredDismissedPairs(priors)
  let score = rawScore

  const pairKey = connectionPairKey(ideaAId, ideaBId)
  const boost = pruned.boosted_pairs.find((p) => p.key === pairKey)
  if (boost) {
    score = Math.min(1, score * (1 + Math.min(0.2, (boost.weight - 1) * 0.08)))
  }

  const a = new Set(ideaAThemes.map(normalizeTheme).filter(Boolean))
  const b = new Set(ideaBThemes.map(normalizeTheme).filter(Boolean))
  const shared = [...a].filter((t) => b.has(t))

  for (const theme of shared) {
    const block = pruned.theme_blocks.find((tb) => tb.theme === theme)
    if (block && block.count >= 2) {
      score *= 1 - Math.min(0.25, 0.08 * block.count)
    }
    const themeBoost = pruned.theme_boosts.find((tb) => tb.theme === theme)
    if (themeBoost && themeBoost.weight > 1) {
      score = Math.min(1, score * (1 + Math.min(0.12, (themeBoost.weight - 1) * 0.06)))
    }
  }

  // Mild global aggressiveness on mid scores
  const agg = pruned.aggressiveness ?? DEFAULT_CONNECTION_AGGRESSIVENESS
  if (score > 0.25 && score < 0.7) {
    score = score * (0.92 + agg * 0.08)
  }

  return Math.min(1, Math.max(0, score))
}

/** Resolve archived_at for Connector updates without fighting user dismiss/pin. */
export function nextArchivedAtForConnector(opts: {
  willArchiveByScore: boolean
  userArchived: boolean
  userPinned: boolean
  currentArchivedAt: string | null
  /** Asserted edges (e.g. entity_linked) are never auto-archived. */
  asserted?: boolean
  now?: Date
}): string | null {
  const now = opts.now ?? new Date()
  if (opts.userArchived) {
    return opts.currentArchivedAt ?? now.toISOString()
  }
  if (opts.userPinned || opts.asserted) {
    return null
  }
  if (opts.willArchiveByScore) {
    return now.toISOString()
  }
  return null
}
