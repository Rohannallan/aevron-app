import type { SupabaseClient } from '@supabase/supabase-js'
import { pickWorkingQuestionFromCaptures } from '@/lib/threads/working-question'

const OVERLAP_REVIEW_THRESHOLD = 0.3

function tokenSet(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 3)
  )
}

/** Share of tokens in `a` that also appear in `b`. */
export function captureTokenOverlap(a: string, b: string): number {
  const sa = tokenSet(a)
  const sb = tokenSet(b)
  if (sa.size < 3 || sb.size < 3) return 0
  let hit = 0
  for (const t of sa) {
    if (sb.has(t)) hit++
  }
  return hit / sa.size
}

export function maxCaptureOverlap(
  text: string,
  captureTexts: string[]
): number {
  let max = 0
  for (const capture of captureTexts) {
    max = Math.max(max, captureTokenOverlap(text, capture))
  }
  return max
}

export type BackfillThreadRow = {
  id: string
  user_id: string
  title: string
  live_question: string | null
  working_question: string | null
  working_question_edited_at: string | null
}

export type BackfillThreadOutcome =
  | { status: 'skipped'; reason: string }
  | {
      status: 'update'
      working_question: string
      source_idea_id: string | null
      from: 'capture' | 'live_question'
      review_live_question?: string
    }

export async function planWorkingQuestionBackfill(args: {
  supabase: SupabaseClient
  thread: BackfillThreadRow
}): Promise<BackfillThreadOutcome> {
  const { supabase, thread } = args

  if (thread.working_question_edited_at) {
    return { status: 'skipped', reason: 'user_edited' }
  }
  if (thread.working_question?.trim()) {
    return { status: 'skipped', reason: 'already_set' }
  }

  const { data: members, error: memErr } = await supabase
    .from('thread_memberships')
    .select('idea_id, position')
    .eq('thread_id', thread.id)
    .order('position', { ascending: true })

  if (memErr) {
    return { status: 'skipped', reason: `memberships_error:${memErr.message}` }
  }
  if (!members?.length) {
    return { status: 'skipped', reason: 'no_captures' }
  }

  const ideaIds = members.map((m) => m.idea_id as string)
  const { data: ideas, error: ideaErr } = await supabase
    .from('ideas')
    .select('id, raw_content')
    .in('id', ideaIds)

  if (ideaErr) {
    return { status: 'skipped', reason: `ideas_error:${ideaErr.message}` }
  }

  const contentById = new Map(
    (ideas ?? []).map((row) => [
      row.id as string,
      ((row.raw_content as string) ?? '').replace(/\s+/g, ' ').trim(),
    ])
  )

  const ordered = members
    .map((m) => ({
      ideaId: m.idea_id as string,
      position: m.position as number,
      content: contentById.get(m.idea_id as string) ?? '',
    }))
    .filter((row) => row.content.length > 0)

  const captureTexts = ordered.map((row) => row.content)
  if (!captureTexts.length) {
    return { status: 'skipped', reason: 'empty_captures' }
  }

  const live = thread.live_question?.trim() ?? ''
  const liveLowOverlap =
    live.length > 0 && maxCaptureOverlap(live, captureTexts) < OVERLAP_REVIEW_THRESHOLD

  const picked = pickWorkingQuestionFromCaptures(ordered)
  if (picked) {
    return {
      status: 'update',
      working_question: picked.text,
      source_idea_id: picked.sourceIdeaId,
      from: 'capture',
      ...(liveLowOverlap ? { review_live_question: live } : {}),
    }
  }

  if (live) {
    if (liveLowOverlap) {
      return { status: 'skipped', reason: 'live_question_low_overlap' }
    }
    return {
      status: 'update',
      working_question: live.slice(0, 500),
      source_idea_id: null,
      from: 'live_question',
    }
  }

  return { status: 'skipped', reason: 'no_candidate' }
}

export type BackfillRunResult = {
  scanned: number
  updated: number
  skipped: number
  review: Array<{ threadId: string; title: string; live_question: string }>
  applied: Array<{ threadId: string; working_question: string }>
}

export async function runWorkingQuestionBackfill(args: {
  supabase: SupabaseClient
  userId?: string
  apply: boolean
}): Promise<BackfillRunResult> {
  let query = args.supabase
    .from('threads')
    .select(
      'id, user_id, title, live_question, working_question, working_question_edited_at'
    )
    .is('working_question', null)

  if (args.userId) {
    query = query.eq('user_id', args.userId)
  }

  const { data: threads, error } = await query
  if (error) throw new Error(error.message)

  const result: BackfillRunResult = {
    scanned: threads?.length ?? 0,
    updated: 0,
    skipped: 0,
    review: [],
    applied: [],
  }

  for (const row of threads ?? []) {
    const thread = row as BackfillThreadRow
    const plan = await planWorkingQuestionBackfill({
      supabase: args.supabase,
      thread,
    })

    if (plan.status === 'skipped') {
      result.skipped += 1
      if (plan.reason === 'live_question_low_overlap' && thread.live_question?.trim()) {
        result.review.push({
          threadId: thread.id,
          title: thread.title,
          live_question: thread.live_question.trim(),
        })
      }
      continue
    }

    if (plan.review_live_question) {
      result.review.push({
        threadId: thread.id,
        title: thread.title,
        live_question: plan.review_live_question,
      })
    }

    result.updated += 1
    if (!args.apply) continue

    const { error: updateErr } = await args.supabase
      .from('threads')
      .update({
        working_question: plan.working_question,
        working_question_source_idea_id: plan.source_idea_id,
      })
      .eq('id', thread.id)
      .eq('user_id', thread.user_id)

    if (updateErr) {
      throw new Error(`update ${thread.id}: ${updateErr.message}`)
    }

    result.applied.push({
      threadId: thread.id,
      working_question: plan.working_question,
    })
  }

  return result
}
