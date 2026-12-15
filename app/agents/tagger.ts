import { createClient } from '@/lib/supabase/server'
import { AGENT_VERSION_TAGGER } from '@/lib/agents/contracts'
import { isAssertedRelationship } from '@/lib/connections/asserted-edges'
import { filterEdgesBlockedByUserDismiss } from '@/lib/connections/priors'
import {
  getEntityIdsForIdea,
  materializeEntityLinkedEdges,
} from '@/lib/entities'
import type { SupabaseClient } from '@supabase/supabase-js'
import { getOpenAI } from '@/lib/openai/client'

// Agent 1 — Tagger Identity
// Role: Signal finder, not connection maker. Finds semantically close ideas
// for Agent 2 to evaluate. Casts a wide net deliberately — false positives
// for Agent 2 to reject are better than missed genuine connections.
// Success measure: edge survival rate — percentage of edges Agent 2 scores
// above 0.25 and keeps. Low survival rate = threshold miscalibrated.
const TAGGER_MAX_SIMILAR_IDEAS = 5
const TAGGER_MIN_SIMILARITY = 0.25 // Wide net — Agent 2 is the quality gate
const EMBEDDING_MODEL = 'text-embedding-3-small'
/** Word budget for embeddings — headroom under text-embedding-3-small's 8192-token limit. */
export const EMBEDDING_MAX_WORDS = 6000

type SimilarIdea = { id: string; raw_content: string; similarity: number }

/** Truncate text for embedding only — raw_content in the DB is never modified. */
export function truncateTextForEmbedding(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return trimmed
  const words = trimmed.split(/\s+/)
  if (words.length <= EMBEDDING_MAX_WORDS) return trimmed
  return words.slice(0, EMBEDDING_MAX_WORDS).join(' ')
}

/** Embed idea text for similarity tagging. Returns null on failure (never throws). */
export async function createIdeaEmbedding(
  text: string,
  ideaId?: string
): Promise<number[] | null> {
  const input = truncateTextForEmbedding(text)
  if (!input) return null

  try {
    const response = await getOpenAI().embeddings.create({
      model: EMBEDDING_MODEL,
      input,
    })
    const embedding = response.data[0]?.embedding
    if (!embedding?.length) {
      console.error(
        `[tagger] embedding empty idea=${ideaId ?? 'unknown'}`
      )
      return null
    }
    return embedding
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error(`[tagger] embedding failed idea=${ideaId ?? 'unknown'}:`, message)
    return null
  }
}

async function markIdeaTagged(
  supabase: SupabaseClient,
  ideaId: string
): Promise<void> {
  const { error } = await supabase
    .from('ideas')
    .update({
      status: 'tagged',
      last_agent_run: new Date().toISOString(),
      agent_version: AGENT_VERSION_TAGGER,
    })
    .eq('id', ideaId)

  if (error) {
    console.error(`[tagger] mark tagged failed idea=${ideaId}:`, error.message)
  }
}

async function tagIdeaWithClient(
  supabase: SupabaseClient,
  ideaId: string,
  embedding: number[],
  userId: string,
  excludeIdeaIds?: string[]
): Promise<SimilarIdea[]> {
  const t0 = performance.now()
  console.log(`[tagger] starting idea=${ideaId} user=${userId}`)

  // Identity constraint: never slow or block capture. Fail silently always.
  try {
    const { data: similar, error } = await supabase.rpc('find_similar_ideas', {
      query_embedding: embedding,
      match_user_id: userId,
      match_idea_id: ideaId,
      match_count: TAGGER_MAX_SIMILAR_IDEAS,
      exclude_idea_ids: excludeIdeaIds?.length ? excludeIdeaIds : null,
    })

    if (error) {
      console.error(`[tagger] find_similar_ideas failed idea=${ideaId}:`, error.message)
      try {
        const entityIds = await getEntityIdsForIdea(supabase, ideaId)
        if (entityIds.length > 0) {
          await materializeEntityLinkedEdges(supabase, userId, ideaId, entityIds)
        }
      } catch (entityErr) {
        console.error(`[tagger] entity expansion failed idea=${ideaId}:`, entityErr)
      }
      await markIdeaTagged(supabase, ideaId)
      return []
    }

    const filtered = ((similar ?? []) as SimilarIdea[]).filter(
      (s) => s.similarity >= TAGGER_MIN_SIMILARITY
    )

    let edgesWritten = 0

    if (filtered.length > 0) {
      const allowedTargets = await filterEdgesBlockedByUserDismiss(
        supabase,
        userId,
        ideaId,
        filtered.map((s) => s.id)
      )
      const allowedSet = new Set(allowedTargets)

      const edges = filtered
        .filter((s) => allowedSet.has(s.id))
        .map((s) => ({
          source_idea_id: ideaId,
          target_idea_id: s.id,
          user_id: userId,
          relationship_type: 'similar',
          strength_score: Math.min(1, Math.max(0, s.similarity)),
          origin: 'tagger',
        }))

      // Fetch existing family / asserted edges to avoid overwriting them
      const familyTypes = ['parent-child', 'child-parent', 'sibling']

      const { data: existingProtectedEdges } = await supabase
        .from('knowledge_graph_edges')
        .select('source_idea_id, target_idea_id, relationship_type')
        .eq('user_id', userId)
        .or(`source_idea_id.eq.${ideaId},target_idea_id.eq.${ideaId}`)

      const protectedConnectedIds = new Set(
        (existingProtectedEdges ?? [])
          .filter(
            (e) =>
              familyTypes.includes(e.relationship_type ?? '') ||
              isAssertedRelationship(e.relationship_type)
          )
          .map((e) =>
            e.source_idea_id === ideaId ? e.target_idea_id : e.source_idea_id
          )
      )

      const filteredEdges = edges.filter(
        (e) => !protectedConnectedIds.has(e.target_idea_id)
      )

      if (filteredEdges.length > 0) {
        const { error: upsertError } = await supabase
          .from('knowledge_graph_edges')
          .upsert(filteredEdges, { onConflict: 'source_idea_id,target_idea_id' })

        if (upsertError) {
          console.error(`[tagger] edge upsert failed idea=${ideaId}:`, upsertError.message)
        } else {
          edgesWritten = filteredEdges.length
        }
      }
    }

    // Expand candidates via entity co-membership (asserted, archive-exempt)
    try {
      const entityIds = await getEntityIdsForIdea(supabase, ideaId)
      if (entityIds.length > 0) {
        const coMembers = await materializeEntityLinkedEdges(
          supabase,
          userId,
          ideaId,
          entityIds
        )
        if (coMembers.length > 0) {
          console.log(
            `[tagger] entity_linked edges idea=${ideaId} co_members=${coMembers.length}`
          )
        }
      }
    } catch (entityErr) {
      console.error(`[tagger] entity expansion failed idea=${ideaId}:`, entityErr)
    }

    await markIdeaTagged(supabase, ideaId)

    console.log(
      `[tagger] completed idea=${ideaId} edges_written=${edgesWritten} duration_ms=${Math.round(performance.now() - t0)}`
    )
    return filtered
  } catch (err) {
    console.error(`[tagger] unexpected failure idea=${ideaId}:`, err)
    try {
      await markIdeaTagged(supabase, ideaId)
    } catch {
      // swallow — capture must not depend on tagger cleanup
    }
    return []
  }
}

export async function tagIdea(
  ideaId: string,
  embedding: number[],
  userId: string,
  supabase?: SupabaseClient,
  excludeIdeaIds?: string[]
): Promise<SimilarIdea[]> {
  const client = supabase ?? (await createClient())
  return tagIdeaWithClient(client, ideaId, embedding, userId, excludeIdeaIds)
}

/** Embed a raw idea and run similarity tagging (for exploration extraction, etc.). */
export async function runTagger(
  userId: string,
  ideaId: string,
  supabase: SupabaseClient
): Promise<SimilarIdea[]> {
  try {
    const { data: idea, error: fetchError } = await supabase
      .from('ideas')
      .select('raw_content')
      .eq('id', ideaId)
      .eq('user_id', userId)
      .single()

    if (fetchError || !idea) {
      console.error(
        `[tagger] runTagger fetch failed idea=${ideaId}:`,
        fetchError?.message ?? 'idea not found'
      )
      return []
    }

    const embedding = await createIdeaEmbedding(idea.raw_content, ideaId)
    if (!embedding) return []

    const { error: updateError } = await supabase
      .from('ideas')
      .update({ embedding: embedding as unknown as string })
      .eq('id', ideaId)

    if (updateError) {
      console.error(`[tagger] embedding update failed idea=${ideaId}:`, updateError.message)
      return []
    }

    return tagIdeaWithClient(supabase, ideaId, embedding, userId)
  } catch (err) {
    console.error(`[tagger] runTagger failed idea=${ideaId}:`, err)
    return []
  }
}
