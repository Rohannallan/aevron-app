import type { SupabaseClient } from '@supabase/supabase-js'
import type { ResolvedContradiction, SessionMessage } from '@/app/agents/explorer-types'

export interface ResolutionCandidate {
  edge_id: string
  idea_id_a: string
  idea_id_b: string
  content_a: string
  content_b: string
  relationship_type: string
  contradiction: boolean
  contradiction_reason: string | null
}

/** Interrupted assistant drafts are not conclusions, nor evidence for graph edits. */
export function completedExtractionMessages(messages: SessionMessage[]): SessionMessage[] {
  const completed = new Set(messages.filter((message) => message.role === 'assistant' &&
    (!message.stream_status || message.stream_status === 'complete')).map((message) => message.turn_number))
  return messages.filter((message) => completed.has(message.turn_number) &&
    (!message.stream_status || message.stream_status === 'complete'))
}

export async function loadResolutionCandidates(
  supabase: SupabaseClient,
  userId: string,
  ideaId: string | null,
  messages: SessionMessage[],
  onlyContradictions = true
): Promise<ResolutionCandidate[]> {
  const referenced = [...new Set([
    ...(ideaId ? [ideaId] : []),
    ...messages.flatMap((message) => message.retrieved_idea_ids ?? []),
  ])]
  if (referenced.length < 2) return []
  // Both endpoints must have appeared in this session. An account-wide match
  // is not authority to change an unrelated connection.
  let query = supabase.from('knowledge_graph_edges')
    .select('id, source_idea_id, target_idea_id, relationship_type, contradiction, contradiction_reason')
    .eq('user_id', userId).is('archived_at', null)
    .in('source_idea_id', referenced).in('target_idea_id', referenced)
    .order('id').limit(100)
  if (onlyContradictions) query = query.or('contradiction.eq.true,relationship_type.eq.contradicts')
  const { data, error } = await query
  if (error) throw new Error(error.message)
  if (!data?.length) return []
  const ids = [...new Set(data.flatMap((edge) => [edge.source_idea_id, edge.target_idea_id]))]
  const { data: ideas, error: ideaError } = await supabase.from('ideas')
    .select('id, raw_content').eq('user_id', userId).in('id', ids)
  if (ideaError) throw new Error(ideaError.message)
  const owned = new Map((ideas ?? []).map((idea) => [idea.id, idea.raw_content as string]))
  return data.flatMap((edge) => {
    const contentA = owned.get(edge.source_idea_id)
    const contentB = owned.get(edge.target_idea_id)
    if (typeof contentA !== 'string' || typeof contentB !== 'string') return []
    return [{ edge_id: edge.id, idea_id_a: edge.source_idea_id, idea_id_b: edge.target_idea_id,
      content_a: contentA, content_b: contentB, relationship_type: edge.relationship_type,
      contradiction: edge.contradiction, contradiction_reason: edge.contradiction_reason }]
  })
}

/** IDs/snapshots come from the database, never model-authored endpoints.
 * Exact quotes establish provenance, not mathematical validity of a resolution. */
export function validateGraphResolutions(
  raw: unknown,
  candidates: ResolutionCandidate[],
  messages: SessionMessage[]
): ResolvedContradiction[] {
  if (!Array.isArray(raw)) return []
  const byId = new Map(candidates.map((candidate) => [candidate.edge_id, candidate]))
  const users = new Map(completedExtractionMessages(messages).filter((message) => message.role === 'user')
    .map((message) => [message.turn_number, message.content]))
  const seen = new Set<string>()
  return raw.flatMap((value: unknown) => {
    if (!value || typeof value !== 'object') return []
    const item = value as Record<string, unknown>
    const candidate = typeof item.edge_id === 'string' ? byId.get(item.edge_id) : undefined
    if (!candidate || seen.has(candidate.edge_id) || typeof item.resolution_note !== 'string' ||
      !item.resolution_note.trim() || typeof item.evidence_quote !== 'string' ||
      !item.evidence_quote.trim() || !Number.isInteger(item.evidence_turn)) return []
    const quote = item.evidence_quote.trim()
    if (!users.get(item.evidence_turn as number)?.includes(quote)) return []
    seen.add(candidate.edge_id)
    return [{ idea_id_a: candidate.idea_id_a, idea_id_b: candidate.idea_id_b,
      edge_id: candidate.edge_id, resolution_note: item.resolution_note.trim(),
      evidence_turn: item.evidence_turn as number, evidence_quote: quote, snapshot: candidate }]
  })
}
