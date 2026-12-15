'use client'

import { useEffect, useMemo } from 'react'
import { usePathname } from 'next/navigation'
import { useShallow } from 'zustand/shallow'
import TopBar from '@/app/dashboard/_components/TopBar'
import { shouldShowSidebar } from '@/app/dashboard/_components/Sidebar'
import type { IdeaData } from '@/app/dashboard/_components/types'
import { useAppStore } from '@/lib/stores/app-store'
import { asProgressionMap } from '@/lib/data/progression-map'
import { useGraphTopBarStore } from '@/lib/stores/graph-topbar-store'
import { GraphTopBarEvidenceFilter, GraphTopBarInsightsButton, GraphTopBarSearch } from '@/components/GraphTopBarControls'
import ExplorerTopBarSearch from '@/components/ExplorerTopBarSearch'

type TopBarIdeaData = IdeaData & { signal_status?: string | null }

function ideasForTopBarSearch(
  activeIdeas: ReturnType<typeof useAppStore.getState>['activeIdeas'],
  latestProgressions: ReturnType<typeof useAppStore.getState>['latestProgressions']
): IdeaData[] {
  const progressionMap = asProgressionMap(latestProgressions)
  return activeIdeas.map(idea => ({
    id: idea.id,
    raw_content: idea.raw_content,
    status: idea.status ?? 'raw',
    developer_status: idea.developer_status ?? null,
    validator_status: idea.validator_status ?? null,
    advisor_status: idea.advisor_status ?? null,
    analyst_status: idea.analyst_status ?? null,
    executor_status: idea.executor_status ?? null,
    explainer_status: idea.explainer_status ?? null,
    signal_status: (idea as { signal_status?: string | null }).signal_status ?? null,
    latest_agent_type: progressionMap.get(idea.id)?.agent_type ?? null,
    latest_progression_output: progressionMap.get(idea.id)?.output ?? null,
    themes: idea.themes ?? [],
    created_at: idea.created_at,
    last_agent_run: idea.last_agent_run ?? null,
    contradiction_flag: idea.contradiction_flag ?? false,
    project_name: idea.project_name ?? null,
    is_parent: idea.is_parent ?? false,
    is_child: idea.is_child ?? false,
    parent_idea_id: idea.parent_idea_id ?? null,
    decomposition_order: idea.decomposition_order ?? null,
    connectionCount: 0,
    connections: [],
    developments: [],
    bridge_development: null,
    thread_id: null,
    thread: null,
  } satisfies TopBarIdeaData))
}

export default function PersistentTopBar() {
  const pathname = usePathname()
  const resetGraphTopBar = useGraphTopBarStore(s => s.reset)

  const { userEmail, activeIdeas, latestProgressions, unreadCount, feedbackActive } = useAppStore(
    useShallow(s => ({
      userEmail: s.userEmail,
      activeIdeas: s.activeIdeas,
      latestProgressions: s.latestProgressions,
      unreadCount: s.unreadCount ?? 0,
      feedbackActive: s.feedbackActive ?? true,
    }))
  )

  const isGraph = pathname === '/graph' || pathname.startsWith('/graph/')
  const isExplorer = pathname === '/exploration'
  const isSynthesis = pathname === '/synthesis' || pathname.startsWith('/synthesis/')
  const isDashboard = pathname === '/dashboard' || pathname.startsWith('/dashboard/')

  useEffect(() => {
    if (!isGraph) resetGraphTopBar()
  }, [isGraph, resetGraphTopBar])

  const ideas = useMemo(() => {
    if (!isDashboard) return []
    return ideasForTopBarSearch(activeIdeas, latestProgressions)
  }, [activeIdeas, latestProgressions, isDashboard])

  if (!shouldShowSidebar(pathname)) return null

  return (
    <TopBar
      userEmail={userEmail}
      ideas={ideas}
      unreadCount={unreadCount}
      feedbackActive={feedbackActive}
      searchOverride={
        isGraph ? (
          <GraphTopBarSearch />
        ) : isExplorer ? (
          <ExplorerTopBarSearch />
        ) : undefined
      }
      rightAction={
        isGraph ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <GraphTopBarEvidenceFilter />
            <GraphTopBarInsightsButton />
          </div>
        ) : undefined
      }
      fadeChrome={isExplorer}
      opaque={isSynthesis}
    />
  )
}
