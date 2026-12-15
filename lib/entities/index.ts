import type { SupabaseClient } from '@supabase/supabase-js'
import {
  ENTITY_LINKED_EDGE_CAP,
  ENTITY_LINKED_RELATIONSHIP,
  ENTITY_TYPES,
  type EntityRow,
  type EntityType,
  type ResolvedEntityMention,
} from '@/lib/entities/types'
import { contentReferencesEntity } from '@/lib/entities/mention-text'

export function normalizeEntityName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

export function isEntityType(value: unknown): value is EntityType {
  return typeof value === 'string' && (ENTITY_TYPES as readonly string[]).includes(value)
}

/** Prefix search for CaptureBar @ autocomplete. */
export async function searchEntities(
  supabase: SupabaseClient,
  userId: string,
  query: string,
  limit = 8
): Promise<EntityRow[]> {
  const normalized = normalizeEntityName(query)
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

/** Create entity or return existing row for (user, normalized_name, type). */
export async function resolveOrCreateEntity(
  supabase: SupabaseClient,
  userId: string,
  name: string,
  entityType: EntityType = 'person'
): Promise<EntityRow | null> {
  const trimmed = name.trim()
  if (!trimmed) return null
  const normalized = normalizeEntityName(trimmed)

  const { data: existing } = await supabase
    .from('entities')
    .select('*')
    .eq('user_id', userId)
    .eq('normalized_name', normalized)
    .eq('entity_type', entityType)
    .maybeSingle()

  if (existing) return existing as EntityRow

  const { data: created, error } = await supabase
    .from('entities')
    .insert({
      user_id: userId,
      name: trimmed,
      normalized_name: normalized,
      entity_type: entityType,
    })
    .select('*')
    .single()

  if (error) {
    // Race: another request created the same entity
    if (error.code === '23505') {
      const { data: raced } = await supabase
        .from('entities')
        .select('*')
        .eq('user_id', userId)
        .eq('normalized_name', normalized)
        .eq('entity_type', entityType)
        .maybeSingle()
      return (raced as EntityRow | null) ?? null
    }
    console.error('[entities] create failed:', error.message)
    return null
  }

  return created as EntityRow
}

/**
 * Validate mention IDs belong to the user; drop unknowns.
 * When rawContent is provided, keep only mentions whose name still appears
 * (with or without a leading @ — @ is a capture signal, not stored text).
 */
export async function validateEntityMentions(
  supabase: SupabaseClient,
  userId: string,
  mentions: ResolvedEntityMention[],
  rawContent?: string
): Promise<ResolvedEntityMention[]> {
  if (!mentions.length) return []

  const ids = [...new Set(mentions.map((m) => m.id).filter(Boolean))]
  if (!ids.length) return []

  const { data, error } = await supabase
    .from('entities')
    .select('id, name, entity_type')
    .eq('user_id', userId)
    .in('id', ids)

  if (error || !data?.length) {
    if (error) console.error('[entities] validate failed:', error.message)
    return []
  }

  return data
    .filter((row) => {
      if (!rawContent) return true
      return contentReferencesEntity(rawContent, row.name as string)
    })
    .map((row) => ({
      id: row.id,
      name: row.name,
      entity_type: row.entity_type as EntityType,
    }))
}

/** Write idea_entity_links for every idea in the capture set. */
export async function linkEntitiesToIdeas(
  supabase: SupabaseClient,
  userId: string,
  ideaIds: string[],
  entityIds: string[]
): Promise<void> {
  const uniqueIdeaIds = [...new Set(ideaIds.filter(Boolean))]
  const uniqueEntityIds = [...new Set(entityIds.filter(Boolean))]
  if (!uniqueIdeaIds.length || !uniqueEntityIds.length) return

  const rows = uniqueIdeaIds.flatMap((ideaId) =>
    uniqueEntityIds.map((entityId) => ({
      idea_id: ideaId,
      entity_id: entityId,
      user_id: userId,
    }))
  )

  const { error } = await supabase
    .from('idea_entity_links')
    .upsert(rows, { onConflict: 'idea_id,entity_id' })

  if (error) {
    console.error('[entities] link upsert failed:', error.message)
  }
}

/**
 * Materialize capped entity_linked edges from focal idea to co-members
 * sharing any of the given entities.
 */
export async function materializeEntityLinkedEdges(
  supabase: SupabaseClient,
  userId: string,
  focalIdeaId: string,
  entityIds: string[]
): Promise<string[]> {
  const uniqueEntityIds = [...new Set(entityIds.filter(Boolean))]
  if (!uniqueEntityIds.length) return []

  const { data: links, error } = await supabase
    .from('idea_entity_links')
    .select('idea_id, created_at')
    .eq('user_id', userId)
    .in('entity_id', uniqueEntityIds)
    .neq('idea_id', focalIdeaId)
    .order('created_at', { ascending: false })
    .limit(ENTITY_LINKED_EDGE_CAP * 2)

  if (error) {
    console.error('[entities] co-member fetch failed:', error.message)
    return []
  }

  const coMemberIds: string[] = []
  const seen = new Set<string>()
  for (const link of links ?? []) {
    if (seen.has(link.idea_id)) continue
    seen.add(link.idea_id)
    coMemberIds.push(link.idea_id)
    if (coMemberIds.length >= ENTITY_LINKED_EDGE_CAP) break
  }

  if (!coMemberIds.length) return []

  const edges = coMemberIds.map((targetId) => ({
    source_idea_id: focalIdeaId,
    target_idea_id: targetId,
    user_id: userId,
    relationship_type: ENTITY_LINKED_RELATIONSHIP,
    strength_score: 1,
    origin: 'user',
    archived_at: null,
  }))

  const { error: upsertError } = await supabase
    .from('knowledge_graph_edges')
    .upsert(edges, { onConflict: 'source_idea_id,target_idea_id' })

  if (upsertError) {
    console.error('[entities] entity_linked upsert failed:', upsertError.message)
    return []
  }

  return coMemberIds
}

/** Ideas linked to an entity (deterministic query). */
export async function listIdeasForEntity(
  supabase: SupabaseClient,
  userId: string,
  entityId: string,
  limit = 100
): Promise<Array<{ id: string; raw_content: string; status: string; created_at: string }>> {
  const { data: links, error } = await supabase
    .from('idea_entity_links')
    .select('idea_id')
    .eq('user_id', userId)
    .eq('entity_id', entityId)
    .limit(limit)

  if (error || !links?.length) {
    if (error) console.error('[entities] list ideas failed:', error.message)
    return []
  }

  const ideaIds = links.map((l) => l.idea_id)
  const { data: ideas, error: ideasError } = await supabase
    .from('ideas')
    .select('id, raw_content, status, created_at')
    .eq('user_id', userId)
    .in('id', ideaIds)
    .is('deletion_scheduled_at', null)
    .order('created_at', { ascending: false })

  if (ideasError) {
    console.error('[entities] ideas fetch failed:', ideasError.message)
    return []
  }

  return (ideas ?? []) as Array<{
    id: string
    raw_content: string
    status: string
    created_at: string
  }>
}

/** Entity IDs linked to a focal idea. */
export async function getEntityIdsForIdea(
  supabase: SupabaseClient,
  ideaId: string
): Promise<string[]> {
  const { data, error } = await supabase
    .from('idea_entity_links')
    .select('entity_id')
    .eq('idea_id', ideaId)

  if (error) {
    console.error('[entities] getEntityIdsForIdea failed:', error.message)
    return []
  }
  return (data ?? []).map((r) => r.entity_id)
}

/**
 * Co-member idea IDs sharing any entity with the focal idea (for retrieval).
 */
export async function getEntityCoMemberIdeaIds(
  supabase: SupabaseClient,
  userId: string,
  ideaId: string,
  cap = ENTITY_LINKED_EDGE_CAP
): Promise<string[]> {
  const entityIds = await getEntityIdsForIdea(supabase, ideaId)
  if (!entityIds.length) return []

  const { data: links, error } = await supabase
    .from('idea_entity_links')
    .select('idea_id, created_at')
    .eq('user_id', userId)
    .in('entity_id', entityIds)
    .neq('idea_id', ideaId)
    .order('created_at', { ascending: false })
    .limit(cap * 2)

  if (error) {
    console.error('[entities] co-member retrieval failed:', error.message)
    return []
  }

  const ids: string[] = []
  const seen = new Set<string>()
  for (const link of links ?? []) {
    if (seen.has(link.idea_id)) continue
    seen.add(link.idea_id)
    ids.push(link.idea_id)
    if (ids.length >= cap) break
  }
  return ids
}
