import { createClient } from '@/lib/supabase/client'
import {
  evaluatePipelineUiOutcome,
  type PipelineUiOutcome,
} from '@/lib/dashboard/capture-pipeline-ui'
import { useAppStore } from '@/lib/stores/app-store'
import { normIdeaId } from '@/lib/dashboard/wire-edges'
import { qualifiesForDevelopedSection } from '@/lib/ideas/agent-output-status'

/** Covers slow agent LLM + race between progression INSERT and ideas UPDATE. */
const RETRY_DELAYS_MS = [0, 500, 1000, 2000, 4000, 8000, 12000]

export function storeHasDevelopedIdea(ideaId: string): boolean {
  const state = useAppStore.getState()
  const norm = normIdeaId(ideaId)
  const idea = state.activeIdeas.find((i) => normIdeaId(i.id) === norm)
  if (!idea) return false
  const ideaDevelopments = (state.developments ?? []).filter(
    (d) => normIdeaId(d.idea_id) === norm
  )
  return qualifiesForDevelopedSection({
    ...idea,
    developments: ideaDevelopments,
  })
}

async function dbShowsAgentOutput(ideaId: string): Promise<boolean> {
  const supabase = createClient()
  const outcome = await evaluatePipelineUiOutcome(supabase, ideaId)
  return outcome.kind === 'developed'
}

/**
 * After capture pipeline completes, full bootstrap can still race agent writes
 * or miss Realtime. Retry until the zustand store reflects agent output.
 */
export async function refreshUntilDeveloped(
  userId: string,
  ideaId: string
): Promise<boolean> {
  if (storeHasDevelopedIdea(ideaId)) return true

  const supabase = createClient()
  let lastOutcome: PipelineUiOutcome = { kind: 'running' }

  for (let i = 0; i < RETRY_DELAYS_MS.length; i++) {
    const delay = RETRY_DELAYS_MS[i]
    if (delay > 0) {
      await new Promise((r) => setTimeout(r, delay))
    }

    lastOutcome = await evaluatePipelineUiOutcome(supabase, ideaId)
    if (lastOutcome.kind === 'finished_without_development') {
      await useAppStore.getState().bootstrap(userId, { silent: true })
      return false
    }

    await useAppStore.getState().bootstrap(userId, { silent: true })
    if (storeHasDevelopedIdea(ideaId)) return true

    if (lastOutcome.kind === 'developed' && (await dbShowsAgentOutput(ideaId))) {
      await useAppStore.getState().bootstrap(userId, { silent: true })
      if (storeHasDevelopedIdea(ideaId)) return true
    }
  }

  if (await dbShowsAgentOutput(ideaId)) {
    await useAppStore.getState().bootstrap(userId, { silent: true })
    return storeHasDevelopedIdea(ideaId)
  }

  console.warn(
    '[refresh-until-developed] idea=%s not in store with agent output after retries (lastOutcome=%s)',
    ideaId,
    lastOutcome.kind
  )
  return false
}
