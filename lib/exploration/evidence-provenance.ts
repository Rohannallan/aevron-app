import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'

export interface EvidenceRef {
  sourceType:
    | 'session_message'
    | 'graph_idea'
    | 'import_source'
    | 'uploaded_file'
    | 'web_source'
    | 'calculation'
  sourceId: string
  authorRole: 'user' | 'assistant' | 'system' | 'tool' | 'external' | 'unknown'
  stance: 'asserted' | 'quoted' | 'hypothetical' | 'rejected' | 'unknown'
  quote: string
  contentHash: string
  locator: Record<string, string | number | null>
  sourceDeleted?: boolean
}

export function evidenceContentHash(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex')
}

/** Missing legacy provenance is unknown, never evidence of endorsement. */
export async function loadIdeaProvenance(
  supabase: SupabaseClient, userId: string, ideaIds: string[]
): Promise<Map<string, EvidenceRef[]>> {
  const result = new Map<string, EvidenceRef[]>()
  if (!ideaIds.length) return result
  const { data, error } = await supabase.from('idea_provenance')
    .select('idea_id, evidence_refs').eq('user_id', userId).in('idea_id', ideaIds)
  if (error) throw new Error('Could not load evidence provenance')
  for (const row of data ?? []) result.set(row.idea_id, row.evidence_refs as EvidenceRef[])
  return result
}
