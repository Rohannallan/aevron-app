import type { SupabaseClient } from '@supabase/supabase-js'
import { THREAD_CENTROID_LAMBDA } from '@/lib/threads/constants'
import {
  euclideanDistance,
  parseEmbedding,
  weightedCentroid,
} from '@/lib/threads/math'
import {
  extractDomainTerms,
  mergeDomainTerms,
} from '@/lib/threads/vocabulary'

export type SpineResult = {
  ok: boolean
  error?: string
}

/** Recompute positions, centroid, domain_terms, capture_count for a thread. */
export async function rebuildThreadSpine(
  supabase: SupabaseClient,
  userId: string,
  threadId: string
): Promise<SpineResult> {
  const { data: thread, error: threadErr } = await supabase
    .from('threads')
    .select('id, centroid')
    .eq('id', threadId)
    .eq('user_id', userId)
    .maybeSingle()

  if (threadErr || !thread) {
    return { ok: false, error: threadErr?.message ?? 'Thread not found' }
  }

  const previousCentroid = parseEmbedding(thread.centroid)

  const { data: members, error: memErr } = await supabase
    .from('thread_memberships')
    .select('id, idea_id, position, confirmed_at')
    .eq('thread_id', threadId)
    .order('position', { ascending: true })

  if (memErr) return { ok: false, error: memErr.message }

  const ordered = members ?? []
  for (let i = 0; i < ordered.length; i++) {
    const nextPos = i + 1
    if ((ordered[i]!.position as number) !== nextPos) {
      await supabase
        .from('thread_memberships')
        .update({ position: nextPos })
        .eq('id', ordered[i]!.id)
    }
  }

  const ideaIds = ordered.map((m) => m.idea_id as string)
  let nextCentroid: number[] | null = null
  let domainTerms: string[] = []

  if (ideaIds.length) {
    const { data: ideas } = await supabase
      .from('ideas')
      .select('id, raw_content, embedding')
      .in('id', ideaIds)

    const byId = new Map(
      (ideas ?? []).map((row) => [
        row.id as string,
        {
          content: (row.raw_content as string) ?? '',
          embedding: parseEmbedding(row.embedding),
        },
      ])
    )

    const embeddingsNewestFirst: number[][] = []
    for (let i = ideaIds.length - 1; i >= 0; i--) {
      const emb = byId.get(ideaIds[i]!)?.embedding
      if (emb?.length) embeddingsNewestFirst.push(emb)
    }
    nextCentroid = weightedCentroid(embeddingsNewestFirst, THREAD_CENTROID_LAMBDA)

    for (const id of ideaIds) {
      const content = byId.get(id)?.content ?? ''
      domainTerms = mergeDomainTerms(domainTerms, extractDomainTerms(content))
    }
  }

  if (nextCentroid && previousCentroid) {
    const delta = euclideanDistance(nextCentroid, previousCentroid)
    if (Number.isFinite(delta)) {
      await supabase.from('thread_centroid_moves').insert({
        thread_id: threadId,
        user_id: userId,
        idea_id: null,
        delta,
        capture_count_after: ideaIds.length,
      })
    }
  }

  const { error: updErr } = await supabase
    .from('threads')
    .update({
      centroid: nextCentroid,
      domain_terms: domainTerms,
      capture_count: ideaIds.length,
      status: ideaIds.length > 0 ? 'active' : 'quiet',
      last_activity_at: new Date().toISOString(),
    })
    .eq('id', threadId)
    .eq('user_id', userId)

  if (updErr) return { ok: false, error: updErr.message }
  return { ok: true }
}
