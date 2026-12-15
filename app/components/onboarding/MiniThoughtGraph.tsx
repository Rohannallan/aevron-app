'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import KnowledgeGraph, {
  type KnowledgeGraphActions,
} from '@/app/(main)/graph/_components/KnowledgeGraph'
import type { EdgeProp, IdeaProp } from '@/app/(main)/graph/_components/graph-types'

const ONBOARDING_BACKGROUND = '#080810'

export interface ThoughtNode {
  id: string
  content: string
}

export interface ThoughtEdge {
  source_id: string
  target_id: string
  insight: string
  contradiction: boolean
  strength_score?: number
}

export interface MiniThoughtGraphProps {
  nodes: ThoughtNode[]
  edges: ThoughtEdge[]
}

function toGraphProps(nodes: ThoughtNode[], edges: ThoughtEdge[]) {
  const connectionCounts = new Map<string, number>()
  for (const edge of edges) {
    connectionCounts.set(
      edge.source_id,
      (connectionCounts.get(edge.source_id) ?? 0) + 1
    )
    connectionCounts.set(
      edge.target_id,
      (connectionCounts.get(edge.target_id) ?? 0) + 1
    )
  }

  const now = new Date().toISOString()

  const ideas: IdeaProp[] = nodes.map(node => ({
    id: node.id,
    raw_content: node.content,
    status: 'connected',
    themes: ['Thinking'],
    contradiction_flag: edges.some(
      edge =>
        edge.contradiction &&
        (edge.source_id === node.id || edge.target_id === node.id)
    ),
    created_at: now,
    last_agent_run: now,
    user_id: 'onboarding',
    connection_count: connectionCounts.get(node.id) ?? 0,
    is_parent: false,
    is_child: false,
    parent_idea_id: null,
  }))

  const edgeProps: EdgeProp[] = edges.map((edge, index) => ({
    id: `mini-edge-${index}`,
    source_idea_id: edge.source_id,
    target_idea_id: edge.target_id,
    strength_score: edge.strength_score ?? 0.85,
    contradiction: edge.contradiction,
    insight: edge.insight.trim() ? edge.insight.trim() : null,
    insight_score: edge.insight.trim() ? 0.85 : null,
    feedback: null,
    relationship_type: 'connects',
  }))

  return { ideas, edgeProps }
}

export default function MiniThoughtGraph({
  nodes,
  edges,
}: MiniThoughtGraphProps) {
  const [searchValue, setSearchValue] = useState('')
  const [showInsights, setShowInsights] = useState(false)
  const graphActionsRef = useRef<KnowledgeGraphActions | null>(null)

  const { ideas, edgeProps } = useMemo(
    () => toGraphProps(nodes, edges),
    [nodes, edges]
  )

  useEffect(() => {
    const timer = window.setTimeout(() => {
      graphActionsRef.current?.resetView()
    }, 500)
    return () => window.clearTimeout(timer)
  }, [ideas, edgeProps])

  return (
    <div
      style={{
        position: 'absolute',
        top: '-4%',
        right: '-14%',
        bottom: '-10%',
        left: '-6%',
      }}
    >
      <KnowledgeGraph
        ideas={ideas}
        edges={edgeProps}
        developments={[]}
        searchValue={searchValue}
        onSearchChange={setSearchValue}
        showInsights={showInsights}
        setShowInsights={setShowInsights}
        embedMode
        canvasBackground="transparent"
        onReady={actions => {
          graphActionsRef.current = actions
        }}
      />
    </div>
  )
}

export function MiniThoughtGraphFade({
  side,
}: {
  side: 'left' | 'bottom'
}) {
  if (side === 'left') {
    return (
      <div
        aria-hidden
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          bottom: 0,
          width: 96,
          zIndex: 1,
          pointerEvents: 'none',
          background: `linear-gradient(90deg, ${ONBOARDING_BACKGROUND} 0%, transparent 100%)`,
        }}
      />
    )
  }

  return (
    <div
      aria-hidden
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        height: 80,
        zIndex: 1,
        pointerEvents: 'none',
        background: `linear-gradient(0deg, ${ONBOARDING_BACKGROUND} 0%, transparent 100%)`,
      }}
    />
  )
}
