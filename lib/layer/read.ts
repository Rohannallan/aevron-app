/**
 * Assembles the layer read. Callers pass a user id; every capture query filters on it.
 * Archived and dismissed edges are dropped. The thinker model uses the agent gates.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  COGNITIVE_MAP_FULL_GATE,
  COGNITIVE_MAP_SPARSE_GATE,
  FIELD_CONFIDENCE_GATE,
  type CognitiveMap,
  type LinguisticProfile,
} from '@/lib/agents/cognitive-map-context'
import { excludePendingDeleteIdeas } from '@/lib/ideas/active-queries'
import { getOpenAI } from '@/lib/openai/client'
import {
  LAYER_CONNECTIONS_PER_CAPTURE,
  LAYER_EDGE_COLUMNS,
  LAYER_FORBIDDEN_KEYS,
  LAYER_IDEA_COLUMNS,
  LAYER_MODEL_NOTE,
  LAYER_PROFILE_COLUMNS,
  LAYER_SEARCH_CAPTURE_CAP,
  LayerInputError,
  LayerNotFoundError,
  type LayerCapture,
  type LayerConnection,
  type LayerEdgeInput,
  type LayerLinguisticPattern,
  type LayerQuery,
  type LayerRead,
  type LayerReadOptions,
  type LayerThinkerFull,
  type LayerThinkerModel,
} from '@/lib/layer/types'

const EDGE_PAGE = 1000
const IDEA_CHUNK = 150

type ProfileFields = {
  map: CognitiveMap | null
  linguistic: LinguisticProfile | null
}

type IdeaRow = {
  id: unknown
  raw_content: unknown
  themes: unknown
  created_at: unknown
}

type SimilarRow = {
  id: string
  raw_content: string | null
}

export function findForbiddenLayerKeys(value: unknown): string[] {
  const found = new Set<string>()
  walk(value, found)
  return [...found]
}

export function selectThinkerModel(map: CognitiveMap | null | undefined): LayerThinkerModel | null {
  if (!map) return null
  const confidence = map.model_confidence
  if (typeof confidence !== 'number' || confidence < COGNITIVE_MAP_SPARSE_GATE) return null

  const summary = map.thinking_summary?.trim() ?? ''
  const frontier = themeList(map.active_frontier)

  if (confidence < COGNITIVE_MAP_FULL_GATE) {
    if (!summary && frontier.length === 0) return null
    return {
      depth: 'sparse',
      confidence,
      summary: summary || null,
      active_frontier: frontier,
    }
  }

  const full: LayerThinkerFull = {
    depth: 'full',
    confidence,
    summary: summary || null,
    active_frontier: frontier,
  }
  const style = confidentValue(map.thinking_style)
  const direction = confidentValue(map.reasoning_direction)
  const stance = confidentValue(map.epistemic_stance)
  const settled = themeList(map.settled_territory)
  const resistances = confidentPatterns(map.core_resistances)
  const triggers = confidentPatterns(map.generative_triggers)
  const deadZones = confidentPatterns(map.dead_zones)
  if (style) full.thinking_style = style
  if (direction) full.reasoning_direction = direction
  if (stance) full.epistemic_stance = stance
  if (settled.length > 0) full.settled_territory = settled
  if (resistances) full.resistances = resistances
  if (triggers) full.triggers = triggers
  if (deadZones) full.dead_zones = deadZones
  return full
}

export function selectLinguisticPattern(
  profile: LinguisticProfile | null | undefined
): LayerLinguisticPattern {
  if (!profile) return {}
  const pattern: LayerLinguisticPattern = {}
  const vocabulary = confidentList(profile.vocabulary_signature)
  const reasoning = confidentValue(profile.reasoning_pattern)
  const direction = confidentValue(profile.reasoning_direction)
  const stance = confidentValue(profile.epistemic_stance)
  const metaphors = confidentList(profile.metaphor_domains)
  const argument = confidentValue(profile.argument_structure)
  const prose = confidentValue(profile.prose_habits)
  const elevation = confidentValue(profile.elevation_notes)
  if (vocabulary) pattern.vocabulary = vocabulary
  if (reasoning) pattern.reasoning_pattern = reasoning
  if (direction) pattern.reasoning_direction = direction
  if (stance) pattern.epistemic_stance = stance
  if (metaphors) pattern.metaphor_domains = metaphors
  if (argument) pattern.argument_structure = argument
  if (prose) pattern.prose_habits = prose
  if (elevation) pattern.elevation_notes = elevation
  return pattern
}

export function isActiveLayerEdge(edge: LayerEdgeInput): boolean {
  if (typeof edge.id !== 'string' || edge.id.trim().length === 0) return false
  if (edge.archived_at) return false
  if (edge.user_archived === true) return false
  if (typeof edge.source_idea_id !== 'string' || edge.source_idea_id.trim().length === 0) return false
  if (typeof edge.target_idea_id !== 'string' || edge.target_idea_id.trim().length === 0) return false
  return true
}

export function assembleLayerCorpus(input: {
  primary: LayerCapture[]
  ideas: LayerCapture[]
  edges: LayerEdgeInput[]
  includeEndpointsAsCaptures: boolean
}): { captures: LayerCapture[]; connections: LayerConnection[] } {
  const primary = input.primary.slice(0, LAYER_SEARCH_CAPTURE_CAP)
  const live = new Map<string, LayerCapture>()
  for (const idea of input.ideas) live.set(normId(idea.id), idea)
  for (const idea of primary) {
    if (!live.has(normId(idea.id))) live.set(normId(idea.id), idea)
  }

  const primaryNorms = new Set(primary.map((capture) => normId(capture.id)))
  const touching = input.edges.filter((edge) => {
    if (!isActiveLayerEdge(edge)) return false
    const source = normId(edge.source_idea_id)
    const target = normId(edge.target_idea_id)
    if (!source || !target || source === target) return false
    if (!live.has(source) || !live.has(target)) return false
    return primaryNorms.has(source) || primaryNorms.has(target)
  })

  const chosen = new Set<string>()
  const picked: LayerEdgeInput[] = []
  for (const capture of primary) {
    const id = normId(capture.id)
    const mine = touching
      .filter(
        (edge) =>
          !chosen.has(edge.id) &&
          (normId(edge.source_idea_id) === id || normId(edge.target_idea_id) === id)
      )
      .sort(compareEdges)
    for (const edge of mine.slice(0, LAYER_CONNECTIONS_PER_CAPTURE)) {
      chosen.add(edge.id)
      picked.push(edge)
    }
  }

  const connections = picked.map((edge) => toConnection(edge, live))
  const captures: LayerCapture[] = []
  const seen = new Set<string>()
  const add = (capture: LayerCapture | undefined) => {
    if (!capture) return
    const key = normId(capture.id)
    if (!key || seen.has(key)) return
    seen.add(key)
    captures.push(capture)
  }
  for (const capture of primary) add(live.get(normId(capture.id)) ?? capture)
  if (input.includeEndpointsAsCaptures) {
    for (const connection of connections) {
      add(live.get(normId(connection.from_id)))
      add(live.get(normId(connection.to_id)))
    }
  }

  return { captures, connections }
}

export function buildLayerRead(
  corpus: { captures: LayerCapture[]; connections: LayerConnection[] },
  map: CognitiveMap | null,
  linguistic: LinguisticProfile | null
): LayerRead {
  return {
    model_note: LAYER_MODEL_NOTE,
    captures: corpus.captures,
    connections: corpus.connections,
    thinker_model: selectThinkerModel(map),
    linguistic_pattern: selectLinguisticPattern(linguistic),
  }
}

export async function readLayer(
  supabase: SupabaseClient,
  rawUserId: string,
  query: LayerQuery,
  options?: LayerReadOptions
): Promise<LayerRead> {
  const userId = typeof rawUserId === 'string' ? rawUserId.trim() : ''
  if (!userId) throw new LayerInputError('A user id is required')

  if (query.kind === 'search' && query.query.trim().length === 0) {
    throw new LayerInputError('A search query is required')
  }
  if (query.kind === 'neighborhood' && query.captureId.trim().length === 0) {
    throw new LayerInputError('A capture id is required')
  }

  if (query.kind === 'profile') {
    const profile = await loadProfile(supabase, userId)
    return buildLayerRead({ captures: [], connections: [] }, profile.map, profile.linguistic)
  }

  const [profile, corpus] = await Promise.all([
    loadProfile(supabase, userId),
    query.kind === 'search'
      ? loadSearch(supabase, userId, query.query.trim(), options)
      : loadNeighborhood(
          supabase,
          userId,
          query.captureId.trim(),
          query.includeEndpoints !== false
        ),
  ])
  return buildLayerRead(corpus, profile.map, profile.linguistic)
}

async function loadProfile(supabase: SupabaseClient, userId: string): Promise<ProfileFields> {
  const { data, error } = await supabase
    .from('user_profiles')
    .select(LAYER_PROFILE_COLUMNS)
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw new Error(`layer profile: ${error.message}`)
  return {
    map: asRecord(data?.cognitive_map) as CognitiveMap | null,
    linguistic: asRecord(data?.linguistic_profile) as LinguisticProfile | null,
  }
}

async function loadSearch(
  supabase: SupabaseClient,
  userId: string,
  query: string,
  options: LayerReadOptions | undefined
): Promise<{ captures: LayerCapture[]; connections: LayerConnection[] }> {
  const embedding = await embedQuery(query, options)
  const { data, error } = await supabase.rpc('find_similar_ideas', {
    query_embedding: embedding,
    match_user_id: userId,
    match_count: LAYER_SEARCH_CAPTURE_CAP,
  })
  if (error) throw new Error(`layer search: ${error.message}`)

  const hits = ((data ?? []) as SimilarRow[]).filter((row) => typeof row.id === 'string' && row.id.length > 0)
  if (hits.length === 0) return { captures: [], connections: [] }

  const primaryRows = await loadLiveCaptures(
    supabase,
    userId,
    hits.map((row) => row.id)
  )
  const byNorm = indexCaptures(primaryRows)
  const primary = hits
    .map((row) => byNorm.get(normId(row.id)))
    .filter((capture): capture is LayerCapture => capture != null)
    .slice(0, LAYER_SEARCH_CAPTURE_CAP)
  if (primary.length === 0) return { captures: [], connections: [] }

  return corpusFromPrimary(supabase, userId, primary, false)
}

async function loadNeighborhood(
  supabase: SupabaseClient,
  userId: string,
  captureId: string,
  includeEndpoints: boolean
): Promise<{ captures: LayerCapture[]; connections: LayerConnection[] }> {
  const roots = await loadLiveCaptures(supabase, userId, [captureId])
  const root = roots.find((capture) => normId(capture.id) === normId(captureId))
  if (!root) throw new LayerNotFoundError(captureId)
  return corpusFromPrimary(supabase, userId, [root], includeEndpoints)
}

async function corpusFromPrimary(
  supabase: SupabaseClient,
  userId: string,
  primary: LayerCapture[],
  includeEndpointsAsCaptures: boolean
): Promise<{ captures: LayerCapture[]; connections: LayerConnection[] }> {
  const edges = await loadEdgesTouching(
    supabase,
    primary.map((capture) => capture.id)
  )
  const known = indexCaptures(primary)
  const missing: string[] = []
  for (const edge of edges) {
    for (const id of [edge.source_idea_id, edge.target_idea_id]) {
      if (typeof id === 'string' && !known.has(normId(id))) missing.push(id)
    }
  }
  const endpoints = await loadLiveCaptures(supabase, userId, missing)
  return assembleLayerCorpus({
    primary,
    ideas: [...primary, ...endpoints],
    edges,
    includeEndpointsAsCaptures,
  })
}

async function loadLiveCaptures(
  supabase: SupabaseClient,
  userId: string,
  ids: string[]
): Promise<LayerCapture[]> {
  const unique = [...new Set(ids.map((id) => id.trim()).filter((id) => id.length > 0))]
  const captures: LayerCapture[] = []
  for (const group of chunk(unique, IDEA_CHUNK)) {
    const { data, error } = await excludePendingDeleteIdeas(
      supabase.from('ideas').select(LAYER_IDEA_COLUMNS).eq('user_id', userId).in('id', group)
    )
    if (error) throw new Error(`layer captures: ${error.message}`)
    for (const row of (data ?? []) as IdeaRow[]) {
      const capture = toCapture(row)
      if (capture) captures.push(capture)
    }
  }
  return captures
}

async function loadEdgesTouching(supabase: SupabaseClient, ids: string[]): Promise<LayerEdgeInput[]> {
  const unique = [...new Set(ids.map((id) => id.trim()).filter((id) => id.length > 0))]
  if (unique.length === 0) return []
  const [asSource, asTarget] = await Promise.all([
    fetchEdgePages(supabase, 'source_idea_id', unique),
    fetchEdgePages(supabase, 'target_idea_id', unique),
  ])
  const byId = new Map<string, LayerEdgeInput>()
  for (const edge of [...asSource, ...asTarget]) {
    if (typeof edge.id === 'string' && edge.id.length > 0) byId.set(edge.id, edge)
  }
  return [...byId.values()]
}

async function fetchEdgePages(
  supabase: SupabaseClient,
  column: 'source_idea_id' | 'target_idea_id',
  ids: string[]
): Promise<LayerEdgeInput[]> {
  const all: LayerEdgeInput[] = []
  let offset = 0
  for (;;) {
    const { data, error } = await supabase
      .from('knowledge_graph_edges')
      .select(LAYER_EDGE_COLUMNS)
      .in(column, ids)
      .is('archived_at', null)
      .order('id', { ascending: true })
      .range(offset, offset + EDGE_PAGE - 1)
    if (error) throw new Error(`layer edges: ${error.message}`)
    const batch = (data ?? []) as LayerEdgeInput[]
    all.push(...batch)
    if (batch.length < EDGE_PAGE) break
    offset += EDGE_PAGE
  }
  return all
}

async function embedQuery(text: string, options: LayerReadOptions | undefined): Promise<number[]> {
  if (options?.embed) return options.embed(text)
  const response = await getOpenAI().embeddings.create({
    model: 'text-embedding-3-small',
    input: text,
  })
  const vector = response.data[0]?.embedding
  if (!vector) throw new Error('layer search: embedding was empty')
  return vector
}

function toConnection(edge: LayerEdgeInput, live: Map<string, LayerCapture>): LayerConnection {
  const from = live.get(normId(edge.source_idea_id))
  const to = live.get(normId(edge.target_idea_id))
  const contradiction = edge.contradiction === true
  const reason = edge.contradiction_reason?.trim() ?? ''
  const insight = edge.insight?.trim() ?? ''
  const relationship = edge.relationship_type?.trim() || 'similar'
  return {
    id: edge.id,
    from_id: from?.id ?? edge.source_idea_id,
    to_id: to?.id ?? edge.target_idea_id,
    from_text: from?.text ?? '',
    to_text: to?.text ?? '',
    relationship,
    insight: insight.length > 0 ? insight : null,
    contradiction,
    contradiction_reason: contradiction && reason.length > 0 ? reason : null,
    pinned: edge.user_pinned === true,
  }
}

function toCapture(row: IdeaRow): LayerCapture | null {
  if (typeof row.id !== 'string' || row.id.trim().length === 0) return null
  const themes = Array.isArray(row.themes)
    ? row.themes
        .filter((theme): theme is string => typeof theme === 'string')
        .map((theme) => theme.trim())
        .filter((theme) => theme.length > 0)
    : []
  return {
    id: row.id.trim(),
    text: typeof row.raw_content === 'string' ? row.raw_content.trim() : '',
    created_at: typeof row.created_at === 'string' ? row.created_at : '',
    themes,
  }
}

function compareEdges(a: LayerEdgeInput, b: LayerEdgeInput): number {
  const strength = score(b.strength_score) - score(a.strength_score)
  if (strength !== 0) return strength
  const insight = score(b.insight_score) - score(a.insight_score)
  if (insight !== 0) return insight
  return a.id.localeCompare(b.id)
}

function score(value: number | null): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : -1
}

function confidentValue(field: { value?: unknown; confidence?: number } | undefined): string | null {
  if (!field || typeof field.confidence !== 'number' || field.confidence <= FIELD_CONFIDENCE_GATE) return null
  if (typeof field.value !== 'string') return null
  const value = field.value.trim()
  return value.length > 0 ? value : null
}

function confidentList(field: { value?: unknown; confidence?: number } | undefined): string[] | null {
  if (!field || typeof field.confidence !== 'number' || field.confidence <= FIELD_CONFIDENCE_GATE) return null
  if (!Array.isArray(field.value)) return null
  const values = field.value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
  return values.length > 0 ? values : null
}

function confidentPatterns(field: { patterns?: string[]; confidence?: number } | undefined): string[] | null {
  if (!field || typeof field.confidence !== 'number' || field.confidence <= FIELD_CONFIDENCE_GATE) return null
  return themeValues(field.patterns)
}

function themeList(field: { themes?: string[] } | undefined): string[] {
  if (!field) return []
  return themeValues(field.themes) ?? []
}

function themeValues(values: string[] | undefined): string[] | null {
  if (!Array.isArray(values)) return null
  const cleaned = values
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
  return cleaned.length > 0 ? cleaned : null
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function indexCaptures(captures: LayerCapture[]): Map<string, LayerCapture> {
  return new Map(captures.map((capture) => [normId(capture.id), capture]))
}

function normId(id: string | null | undefined): string {
  if (typeof id !== 'string') return ''
  return id.trim().toLowerCase()
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

function walk(value: unknown, found: Set<string>): void {
  if (!value || typeof value !== 'object') return
  if (Array.isArray(value)) {
    for (const item of value) walk(item, found)
    return
  }
  for (const [key, child] of Object.entries(value)) {
    if ((LAYER_FORBIDDEN_KEYS as readonly string[]).includes(key)) found.add(key)
    walk(child, found)
  }
}
