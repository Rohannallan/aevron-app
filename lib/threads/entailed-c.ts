import type { SupabaseClient } from '@supabase/supabase-js'
import { sanitizeClaimInsight } from '@/lib/claims/language'
import { isClaimRelationshipType } from '@/lib/claims/types'
import { isThreadsResearchLlmEnabled } from '@/lib/threads/research-flags'
import type { ThreadEntailedClaimView } from '@/lib/threads/types'

const MAX_PENDING = 3

const TYPED_EDGE_TYPES = new Set([
  'supports',
  'tests',
  'contradicts',
  'elaborates',
])

type MemberRow = {
  ideaId: string
  position: number
  content: string
  captureRole: string | null
}

type GraphCandidate = {
  claim_text: string
  premise_idea_ids: string[]
  falsifier: string | null
  reasoning: string | null
}

type EdgeRow = {
  source_idea_id: string
  target_idea_id: string
  relationship_type: string | null
  insight: string | null
  contradiction: boolean | null
  contradiction_reason: string | null
  strength_score: number | null
}

export function normalizeEntailedClaimKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function sortPremisesByPosition(
  ids: string[],
  positionById: Map<string, number>
): string[] {
  return [...ids].sort(
    (a, b) => (positionById.get(a) ?? 0) - (positionById.get(b) ?? 0)
  )
}

function premisesPassLiteratureRule(
  premiseIds: string[],
  roleById: Map<string, string | null>
): boolean {
  if (!premiseIds.length) return false
  return premiseIds.some((id) => roleById.get(id) !== 'literature')
}

async function loadExistingClaimKeys(
  supabase: SupabaseClient,
  threadId: string
): Promise<Set<string>> {
  const keys = new Set<string>()
  const [{ data: pending }, { data: kept }] = await Promise.all([
    supabase
      .from('thread_entailed_claims')
      .select('claim_text')
      .eq('thread_id', threadId)
      .eq('status', 'pending'),
    supabase
      .from('thread_working_conjectures')
      .select('claim_text')
      .eq('thread_id', threadId),
  ])
  for (const row of [...(pending ?? []), ...(kept ?? [])]) {
    const text = (row.claim_text as string | undefined)?.trim()
    if (text) keys.add(normalizeEntailedClaimKey(text))
  }
  return keys
}

async function trimPendingQueue(
  supabase: SupabaseClient,
  threadId: string,
  userId: string
): Promise<void> {
  const { data: pending, error } = await supabase
    .from('thread_entailed_claims')
    .select('id')
    .eq('thread_id', threadId)
    .eq('user_id', userId)
    .eq('status', 'pending')
    .order('created_at', { ascending: true })

  if (error || !pending?.length) return
  const overflow = pending.length - MAX_PENDING + 1
  if (overflow <= 0) return

  const ids = pending.slice(0, overflow).map((row) => row.id as string)
  const { error: deleteErr } = await supabase
    .from('thread_entailed_claims')
    .delete()
    .in('id', ids)
    .eq('user_id', userId)
  if (deleteErr) {
    console.error('[thread-entailed-c] trim pending failed:', deleteErr.message)
  }
}

function pickGraphCandidate(args: {
  triggerId: string
  members: MemberRow[]
  edges: EdgeRow[]
}): GraphCandidate | null {
  const { triggerId, members, edges } = args
  const contentById = new Map(members.map((m) => [m.ideaId, m.content]))
  const positionById = new Map(members.map((m) => [m.ideaId, m.position]))
  const priorIds = new Set(
    members.filter((m) => m.ideaId !== triggerId).map((m) => m.ideaId)
  )
  if (!priorIds.size) return null

  const candidates = edges
    .filter((edge) => {
      const touchesTrigger =
        edge.source_idea_id === triggerId || edge.target_idea_id === triggerId
      if (!touchesTrigger) return false
      const otherId =
        edge.source_idea_id === triggerId
          ? edge.target_idea_id
          : edge.source_idea_id
      if (!priorIds.has(otherId)) return false
      return (
        edge.contradiction === true ||
        TYPED_EDGE_TYPES.has(edge.relationship_type ?? '')
      )
    })
    .sort(
      (a, b) => (b.strength_score ?? 0) - (a.strength_score ?? 0)
    )

  for (const edge of candidates) {
    const otherId =
      edge.source_idea_id === triggerId
        ? edge.target_idea_id
        : edge.source_idea_id
    const textA = contentById.get(triggerId) ?? ''
    const textB = contentById.get(otherId) ?? ''
    const raw =
      edge.insight?.trim() ||
      (edge.contradiction ? edge.contradiction_reason?.trim() : '') ||
      ''
    if (!raw) continue

    const claim = sanitizeClaimInsight(raw, textA, textB)
    if (!claim) continue

    const rel = edge.contradiction
      ? 'contradicts'
      : (edge.relationship_type ?? 'connection')
    const reasoning = isClaimRelationshipType(rel)
      ? `From ${rel} between captures`
      : 'From a typed connection between captures'

    return {
      claim_text: claim,
      premise_idea_ids: sortPremisesByPosition(
        [triggerId, otherId],
        positionById
      ),
      falsifier: null,
      reasoning,
    }
  }

  return null
}

async function loadGraphCandidate(args: {
  supabase: SupabaseClient
  userId: string
  triggerId: string
  members: MemberRow[]
}): Promise<GraphCandidate | null> {
  const memberIds = args.members.map((m) => m.ideaId)
  const memberSet = new Set(memberIds)
  const { data: edges, error } = await args.supabase
    .from('knowledge_graph_edges')
    .select(
      'source_idea_id, target_idea_id, relationship_type, insight, contradiction, contradiction_reason, strength_score'
    )
    .eq('user_id', args.userId)
    .is('archived_at', null)
    .in('source_idea_id', memberIds)
    .in('target_idea_id', memberIds)

  if (error) {
    console.error('[thread-entailed-c] edge load failed:', error.message)
    return null
  }

  const scoped = (edges ?? []).filter(
    (edge) =>
      memberSet.has(edge.source_idea_id as string) &&
      memberSet.has(edge.target_idea_id as string)
  ) as EdgeRow[]

  return pickGraphCandidate({
    triggerId: args.triggerId,
    members: args.members,
    edges: scoped,
  })
}

export async function runThreadEntailedC(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  triggerIdeaId?: string | null
}): Promise<ThreadEntailedClaimView | null> {
  const { supabase, userId, threadId, triggerIdeaId } = args

  const { data: members, error: memErr } = await supabase
    .from('thread_memberships')
    .select('idea_id, position, capture_role, evidence_status')
    .eq('thread_id', threadId)
    .eq('user_id', userId)
    .order('position', { ascending: true })

  if (memErr || !members || members.length < 2) {
    return null
  }

  const counted = members.filter((m) => m.evidence_status !== 'out' && m.evidence_status !== 'candidate')
  if (counted.length < 2) return null

  const ideaIds = counted.map((m) => m.idea_id as string)
  const { data: ideas } = await supabase
    .from('ideas')
    .select('id, raw_content')
    .in('id', ideaIds)

  const contentById = new Map(
    (ideas ?? []).map((i) => [i.id as string, (i.raw_content as string) ?? ''])
  )

  const memberRows: MemberRow[] = counted.map((m) => ({
    ideaId: m.idea_id as string,
    position: m.position as number,
    content: contentById.get(m.idea_id as string) ?? '',
    captureRole: (m.capture_role as string | null) ?? null,
  }))

  const triggerId =
    triggerIdeaId && memberRows.some((m) => m.ideaId === triggerIdeaId)
      ? triggerIdeaId
      : memberRows[memberRows.length - 1]!.ideaId

  let candidate =
    (await loadGraphCandidate({
      supabase,
      userId,
      triggerId,
      members: memberRows,
    })) ?? null

  if (!candidate && isThreadsResearchLlmEnabled()) {
    console.log('[thread-entailed-c] LLM fallback not implemented yet')
  }

  if (!candidate) return null

  const roleById = new Map(memberRows.map((m) => [m.ideaId, m.captureRole]))
  if (!premisesPassLiteratureRule(candidate.premise_idea_ids, roleById)) {
    return null
  }

  const existingKeys = await loadExistingClaimKeys(supabase, threadId)
  if (existingKeys.has(normalizeEntailedClaimKey(candidate.claim_text))) {
    return null
  }

  await trimPendingQueue(supabase, threadId, userId)

  const { data: inserted, error: insertErr } = await supabase
    .from('thread_entailed_claims')
    .insert({
      thread_id: threadId,
      user_id: userId,
      claim_text: candidate.claim_text,
      premise_idea_ids: candidate.premise_idea_ids,
      falsifier: candidate.falsifier,
      reasoning: candidate.reasoning,
      status: 'pending',
    })
    .select(
      'id, claim_text, premise_idea_ids, falsifier, reasoning, status, created_at'
    )
    .single()

  if (insertErr || !inserted) {
    console.error('[thread-entailed-c] insert failed:', insertErr?.message)
    return null
  }

  console.log('[thread-entailed-c] generated pending claim', {
    threadId,
    entailedClaimId: inserted.id,
  })

  return {
    id: inserted.id as string,
    claim_text: inserted.claim_text as string,
    premise_idea_ids: (inserted.premise_idea_ids as string[]) ?? [],
    falsifier: (inserted.falsifier as string | null) ?? null,
    reasoning: (inserted.reasoning as string | null) ?? null,
    status: inserted.status as ThreadEntailedClaimView['status'],
    created_at: inserted.created_at as string,
  }
}
