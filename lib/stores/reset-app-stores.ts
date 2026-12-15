import { useAppStore } from '@/lib/stores/app-store'

/** Clears all in-memory app data so the next user never sees a previous session's rows. */
export function resetAllAppStores() {
  useAppStore.getState().reset()
}
