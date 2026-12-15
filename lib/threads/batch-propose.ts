import type { SupabaseClient } from '@supabase/supabase-js'
import { confirmThreadAssignment } from '@/lib/threads/classify'
import { cosineSimilarity, parseEmbedding } from '@/lib/threads/math'
import { extractDomainTerms, vocabularyOverlapScore } from '@/lib/threads/vocabulary'
import {
  THREAD_COMBINED_LAYER1_WEIGHT,
  THREAD_COMBINED_LAYER2_WEIGHT,
  THREAD_NEW_THREAD_COMBINED_FLOOR,
} from '@/lib/threads/constants'
import { scheduleThreadPostConfirm } from '@/lib/threads/research-update'

export type BatchProposeCluster = {
  provisionalId: string
  title: string
  ideaIds: string[]
  domainTerms: string[]
  avgInternalSimilarity: number
}

export type BatchProposeResult = {
  clusters: BatchProposeCluster[]
  unassignedIdeaIds: string[]
  error?: string
}

type IdeaRow = {
  id: string
  raw_content: string
  embedding: unknown
  created_at: string
}

function proposeTitle(text: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim()
  if (!cleaned) return 'Untitled thread'
  const sentence = cleaned.split(/(?<=[.!?])\s+/)[0] ?? cleaned
  return sentence.slice(0, 80).trim() || 'Untitled thread'
}

/**
 * Offline batch propose: greedy clustering of embedded ideas by cosine + vocab.
 * Does not write threads until `commitBatchThreadProposals` (review/soft-assign).
 *
 * Join criterion uses AVERAGE cosine to current members (not max) so A~B and
 * B~C cannot single-link-chain C into a cluster where A and C are dissimilar.
 */
export async function proposeThreadsOffline(
  supabase: SupabaseClient,
  userId: string,
  options?: { limit?: number; similarityFloor?: number }
): Promise<BatchProposeResult> {
  const limit = options?.limit ?? 200
  const similarityFloor = options?.similarityFloor ?? 0.45

  try {
    const { data: already } = await supabase
      .from('thread_memberships')
      .select('idea_id')
      .eq('user_id', userId)

    const assigned = new Set((already ?? []).map((r) => r.idea_id as string))

    const { data, error } = await supabase
      .from('ideas')
      .select('id, raw_content, embedding, created_at')
      .eq('user_id', userId)
      .not('embedding', 'is', null)
      .order('created_at', { ascending: true })
      .limit(limit)

    if (error) {
      return { clusters: [], unassignedIdeaIds: [], error: error.message }
    }

    const ideas = ((data ?? []) as IdeaRow[]).filter((i) => !assigned.has(i.id))
    const parsed = ideas
      .map((idea) => ({
        idea,
        embedding: parseEmbedding(idea.embedding),
        terms: extractDomainTerms(idea.raw_content ?? ''),
      }))
      .filter((x) => x.embedding)

    const used = new Set<string>()
    const clusters: BatchProposeCluster[] = []
    let provisional = 0

    for (let i = 0; i < parsed.length; i++) {
      const seed = parsed[i]!
      if (used.has(seed.idea.id)) continue

      const members = [seed]
      used.add(seed.idea.id)

      for (let j = i + 1; j < parsed.length; j++) {
        const cand = parsed[j]!
        if (used.has(cand.idea.id)) continue

        let simSum = 0
        for (const m of members) {
          simSum += cosineSimilarity(m.embedding!, cand.embedding!)
        }
        const avgSim = simSum / members.length
        const { score: vocab } = vocabularyOverlapScore(
          cand.terms,
          extractDomainTerms(members.map((m) => m.idea.raw_content).join(' '))
        )
        const combined =
          THREAD_COMBINED_LAYER1_WEIGHT * avgSim +
          THREAD_COMBINED_LAYER2_WEIGHT * vocab

        if (
          avgSim >= similarityFloor &&
          combined >= THREAD_NEW_THREAD_COMBINED_FLOOR * 0.85
        ) {
          members.push(cand)
          used.add(cand.idea.id)
        }
      }

      if (members.length < 2) {
        used.delete(seed.idea.id)
        continue
      }

      let pairSimSum = 0
      let pairs = 0
      for (let a = 0; a < members.length; a++) {
        for (let b = a + 1; b < members.length; b++) {
          pairSimSum += cosineSimilarity(
            members[a]!.embedding!,
            members[b]!.embedding!
          )
          pairs += 1
        }
      }

      provisional += 1
      clusters.push({
        provisionalId: `batch-${provisional}`,
        title: proposeTitle(members[0]!.idea.raw_content),
        ideaIds: members.map((m) => m.idea.id),
        domainTerms: extractDomainTerms(
          members.map((m) => m.idea.raw_content).join('\n')
        ),
        avgInternalSimilarity: pairs ? pairSimSum / pairs : 0,
      })
    }

    const unassignedIdeaIds = parsed
      .filter((p) => !used.has(p.idea.id))
      .map((p) => p.idea.id)

    return { clusters, unassignedIdeaIds }
  } catch (err) {
    return {
      clusters: [],
      unassignedIdeaIds: [],
      error: err instanceof Error ? err.message : 'batch propose failed',
    }
  }
}

async function loadIdeaEmbedding(
  supabase: SupabaseClient,
  userId: string,
  ideaId: string
): Promise<{ raw_content: string; embedding: number[] } | null> {
  const { data } = await supabase
    .from('ideas')
    .select('id, raw_content, embedding')
    .eq('id', ideaId)
    .eq('user_id', userId)
    .maybeSingle()
  const embedding = parseEmbedding(data?.embedding)
  if (!data || !embedding) return null
  return {
    raw_content: (data.raw_content as string) ?? '',
    embedding,
  }
}

/**
 * Fresh membership check — propose-time cluster lists can go stale if the
 * thinker confirms an idea onto a live thread before batch commit.
 */
async function getFreshMembership(
  supabase: SupabaseClient,
  userId: string,
  ideaId: string
): Promise<{ thread_id: string } | null> {
  const { data } = await supabase
    .from('thread_memberships')
    .select('thread_id')
    .eq('idea_id', ideaId)
    .eq('user_id', userId)
    .maybeSingle()
  if (!data?.thread_id) return null
  return { thread_id: data.thread_id as string }
}

/** Soft-commit proposed clusters as threads + memberships (batch source). */
export async function commitBatchThreadProposals(
  supabase: SupabaseClient,
  userId: string,
  clusters: BatchProposeCluster[]
): Promise<{ committed: number; errors: string[] }> {
  let committed = 0
  const errors: string[] = []

  for (const cluster of clusters) {
    if (!cluster.ideaIds.length) continue

    const firstId = cluster.ideaIds[0]!

    const headMembership = await getFreshMembership(supabase, userId, firstId)
    if (headMembership) {
      errors.push(
        `Skipped ${firstId}: already classified onto a different thread since proposal was generated`
      )
      continue
    }

    const first = await loadIdeaEmbedding(supabase, userId, firstId)
    if (!first) {
      errors.push(`Missing embedding for ${firstId}`)
      continue
    }

    const head = await confirmThreadAssignment({
      supabase,
      userId,
      ideaId: firstId,
      captureText: first.raw_content || cluster.title,
      captureEmbedding: first.embedding,
      threadId: null,
      title: cluster.title,
      assignmentSource: 'batch',
      confirmedBy: 'batch',
    })

    if (!head.ok || !head.threadId) {
      errors.push(head.error ?? `Failed to create thread for ${firstId}`)
      continue
    }
    committed += 1

    for (const siblingId of cluster.ideaIds.slice(1)) {
      const siblingMembership = await getFreshMembership(
        supabase,
        userId,
        siblingId
      )
      if (siblingMembership) {
        errors.push(
          `Skipped ${siblingId}: already classified onto a different thread since proposal was generated`
        )
        continue
      }

      const sibling = await loadIdeaEmbedding(supabase, userId, siblingId)
      if (!sibling) {
        errors.push(`Missing embedding for ${siblingId}`)
        continue
      }
      const result = await confirmThreadAssignment({
        supabase,
        userId,
        ideaId: siblingId,
        captureText: sibling.raw_content || cluster.title,
        captureEmbedding: sibling.embedding,
        threadId: head.threadId,
        assignmentSource: 'batch',
        confirmedBy: 'batch',
      })
      if (!result.ok) {
        errors.push(result.error ?? `Failed ${siblingId}`)
      } else {
        committed += 1
      }
    }

    // One synthesis per resulting thread after head + siblings finish
    scheduleThreadPostConfirm({
      supabase,
      userId,
      threadId: head.threadId,
      triggerIdeaId: firstId,
    })
  }

  return { committed, errors }
}
