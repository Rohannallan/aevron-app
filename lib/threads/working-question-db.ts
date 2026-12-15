import type { SupabaseClient } from '@supabase/supabase-js'
import {
  normalizeWorkingQuestionInput,
  pickWorkingQuestionFromCaptures,
} from '@/lib/threads/working-question'

export type EnsureWorkingQuestionResult = {
  updated: boolean
  working_question: string | null
  source_idea_id: string | null
}

/**
 * Set working_question from captures when unset and never user-edited.
 * Idempotent — safe on every confirm.
 */
export async function ensureWorkingQuestion(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  triggerIdeaId?: string | null
}): Promise<EnsureWorkingQuestionResult> {
  const { supabase, userId, threadId, triggerIdeaId } = args

  const { data: thread, error: threadErr } = await supabase
    .from('threads')
    .select('working_question, working_question_edited_at')
    .eq('id', threadId)
    .eq('user_id', userId)
    .maybeSingle()

  if (threadErr || !thread) {
    if (threadErr) console.error('[threads/working-question] load:', threadErr.message)
    return { updated: false, working_question: null, source_idea_id: null }
  }

  if (thread.working_question_edited_at) {
    return {
      updated: false,
      working_question: (thread.working_question as string | null) ?? null,
      source_idea_id: null,
    }
  }

  if ((thread.working_question as string | null)?.trim()) {
    return {
      updated: false,
      working_question: thread.working_question as string,
      source_idea_id: null,
    }
  }

  const { data: members, error: memErr } = await supabase
    .from('thread_memberships')
    .select('idea_id, position')
    .eq('thread_id', threadId)
    .order('position', { ascending: true })

  if (memErr || !members?.length) {
    if (memErr) console.error('[threads/working-question] memberships:', memErr.message)
    return { updated: false, working_question: null, source_idea_id: null }
  }

  const ideaIds = members.map((m) => m.idea_id as string)
  const { data: ideas } = await supabase
    .from('ideas')
    .select('id, raw_content')
    .in('id', ideaIds)

  const contentById = new Map(
    (ideas ?? []).map((i) => [i.id as string, (i.raw_content as string) ?? ''])
  )

  const ordered = members.map((m) => ({
    ideaId: m.idea_id as string,
    position: m.position as number,
    content: contentById.get(m.idea_id as string) ?? '',
  }))

  // Prefer trigger capture when it is question-like
  let picked = pickWorkingQuestionFromCaptures(ordered)
  if (triggerIdeaId) {
    const trigger = ordered.find((r) => r.ideaId === triggerIdeaId)
    if (trigger?.content.trim()) {
      const triggerPick = pickWorkingQuestionFromCaptures([trigger])
      if (triggerPick) picked = triggerPick
    }
  }

  if (!picked) {
    return { updated: false, working_question: null, source_idea_id: null }
  }

  const { error: updateErr } = await supabase
    .from('threads')
    .update({
      working_question: picked.text,
      working_question_source_idea_id: picked.sourceIdeaId,
    })
    .eq('id', threadId)
    .eq('user_id', userId)

  if (updateErr) {
    console.error('[threads/working-question] update failed:', updateErr.message)
    return { updated: false, working_question: null, source_idea_id: null }
  }

  return {
    updated: true,
    working_question: picked.text,
    source_idea_id: picked.sourceIdeaId,
  }
}

export async function setWorkingQuestionUserEdit(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  text: string
}): Promise<{ ok: boolean; error?: string; working_question?: string }> {
  const normalized = normalizeWorkingQuestionInput(args.text)
  if (!normalized) {
    return { ok: false, error: 'Working question cannot be empty' }
  }

  const { error } = await args.supabase
    .from('threads')
    .update({
      working_question: normalized,
      working_question_edited_at: new Date().toISOString(),
    })
    .eq('id', args.threadId)
    .eq('user_id', args.userId)

  if (error) {
    return { ok: false, error: error.message }
  }
  return { ok: true, working_question: normalized }
}
