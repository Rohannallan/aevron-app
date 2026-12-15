'use server'

import { createClient } from '@/lib/supabase/server'
import { pendingDeleteCutoffIso } from '@/lib/ideas/lifecycle'
import { excludePendingDeleteIdeas, onlyPendingDeleteIdeas } from '@/lib/ideas/active-queries'
import { revalidatePath } from 'next/cache'
import { invalidateUserAppCache } from '@/lib/data/invalidate-user-cache'

export type DeletionImpact = {
  edgeCount: number
  neighborCount: number
  neighborPreview: { id: string; raw_content: string }[]
  connectionStrength: 'none' | 'weak' | 'strong'
}

export async function getIdeaDeletionImpact(ideaId: string): Promise<
  { ok: true; impact: DeletionImpact } | { ok: false; error: string }
> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: 'Session expired, please refresh' }

  const { data: idea, error: ideaErr } = await excludePendingDeleteIdeas(
    supabase.from('ideas').select('id').eq('id', ideaId).eq('user_id', user.id)
  ).maybeSingle()

  if (ideaErr || !idea) return { ok: false, error: 'Thought not found or already pending delete.' }

  const { data: edges, error: edgeErr } = await supabase
    .from('knowledge_graph_edges')
    .select('source_idea_id, target_idea_id, strength_score')
    .or(`source_idea_id.eq.${ideaId},target_idea_id.eq.${ideaId}`)

  if (edgeErr) return { ok: false, error: edgeErr.message }

  const neighborIds = new Set<string>()
  for (const e of edges ?? []) {
    if (e.source_idea_id !== ideaId) neighborIds.add(e.source_idea_id)
    if (e.target_idea_id !== ideaId) neighborIds.add(e.target_idea_id)
  }

  const scores = (edges ?? []).map(e => e.strength_score as number)
  const maxScore = scores.length > 0 ? Math.max(...scores) : null
  const connectionStrength: 'none' | 'weak' | 'strong' =
    maxScore === null ? 'none'
    : maxScore >= 0.5  ? 'strong'
    : 'weak'

  const ids = [...neighborIds]
  let preview: { id: string; raw_content: string }[] = []
  if (ids.length > 0) {
    const { data: neighbors } = await excludePendingDeleteIdeas(
      supabase.from('ideas').select('id, raw_content').eq('user_id', user.id).in('id', ids)
    ).limit(8)
    preview = (neighbors ?? []).map((n) => {
      const raw = n.raw_content as string
      const short = raw.length > 100 ? `${raw.slice(0, 100)}…` : raw
      return { id: n.id as string, raw_content: short }
    })
  }

  return {
    ok: true,
    impact: {
      edgeCount: edges?.length ?? 0,
      neighborCount: neighborIds.size,
      neighborPreview: preview,
      connectionStrength,
    },
  }
}

export async function scheduleIdeaDeletion(ideaId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: 'Session expired, please refresh' }

  const at = pendingDeleteCutoffIso()
  const { data, error } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .update({ deletion_scheduled_at: at })
      .eq('id', ideaId)
      .eq('user_id', user.id)
  )
    .select('id')
    .maybeSingle()

  if (error) return { ok: false, error: error.message }
  if (!data) return { ok: false, error: 'Could not schedule delete (already pending or not found).' }

  revalidatePath('/dashboard')
  revalidatePath('/graph')
  invalidateUserAppCache(user.id)
  return { ok: true }
}

export async function restoreIdea(ideaId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: 'Session expired, please refresh' }

  const { data, error } = await onlyPendingDeleteIdeas(
    supabase
      .from('ideas')
      .update({ deletion_scheduled_at: null })
      .eq('id', ideaId)
      .eq('user_id', user.id)
  )
    .select('id')
    .maybeSingle()

  if (error) return { ok: false, error: error.message }
  if (!data) return { ok: false, error: 'Nothing to restore.' }

  revalidatePath('/dashboard')
  revalidatePath('/graph')
  invalidateUserAppCache(user.id)
  return { ok: true }
}
