import { createClient } from '@/lib/supabase/client'
import {
  evaluatePipelineUiOutcome,
  type PipelineUiOutcome,
} from '@/lib/dashboard/capture-pipeline-ui'
import { refreshUntilDeveloped } from '@/lib/dashboard/refresh-until-developed'
import { useAppStore } from '@/lib/stores/app-store'

export type SyncDevelopedResult =
  | 'developed'
  | 'finished_without_development'
  | 'pending'

/**
 * Sync one idea into the Zustand store after pipeline activity.
 * Retries until developed + latest development, or pipeline ends without development.
 */
export async function syncDevelopedIntoStore(
  userId: string,
  ideaId: string
): Promise<SyncDevelopedResult> {
  const supabase = createClient()
  const outcome = await evaluatePipelineUiOutcome(supabase, ideaId)

  if (outcome.kind === 'finished_without_development') {
    await useAppStore.getState().bootstrap(userId, { silent: true })
    return 'finished_without_development'
  }

  if (outcome.kind === 'developed') {
    const ok = await refreshUntilDeveloped(userId, ideaId)
    return ok ? 'developed' : 'pending'
  }

  const ok = await refreshUntilDeveloped(userId, ideaId)
  if (ok) return 'developed'

  const after = await evaluatePipelineUiOutcome(supabase, ideaId)
  if (after.kind === 'finished_without_development') {
    await useAppStore.getState().bootstrap(userId, { silent: true })
    return 'finished_without_development'
  }

  if (after.kind === 'developed') {
    const retry = await refreshUntilDeveloped(userId, ideaId)
    return retry ? 'developed' : 'pending'
  }

  return 'pending'
}

/** Debounced full-app bootstrap (edges, cron, non-specific realtime). */
export function scheduleAppBootstrap(userId: string, debounceMs = 600): void {
  scheduleAppBootstrapImpl(userId, debounceMs)
}

let bootstrapTimer: ReturnType<typeof setTimeout> | null = null
let bootstrapUserId: string | null = null

function scheduleAppBootstrapImpl(userId: string, debounceMs: number): void {
  bootstrapUserId = userId
  if (bootstrapTimer) clearTimeout(bootstrapTimer)
  bootstrapTimer = setTimeout(() => {
    bootstrapTimer = null
    const uid = bootstrapUserId
    if (!uid) return
    void useAppStore.getState().bootstrap(uid, { silent: true })
  }, debounceMs)
}

export function logPipelineSync(
  ideaId: string,
  outcome: PipelineUiOutcome,
  result: SyncDevelopedResult
): void {
  if (process.env.NODE_ENV === 'production') return
  console.log('[dashboard-sync] idea=%s outcome=%s result=%s', ideaId, outcome.kind, result)
}
