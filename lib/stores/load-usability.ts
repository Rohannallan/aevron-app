import type { PageLoadState } from '@/lib/stores/page-store-types'

type UsabilitySlice = {
  userId: string | null
  loadState: PageLoadState
  activeIdeas: { id: string }[]
  edges: unknown[]
}

/**
 * Whether the client may render dashboard/graph content for this user.
 * Prefer showing hydrated ideas over an infinite skeleton — even if a
 * background edge retry briefly flips loadState away from `ready`.
 */
export function isStoreUsableForUser(state: UsabilitySlice, userId: string): boolean {
  if (state.userId !== userId) return false
  if (state.loadState === 'ready') return true
  if ((state.activeIdeas?.length ?? 0) > 0) return true
  return false
}
