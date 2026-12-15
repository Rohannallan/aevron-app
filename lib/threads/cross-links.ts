import type { SupabaseClient } from '@supabase/supabase-js'
import type { ThreadCrossLinkView } from '@/lib/threads/types'

type CrossLinkRow = {
  id: string
  source_thread_id: string
  target_thread_id: string
  trigger_idea_id: string
  layer1_score: number | null
  layer2_score: number | null
  created_at: string
}

/**
 * Directed cross-thread links touching this thread (as source or target).
 * direction='source' → this thread originated the link (created from a
 * cross_thread_link classification against the other).
 * direction='target' → another thread linked to this one.
 */
export async function loadThreadCrossLinks(
  supabase: SupabaseClient,
  threadId: string,
  userId: string
): Promise<ThreadCrossLinkView[]> {
  const { data, error } = await supabase
    .from('thread_cross_links')
    .select(
      'id, source_thread_id, target_thread_id, trigger_idea_id, layer1_score, layer2_score, created_at'
    )
    .eq('user_id', userId)
    .or(`source_thread_id.eq.${threadId},target_thread_id.eq.${threadId}`)
    .order('created_at', { ascending: false })

  if (error) {
    console.error('[threads/cross-links]', error.message)
    return []
  }

  const rows = (data ?? []) as CrossLinkRow[]
  if (!rows.length) return []

  const otherIds = [
    ...new Set(
      rows.map((row) =>
        row.source_thread_id === threadId
          ? row.target_thread_id
          : row.source_thread_id
      )
    ),
  ]

  const { data: threadRows, error: threadErr } = await supabase
    .from('threads')
    .select('id, title')
    .eq('user_id', userId)
    .in('id', otherIds)

  if (threadErr) {
    console.error('[threads/cross-links] titles:', threadErr.message)
  }

  const titleById = new Map(
    (threadRows ?? []).map((t) => [
      t.id as string,
      ((t.title as string | null)?.trim() || 'Untitled') as string,
    ])
  )

  return rows.map((row) => {
    const isSource = row.source_thread_id === threadId
    const otherThreadId = isSource
      ? row.target_thread_id
      : row.source_thread_id
    return {
      linkId: row.id,
      otherThreadId,
      otherThreadTitle: titleById.get(otherThreadId) ?? 'Untitled',
      direction: isSource ? ('source' as const) : ('target' as const),
      triggerIdeaId: row.trigger_idea_id,
      layer1_score: row.layer1_score,
      layer2_score: row.layer2_score,
      created_at: row.created_at,
    }
  })
}
