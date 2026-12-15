'use client'

import { useEffect } from 'react'
import { useShallow } from 'zustand/shallow'
import type { AppStoreSlice } from '@/lib/data/bootstrap-slices'
import { useAppStore } from '@/lib/stores/app-store'

/** Loads a route-specific store slice on demand; returns true when ready. */
export function useRouteSlice(slice: AppStoreSlice): boolean {
  const { sliceReady, loadState } = useAppStore(
    useShallow(s => ({
      sliceReady: s.sliceReady[slice],
      loadState: s.loadState,
    }))
  )

  useEffect(() => {
    if (loadState !== 'ready') return
    void useAppStore.getState().ensureSlice(slice)
  }, [slice, loadState])

  return sliceReady
}

export type { AppStoreSlice }
