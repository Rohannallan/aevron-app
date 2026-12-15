import type { SupabaseClient } from '@supabase/supabase-js'
import { isLiteratureCaptureHint } from '@/lib/threads/working-question'
import type { CaptureRole } from '@/lib/threads/types'

export type LabelCaptureRoleArgs = {
  supabase: SupabaseClient
  userId: string
  threadId: string
  ideaId: string
  captureText: string
}

function tokenSet(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 3)
  )
}

function overlapRatio(a: string, b: string): number {
  const sa = tokenSet(a)
  const sb = tokenSet(b)
  if (sa.size < 3 || sb.size < 3) return 0
  let hit = 0
  for (const t of sa) {
    if (sb.has(t)) hit++
  }
  return hit / sa.size
}

async function hasSupportsEdge(args: {
  supabase: SupabaseClient
  userId: string
  ideaId: string
  priorIds: string[]
}): Promise<boolean> {
  if (!args.priorIds.length) return false
  const priorSet = new Set(args.priorIds)
  const { data, error } = await args.supabase
    .from('knowledge_graph_edges')
    .select('source_idea_id, target_idea_id, relationship_type')
    .eq('user_id', args.userId)
    .is('archived_at', null)
    .or(
      `source_idea_id.eq.${args.ideaId},target_idea_id.eq.${args.ideaId}`
    )

  if (error) {
    console.error('[threads/evidence-labels] edge lookup failed:', error.message)
    return false
  }

  return (data ?? []).some((edge) => {
    if (edge.relationship_type !== 'supports') return false
    const sourceId = edge.source_idea_id as string
    const targetId = edge.target_idea_id as string
    return (
      (sourceId === args.ideaId && priorSet.has(targetId)) ||
      (targetId === args.ideaId && priorSet.has(sourceId))
    )
  })
}

/**
 * Heuristic capture role — no LLM. Used when THREADS_RESEARCH_LLM_ENABLED is off.
 */
export function inferCaptureRoleHeuristic(args: {
  captureText: string
  priorCaptureTexts: string[]
}): CaptureRole {
  const text = args.captureText.replace(/\s+/g, ' ').trim()
  if (!text) return 'fragment'

  if (isLiteratureCaptureHint(text)) return 'literature'

  const prior = args.priorCaptureTexts.filter(Boolean)
  if (prior.some((p) => overlapRatio(text, p) >= 0.72)) return 'restates'

  const lower = text.toLowerCase()
  if (
    text.endsWith('?') ||
    /\b(test|falsif|disprove|counterexample|null result|placebo)\b/i.test(lower)
  ) {
    return 'test'
  }

  if (
    /\b(support|confirms|consistent with|aligns with|evidence for|data show)\b/i.test(
      lower
    )
  ) {
    return 'support'
  }

  return 'fragment'
}

export async function persistCaptureRole(args: LabelCaptureRoleArgs): Promise<void> {
  const { supabase, userId, threadId, ideaId, captureText } = args

  const { data: priorMembers } = await supabase
    .from('thread_memberships')
    .select('idea_id, position')
    .eq('thread_id', threadId)
    .neq('idea_id', ideaId)
    .order('position', { ascending: true })

  const priorIds = (priorMembers ?? []).map((m) => m.idea_id as string)
  let priorTexts: string[] = []
  if (priorIds.length) {
    const { data: ideas } = await supabase
      .from('ideas')
      .select('id, raw_content')
      .in('id', priorIds)
    priorTexts = (ideas ?? []).map((i) => (i.raw_content as string) ?? '')
  }

  let role = inferCaptureRoleHeuristic({
    captureText,
    priorCaptureTexts: priorTexts,
  })

  if (role !== 'literature' && role !== 'restates') {
    const supports = await hasSupportsEdge({
      supabase,
      userId,
      ideaId,
      priorIds,
    })
    if (supports) role = 'support'
  }

  const literature_source =
    role === 'literature'
      ? captureText.trim().slice(0, 280) || null
      : null

  const { error } = await supabase
    .from('thread_memberships')
    .update({
      capture_role: role,
      literature_source,
    })
    .eq('thread_id', threadId)
    .eq('user_id', userId)
    .eq('idea_id', ideaId)

  if (error) {
    console.error('[threads/evidence-labels] persist failed:', error.message)
  }
}
