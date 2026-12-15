'use client'

import dynamic from 'next/dynamic'
import { useMemo, useState } from 'react'
import { colors } from '@/lib/design-tokens'
import { useSearchParams } from 'next/navigation'
import { useShallow } from 'zustand/shallow'
import type { Development } from '@/app/dashboard/_components/types'
import { useGraphTopBarStore } from '@/lib/stores/graph-topbar-store'
import KnowledgeGraph from './KnowledgeGraph'
import type { EdgeProp, IdeaProp } from './graph-types'

const CognitiveGraph3D = dynamic(() => import('./CognitiveGraph3D'), { ssr: false })
const COGNITIVE_GRAPH_LOCAL_ONLY = process.env.NODE_ENV !== 'production'

type Props = {
  ideas: IdeaProp[]
  edges: EdgeProp[]
  developments: Development[]
}

export default function GraphSearchWrapper({ ideas, edges, developments }: Props) {
  const [mode, setMode] = useState<'map' | 'cognitive'>('map')
  const searchParams = useSearchParams()
  const contradictionParam = searchParams.get('filter') === 'contradictions'
  const highlightParam = searchParams.get('highlight')
  const highlightedIds = useMemo<Set<string> | undefined>(() => {
    if (!highlightParam) return undefined
    const ids = highlightParam.split(',').map(s => s.trim()).filter(Boolean)
    const result = ids.length > 0 ? new Set(ids) : undefined
    console.log('[graph-highlight] param:', highlightParam, 'parsed ids:', ids, 'set:', result)
    return result
  }, [highlightParam])

  const { searchValue, showInsights, setSearchValue, setShowInsights } = useGraphTopBarStore(
    useShallow(s => ({
      searchValue: s.searchValue,
      showInsights: s.showInsights,
      setSearchValue: s.setSearchValue,
      setShowInsights: s.setShowInsights,
    }))
  )
  const cognitiveActive = COGNITIVE_GRAPH_LOCAL_ONLY && mode === 'cognitive'

  return (
    <div style={{ width: '100%', minHeight: '100vh', background: colors.background }}>
      <div
        style={{
          position: 'fixed',
          left: cognitiveActive ? 0 : 220,
          top: cognitiveActive ? 0 : 57,
          right: 0,
          bottom: 0,
          background: colors.background,
          overflow: 'hidden',
          zIndex: cognitiveActive ? 999 : 1,
        }}
        data-walkthrough="graph-canvas"
      >
        {COGNITIVE_GRAPH_LOCAL_ONLY && (
          <div
            style={{
              position: 'absolute',
              top: 18,
              right: 20,
              zIndex: 35,
              display: 'flex',
              gap: 6,
              padding: 4,
              borderRadius: 8,
              background: 'rgba(13,13,26,0.72)',
              border: '1px solid rgba(139,92,246,0.16)',
              boxShadow: '0 10px 30px rgba(0,0,0,0.24)',
            }}
          >
            <button
              onClick={() => setMode('map')}
              style={viewSwitchButtonStyle(mode === 'map')}
            >
              2D map
            </button>
            <button
              onClick={() => setMode('cognitive')}
              style={viewSwitchButtonStyle(mode === 'cognitive')}
            >
              Cognitive graph
            </button>
          </div>
        )}

        {cognitiveActive ? (
          <CognitiveGraph3D ideas={ideas} edges={edges} />
        ) : (
          <KnowledgeGraph
            ideas={ideas}
            edges={edges}
            developments={developments}
            searchValue={searchValue}
            onSearchChange={setSearchValue}
            showInsights={showInsights}
            setShowInsights={value =>
              setShowInsights(typeof value === 'function' ? value(showInsights) : value)
            }
            autoContradiction={contradictionParam}
            highlightedIds={highlightedIds}
          />
        )}
      </div>
    </div>
  )
}

function viewSwitchButtonStyle(active: boolean): React.CSSProperties {
  return {
    border: 'none',
    borderRadius: 6,
    padding: '6px 10px',
    background: active ? 'rgba(139,92,246,0.22)' : 'transparent',
    color: active ? 'rgba(221,214,254,0.95)' : 'rgba(255,255,255,0.42)',
    fontFamily: 'Inter, sans-serif',
    fontSize: 11,
    cursor: 'pointer',
  }
}
