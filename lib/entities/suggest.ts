import type { SupabaseClient } from '@supabase/supabase-js'
import { resolveOrCreateEntity } from '@/lib/entities'
import type { EntityRow, EntityType } from '@/lib/entities/types'

const NEIGHBORHOOD_IDEA_CAP = 40
const STRONG_EDGE_FLOOR = 0.55
const STRONG_EDGES_PER_IDEA = 3
const SUGGEST_LIMIT = 8
const RECENT_DAYS = 45
const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'but',
  'for',
  'to',
  'of',
  'in',
  'on',
  'at',
  'by',
  'with',
  'from',
  'as',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'this',
  'that',
  'these',
  'those',
  'it',
  'its',
  'my',
  'me',
  'i',
  'we',
  'you',
  'he',
  'she',
  'they',
  'them',
  'his',
  'her',
  'their',
  'our',
  'need',
  'needs',
  'another',
  'also',
  'just',
  'about',
  'into',
  'over',
  'after',
  'before',
  'more',
  'some',
  'any',
  'all',
  'new',
  'via',
])

export type SuggestedEntity = Pick<EntityRow, 'id' | 'name' | 'entity_type'> & {
  score: number
  reason: 'suggested' | 'match'
}

export type EntitySuggestResult = {
  suggested: SuggestedEntity[]
  matches: SuggestedEntity[]
}

type NeighborhoodIdea = {
  id: string
  themes: string[] | null
  created_at: string
  raw_content: string
}

type EntityScoreAcc = {
  linkCount: number
  maxEdgeStrength: number
  themeOverlap: number
  lastLinkAt: number
  prefixBonus: number
}

function stripActiveMention(draft: string): string {
  return draft.replace(/(?:^|[\s([{<"'])@[^\s@]*$/m, (m) => m.replace(/@[^\s@]*$/, '')).trim()
}

/** Extract meaningful tokens from draft for theme/keyword overlap. */
export function extractDraftTokens(draft: string): string[] {
  const cleaned = stripActiveMention(draft).toLowerCase()
  const raw = cleaned.match(/[a-z0-9][a-z0-9'-]{1,}/g) ?? []
  const tokens: string[] = []
  const seen = new Set<string>()
  for (const t of raw) {
    if (STOP_WORDS.has(t) || t.length < 3) continue
    if (seen.has(t)) continue
    seen.add(t)
    tokens.push(t)
    if (tokens.length >= 12) break
  }
  return tokens
}

function recencyDecay(iso: string | null | undefined, nowMs: number): number {
  if (!iso) return 0
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return 0
  const days = Math.max(0, (nowMs - t) / (24 * 60 * 60 * 1000))
  if (days <= 1) return 1
  if (days <= 7) return 0.85
  if (days <= 21) return 0.6
  if (days <= 45) return 0.35
  return 0.15
}

function themeOverlapWeight(
  ideaThemes: string[] | null | undefined,
  draftTokens: string[]
): number {
  if (!ideaThemes?.length || !draftTokens.length) return 0
  const themeParts = ideaThemes
    .flatMap((th) => th.toLowerCase().split(/[^a-z0-9]+/))
    .filter((p) => p.length >= 3)
  if (!themeParts.length) return 0
  let hits = 0
  for (const token of draftTokens) {
    if (themeParts.some((p) => p === token || p.includes(token) || token.includes(p))) {
      hits++
    }
  }
  return Math.min(1, hits / Math.min(3, draftTokens.length))
}

function contentKeywordHit(rawContent: string, draftTokens: string[]): boolean {
  if (!draftTokens.length) return false
  const lower = rawContent.toLowerCase()
  let hits = 0
  for (const token of draftTokens) {
    if (lower.includes(token)) hits++
    if (hits >= 2) return true
  }
  // Single strong multi-word-ish token still counts for short drafts
  return hits >= 1 && draftTokens.length <= 3
}

async function loadRecentIdeas(
  supabase: SupabaseClient,
  userId: string
): Promise<NeighborhoodIdea[]> {
  const since = new Date()
  since.setDate(since.getDate() - RECENT_DAYS)

  const { data, error } = await supabase
    .from('ideas')
    .select('id, themes, created_at, raw_content')
    .eq('user_id', userId)
    .is('deletion_scheduled_at', null)
    .gte('created_at', since.toISOString())
    .order('created_at', { ascending: false })
    .limit(120)

  if (error) {
    console.error('[entities/suggest] load recent ideas failed:', error.message)
    return []
  }
  return (data ?? []) as NeighborhoodIdea[]
}

function pickNeighborhood(
  ideas: NeighborhoodIdea[],
  draftTokens: string[]
): NeighborhoodIdea[] {
  if (!ideas.length) return []

  if (!draftTokens.length) {
    return ideas.slice(0, NEIGHBORHOOD_IDEA_CAP)
  }

  const scored = ideas
    .map((idea) => {
      const themeW = themeOverlapWeight(idea.themes, draftTokens)
      const keyword = contentKeywordHit(idea.raw_content, draftTokens)
      const score = themeW * 2 + (keyword ? 1.5 : 0)
      return { idea, score }
    })
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || b.idea.created_at.localeCompare(a.idea.created_at))

  if (scored.length > 0) {
    return scored.slice(0, NEIGHBORHOOD_IDEA_CAP).map((r) => r.idea)
  }

  // Soft fallback: still use recent ideas so suggestions aren't empty
  return ideas.slice(0, Math.min(20, NEIGHBORHOOD_IDEA_CAP))
}

async function expandViaStrongEdges(
  supabase: SupabaseClient,
  userId: string,
  neighborhoodIds: string[]
): Promise<Map<string, number>> {
  /** peerIdeaId -> max strength */
  const peerStrength = new Map<string, number>()
  if (!neighborhoodIds.length) return peerStrength

  const [{ data: asSource }, { data: asTarget }] = await Promise.all([
    supabase
      .from('knowledge_graph_edges')
      .select('source_idea_id, target_idea_id, strength_score')
      .eq('user_id', userId)
      .in('source_idea_id', neighborhoodIds)
      .is('archived_at', null)
      .gte('strength_score', STRONG_EDGE_FLOOR)
      .order('strength_score', { ascending: false })
      .limit(neighborhoodIds.length * STRONG_EDGES_PER_IDEA),
    supabase
      .from('knowledge_graph_edges')
      .select('source_idea_id, target_idea_id, strength_score')
      .eq('user_id', userId)
      .in('target_idea_id', neighborhoodIds)
      .is('archived_at', null)
      .gte('strength_score', STRONG_EDGE_FLOOR)
      .order('strength_score', { ascending: false })
      .limit(neighborhoodIds.length * STRONG_EDGES_PER_IDEA),
  ])

  const perFocal = new Map<string, number>()
  const consider = (
    focalId: string,
    peerId: string,
    strength: number | null
  ) => {
    if (!peerId || peerId === focalId) return
    const s = strength ?? 0
    if (s < STRONG_EDGE_FLOOR) return
    const used = perFocal.get(focalId) ?? 0
    if (used >= STRONG_EDGES_PER_IDEA) return
    perFocal.set(focalId, used + 1)
    const prev = peerStrength.get(peerId) ?? 0
    if (s > prev) peerStrength.set(peerId, s)
  }

  for (const e of asSource ?? []) {
    consider(e.source_idea_id, e.target_idea_id, e.strength_score)
  }
  for (const e of asTarget ?? []) {
    consider(e.target_idea_id, e.source_idea_id, e.strength_score)
  }

  return peerStrength
}

function normalizePrefix(prefix: string): string {
  return prefix.trim().toLowerCase().replace(/\s+/g, ' ')
}

async function prefixSearchEntities(
  supabase: SupabaseClient,
  userId: string,
  query: string,
  limit: number
): Promise<EntityRow[]> {
  const normalized = normalizePrefix(query)
  if (!normalized) {
    const { data } = await supabase
      .from('entities')
      .select('*')
      .eq('user_id', userId)
      .order('name', { ascending: true })
      .limit(limit)
    return (data ?? []) as EntityRow[]
  }

  const { data } = await supabase
    .from('entities')
    .select('*')
    .eq('user_id', userId)
    .ilike('normalized_name', `${normalized}%`)
    .order('name', { ascending: true })
    .limit(limit)

  return (data ?? []) as EntityRow[]
}

function harvestAtNamesFromIdeas(ideas: NeighborhoodIdea[]): string[] {
  const names: string[] = []
  const seen = new Set<string>()
  for (const idea of ideas) {
    const matches = idea.raw_content.matchAll(
      /@([A-Za-z][A-Za-z0-9][A-Za-z0-9_\-.]{0,48})/g
    )
    for (const m of matches) {
      const name = (m[1] ?? '').trim()
      if (!name) continue
      const key = name.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      names.push(name)
      if (names.length >= 24) return names
    }
  }
  return names
}

/**
 * Rank existing entities for the current capture draft.
 * Also surfaces @Names already used in recent thoughts (resolve/create so
 * typing `@` always has something when the graph has tagged people).
 */
export async function suggestEntities(
  supabase: SupabaseClient,
  userId: string,
  draft: string,
  prefix: string,
  limit = SUGGEST_LIMIT
): Promise<EntitySuggestResult> {
  const nowMs = Date.now()
  const draftTokens = extractDraftTokens(draft)
  const prefixNorm = normalizePrefix(prefix)

  const recentIdeas = await loadRecentIdeas(supabase, userId)

  // Backfill entities from @mentions already written in captures (plain text)
  const harvested = harvestAtNamesFromIdeas(recentIdeas)
  for (const name of harvested) {
    if (prefixNorm && !normalizePrefix(name).startsWith(prefixNorm)) continue
    await resolveOrCreateEntity(supabase, userId, name, 'person')
  }

  const neighborhood = pickNeighborhood(recentIdeas, draftTokens)
  const neighborhoodIds = neighborhood.map((i) => i.id)
  const neighborhoodById = new Map(neighborhood.map((i) => [i.id, i]))

  const peerStrength = await expandViaStrongEdges(supabase, userId, neighborhoodIds)
  const peerIds = [...peerStrength.keys()].filter((id) => !neighborhoodById.has(id))
  const allIdeaIds = [...neighborhoodIds, ...peerIds.slice(0, 40)]

  const scores = new Map<string, EntityScoreAcc>()

  if (allIdeaIds.length > 0) {
    const { data: links, error } = await supabase
      .from('idea_entity_links')
      .select('idea_id, entity_id, created_at')
      .eq('user_id', userId)
      .in('idea_id', allIdeaIds)

    if (error) {
      console.error('[entities/suggest] links failed:', error.message)
    } else {
      for (const link of links ?? []) {
        const acc = scores.get(link.entity_id) ?? {
          linkCount: 0,
          maxEdgeStrength: 0,
          themeOverlap: 0,
          lastLinkAt: 0,
          prefixBonus: 0,
        }
        const inNeighborhood = neighborhoodById.has(link.idea_id)
        acc.linkCount += inNeighborhood ? 1 : 0.5
        const edgeS = peerStrength.get(link.idea_id) ?? 0
        if (edgeS > acc.maxEdgeStrength) acc.maxEdgeStrength = edgeS

        const idea = neighborhoodById.get(link.idea_id)
        if (idea) {
          const tw = themeOverlapWeight(idea.themes, draftTokens)
          if (tw > acc.themeOverlap) acc.themeOverlap = tw
        }

        const linkAt = Date.parse(link.created_at)
        if (Number.isFinite(linkAt) && linkAt > acc.lastLinkAt) {
          acc.lastLinkAt = linkAt
        }
        scores.set(link.entity_id, acc)
      }
    }
  }

  // Recency fallback when no neighborhood links: most recently linked entities
  if (scores.size === 0) {
    const { data: recentLinks } = await supabase
      .from('idea_entity_links')
      .select('entity_id, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(40)

    for (const link of recentLinks ?? []) {
      const acc = scores.get(link.entity_id) ?? {
        linkCount: 0,
        maxEdgeStrength: 0,
        themeOverlap: 0,
        lastLinkAt: 0,
        prefixBonus: 0,
      }
      acc.linkCount += 0.25
      const linkAt = Date.parse(link.created_at)
      if (Number.isFinite(linkAt) && linkAt > acc.lastLinkAt) {
        acc.lastLinkAt = linkAt
      }
      scores.set(link.entity_id, acc)
    }
  }

  const entityIds = [...scores.keys()]
  if (!entityIds.length) {
    const matches = await prefixSearchEntities(supabase, userId, prefix, limit)
    return {
      suggested: [],
      matches: matches.map((e) => ({
        id: e.id,
        name: e.name,
        entity_type: e.entity_type as EntityType,
        score: 0,
        reason: 'match' as const,
      })),
    }
  }

  const { data: entityRows, error: entErr } = await supabase
    .from('entities')
    .select('id, name, entity_type, normalized_name')
    .eq('user_id', userId)
    .in('id', entityIds)

  if (entErr || !entityRows?.length) {
    if (entErr) console.error('[entities/suggest] entities fetch failed:', entErr.message)
    const matches = await prefixSearchEntities(supabase, userId, prefix, limit)
    return {
      suggested: [],
      matches: matches.map((e) => ({
        id: e.id,
        name: e.name,
        entity_type: e.entity_type as EntityType,
        score: 0,
        reason: 'match' as const,
      })),
    }
  }

  const ranked: SuggestedEntity[] = []
  for (const row of entityRows) {
    const acc = scores.get(row.id)
    if (!acc) continue
    if (prefixNorm && !row.normalized_name.startsWith(prefixNorm)) continue

    const prefixBonus =
      prefixNorm && row.normalized_name.startsWith(prefixNorm)
        ? prefixNorm.length / Math.max(row.normalized_name.length, 1)
        : 0

    const score =
      3.0 * acc.linkCount +
      2.0 * acc.maxEdgeStrength +
      1.5 * acc.themeOverlap +
      1.0 *
        recencyDecay(
          acc.lastLinkAt > 0 ? new Date(acc.lastLinkAt).toISOString() : null,
          nowMs
        ) +
      0.5 * prefixBonus

    ranked.push({
      id: row.id,
      name: row.name,
      entity_type: row.entity_type as EntityType,
      score,
      reason: 'suggested',
    })
  }

  ranked.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
  const suggested = ranked.slice(0, limit)

  const suggestedIds = new Set(suggested.map((s) => s.id))
  const matchRows = await prefixSearchEntities(
    supabase,
    userId,
    prefix,
    limit + suggestedIds.size
  )
  const matches = matchRows
    .filter((e) => !suggestedIds.has(e.id))
    .slice(0, limit)
    .map((e) => ({
      id: e.id,
      name: e.name,
      entity_type: e.entity_type as EntityType,
      score: 0,
      reason: 'match' as const,
    }))

  // If still empty after harvest (e.g. no links), surface all prefix matches as suggested
  if (suggested.length === 0 && matches.length > 0) {
    return {
      suggested: matches.map((m) => ({ ...m, reason: 'suggested' as const })),
      matches: [],
    }
  }

  return { suggested, matches }
}
