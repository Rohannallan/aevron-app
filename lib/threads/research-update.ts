import type { SupabaseClient } from '@supabase/supabase-js'
import { persistCaptureRole } from '@/lib/threads/evidence-labels'
import {
  isThreadsResearchLlmEnabled,
  isThreadsResearchModelEnabled,
} from '@/lib/threads/research-flags'
import {
  scheduleThreadSynthesis,
  scheduleThreadSynthesisForIdea,
  type RunThreadSynthesisArgs,
} from '@/lib/threads/synthesis'
import { ensureWorkingQuestion } from '@/lib/threads/working-question-db'
import { runThreadEntailedC } from '@/lib/threads/entailed-c'
import { runThreadSubproblems } from '@/lib/threads/subproblems'

export type RunThreadResearchUpdateArgs = {
  supabase: SupabaseClient
  userId: string
  threadId: string
  triggerIdeaId?: string | null
  captureText?: string | null
}

/**
 * Post-confirm research update — heuristic paths only unless
 * THREADS_RESEARCH_LLM_ENABLED=1 (never set in tests).
 */
export async function runThreadResearchUpdate(
  args: RunThreadResearchUpdateArgs
): Promise<void> {
  if (!isThreadsResearchModelEnabled()) return

  try {
    await ensureWorkingQuestion({
      supabase: args.supabase,
      userId: args.userId,
      threadId: args.threadId,
      triggerIdeaId: args.triggerIdeaId,
    })

    if (args.triggerIdeaId && args.captureText?.trim()) {
      await persistCaptureRole({
        supabase: args.supabase,
        userId: args.userId,
        threadId: args.threadId,
        ideaId: args.triggerIdeaId,
        captureText: args.captureText,
      })
    } else if (args.triggerIdeaId) {
      const { data: idea } = await args.supabase
        .from('ideas')
        .select('raw_content')
        .eq('id', args.triggerIdeaId)
        .maybeSingle()
      const text = (idea?.raw_content as string | null) ?? ''
      if (text.trim()) {
        await persistCaptureRole({
          supabase: args.supabase,
          userId: args.userId,
          threadId: args.threadId,
          ideaId: args.triggerIdeaId,
          captureText: text,
        })
      }
    }

    if (isThreadsResearchLlmEnabled()) {
      // Optional Sonnet subproblem phrasing — not required for heuristic path.
      console.log('[thread-research] LLM subproblem phrasing not implemented yet')
    }

    await runThreadSubproblems({
      supabase: args.supabase,
      userId: args.userId,
      threadId: args.threadId,
      triggerIdeaId: args.triggerIdeaId,
      captureText: args.captureText ?? null,
    })

    await runThreadEntailedC({
      supabase: args.supabase,
      userId: args.userId,
      threadId: args.threadId,
      triggerIdeaId: args.triggerIdeaId,
    })
  } catch (err) {
    console.error('[thread-research] update failed:', err)
  }
}

/** Fire-and-forget post-confirm: research model OR legacy synthesis. */
export function scheduleThreadPostConfirm(
  args: RunThreadSynthesisArgs & { captureText?: string | null }
): void {
  if (isThreadsResearchModelEnabled()) {
    void runThreadResearchUpdate({
      supabase: args.supabase,
      userId: args.userId,
      threadId: args.threadId,
      triggerIdeaId: args.triggerIdeaId,
      captureText: args.captureText ?? null,
    }).catch((err) => {
      console.error('[thread-research] schedule error:', err)
    })
    return
  }
  scheduleThreadSynthesis(args)
}

export async function scheduleThreadPostConfirmForIdea(
  supabase: SupabaseClient,
  userId: string,
  ideaId: string
): Promise<void> {
  if (!isThreadsResearchModelEnabled()) {
    await scheduleThreadSynthesisForIdea(supabase, userId, ideaId)
    return
  }

  try {
    const { data } = await supabase
      .from('thread_memberships')
      .select('thread_id')
      .eq('idea_id', ideaId)
      .eq('user_id', userId)
      .maybeSingle()

    if (!data?.thread_id) return

    const { data: idea } = await supabase
      .from('ideas')
      .select('raw_content')
      .eq('id', ideaId)
      .maybeSingle()

    await runThreadResearchUpdate({
      supabase,
      userId,
      threadId: data.thread_id as string,
      triggerIdeaId: ideaId,
      captureText: (idea?.raw_content as string | null) ?? null,
    })
  } catch (err) {
    console.error('[thread-research] scheduleForIdea failed:', err)
  }
}
