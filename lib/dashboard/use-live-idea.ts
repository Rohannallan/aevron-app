'use client'

import { useMemo } from 'react'
import type { IdeaData } from '@/app/dashboard/_components/types'
import { buildDashboardViewModel } from '@/lib/dashboard/build-dashboard-view-model'
import { asProgressionMap } from '@/lib/data/progression-map'
import { useAppStore } from '@/lib/stores/app-store'

function useDashboardViewModelFromStore() {
  const activeIdeas = useAppStore((s) => s.activeIdeas)
  const edgeNeighborIdeas = useAppStore((s) => s.edgeNeighborIdeas)
  const edges = useAppStore((s) => s.edges)
  const developments = useAppStore((s) => s.developments)
  const bridgeDevelopments = useAppStore((s) => s.bridgeDevelopments)
  const latestProgressions = useAppStore((s) => s.latestProgressions)
  const threadMemberships = useAppStore((s) => s.threadMemberships)
  const threads = useAppStore((s) => s.threads)

  return useMemo(
    () =>
      buildDashboardViewModel(
        activeIdeas,
        edges,
        developments,
        [],
        null,
        edgeNeighborIdeas,
        Date.now(),
        bridgeDevelopments ?? [],
        asProgressionMap(latestProgressions),
        threadMemberships ?? [],
        threads ?? []
      ),
    [
      activeIdeas,
      edgeNeighborIdeas,
      edges,
      developments,
      bridgeDevelopments,
      latestProgressions,
      threadMemberships,
      threads,
    ]
  )
}

/** Resolve the freshest IdeaData for an open panel from the Zustand store. */
export function useLiveIdea(idea: IdeaData | null): IdeaData | null {
  const view = useDashboardViewModelFromStore()

  return useMemo(() => {
    if (!idea?.id) return idea

    return (
      view.developedIdeas.find((i) => i.id === idea.id) ??
      view.allIdeas.find((i) => i.id === idea.id) ??
      idea
    )
  }, [idea, view])
}

/** IdeaData keyed by id — same objects IdeaCard / IdeaPanel use on the dashboard. */
export function useIdeaLookup(): Map<string, IdeaData> {
  const view = useDashboardViewModelFromStore()

  return useMemo(() => {
    const map = new Map<string, IdeaData>()
    for (const idea of view.allIdeas) map.set(idea.id, idea)
    for (const idea of view.developedIdeas) map.set(idea.id, idea)
    return map
  }, [view])
}
