'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import KnowledgeGraph, {
  type KnowledgeGraphActions,
} from '@/app/(main)/graph/_components/KnowledgeGraph'
import {
  getLatestOnboardingNodeId,
  getOnboardingGraphSnapshot,
} from '@/lib/onboarding/live-graph'
import { colors } from '@/lib/design-tokens'

type Props = {
  graphVersion: number
}

export default function OnboardingLiveGraph({ graphVersion }: Props) {
  const [searchValue, setSearchValue] = useState('')
  const [showInsights, setShowInsights] = useState(false)
  const graphActionsRef = useRef<KnowledgeGraphActions | null>(null)
  const lastFocusedIdRef = useRef<string | null>(null)

  const snapshot = useMemo(
    () => getOnboardingGraphSnapshot(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [graphVersion]
  )

  const highlightedIds = useMemo(() => {
    const latest = getLatestOnboardingNodeId()
    return latest ? new Set([latest]) : undefined
  }, [graphVersion])

  const handleReady = useCallback((actions: KnowledgeGraphActions) => {
    graphActionsRef.current = actions
  }, [])

  useEffect(() => {
    const latest = getLatestOnboardingNodeId()
    if (!latest || latest === lastFocusedIdRef.current) return
    if (!graphActionsRef.current) return
    lastFocusedIdRef.current = latest
    const timer = window.setTimeout(() => {
      graphActionsRef.current?.focusNodeById(latest)
    }, 400)
    return () => window.clearTimeout(timer)
  }, [graphVersion, snapshot.ideas.length])

  return (
    <div
      style={{
        position: 'absolute',
        top: '8%',
        right: '-8%',
        bottom: '-6%',
        left: '-4%',
      }}
    >
      {snapshot.ideas.length === 0 ? (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontFamily: 'Inter, sans-serif',
            fontSize: 13,
            color: 'rgba(255,255,255,0.18)',
            letterSpacing: '0.04em',
          }}
        >
          Your graph will grow here
        </div>
      ) : (
        <KnowledgeGraph
          ideas={snapshot.ideas}
          edges={snapshot.edges}
          developments={snapshot.developments}
          searchValue={searchValue}
          onSearchChange={setSearchValue}
          showInsights={showInsights}
          setShowInsights={setShowInsights}
          embedMode
          highlightedIds={highlightedIds}
          onReady={handleReady}
        />
      )}

      <div
        aria-hidden
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          bottom: 0,
          width: 72,
          pointerEvents: 'none',
          background: `linear-gradient(90deg, ${colors.background} 0%, transparent 100%)`,
        }}
      />
    </div>
  )
}
