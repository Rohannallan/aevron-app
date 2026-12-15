import type { SupabaseClient } from '@supabase/supabase-js'

export type SynthesisPageRow = {
  id: string
  title: string | null
  hidden_thesis: string
  development_angle: string
  wrong_if: string | null
  cluster_idea_ids: string[]
  bridge_idea_id: string | null
  confidence_score: number
  created_at: string
  surprise_reaction: 'yes_new' | 'partially' | 'already_knew' | null
}

export type SynthesisPageIdeaRow = {
  id: string
  raw_content: string
  themes: string[] | null
}

export type SynthesisPageSnapshot = {
  syntheses: SynthesisPageRow[]
  ideas: SynthesisPageIdeaRow[]
}

function wrongIfFromRow(row: {
  wrong_if?: unknown
  specialist_stance?: unknown
}): string | null {
  if (typeof row.wrong_if === 'string' && row.wrong_if.trim()) {
    return row.wrong_if.trim()
  }
  const stance = row.specialist_stance
  if (stance && typeof stance === 'object' && 'claim_wrong_if' in stance) {
    const nested = (stance as { claim_wrong_if?: unknown }).claim_wrong_if
    if (typeof nested === 'string' && nested.trim()) return nested.trim()
  }
  return null
}

const SYNTHESIS_SELECT =
  'id, title, hidden_thesis, development_angle, wrong_if, specialist_stance, cluster_idea_ids, bridge_idea_id, confidence_score, status, created_at, surprise_reaction'

export async function bootstrapSynthesisPageData(
  supabase: SupabaseClient,
  userId: string
): Promise<SynthesisPageSnapshot> {
  const { data: syntheses } = await supabase
    .from('syntheses')
    .select(SYNTHESIS_SELECT)
    .eq('user_id', userId)
    .eq('status', 'complete')
    .order('created_at', { ascending: false })

  const rows = syntheses ?? []
  const allIdeaIds = [...new Set(rows.flatMap(s => s.cluster_idea_ids as string[]))]

  const { data: ideas } =
    allIdeaIds.length > 0
      ? await supabase.from('ideas').select('id, raw_content, themes').in('id', allIdeaIds)
      : { data: [] as SynthesisPageIdeaRow[] }

  return {
    syntheses: rows.map(s => ({
      id: s.id as string,
      title: (s.title as string | null) ?? null,
      hidden_thesis: (s.hidden_thesis as string) ?? '',
      development_angle: (s.development_angle as string) ?? '',
      wrong_if: wrongIfFromRow(s),
      cluster_idea_ids: s.cluster_idea_ids as string[],
      bridge_idea_id: (s.bridge_idea_id as string | null) ?? null,
      confidence_score: s.confidence_score as number,
      created_at: s.created_at as string,
      surprise_reaction: (s.surprise_reaction as SynthesisPageRow['surprise_reaction']) ?? null,
    })),
    ideas: ((ideas ?? []) as SynthesisPageIdeaRow[]).map(i => ({
      id: i.id as string,
      raw_content: i.raw_content as string,
      themes: (i.themes as string[] | null) ?? null,
    })),
  }
}
