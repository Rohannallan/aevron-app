'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import KnowledgeGraph, {
  type KnowledgeGraphActions,
  type KnowledgeGraphSelectionDetail,
} from '@/app/(main)/graph/_components/KnowledgeGraph'
import OnboardingWordmark from '@/app/components/onboarding/OnboardingWordmark'
import { FONT } from '@/components/home/constants'
import {
  getDemoDevelopments,
  getDemoEdges,
  getDemoFocusNodeId,
  getDemoIdeas,
  getDemoStats,
} from '@/lib/demo/graph-data'
import { accentAlpha, colors } from '@/lib/design-tokens'
import { connectionCaption, claimInsightForAgents } from '@/lib/claims'

interface DemoGraphProps {
  onStart: () => void
}

function StatLine({ children }: { children: React.ReactNode }) {
  return (
    <p
      style={{
        margin: 0,
        fontFamily: FONT.mono,
        fontSize: 11,
        letterSpacing: '0.06em',
        color: 'rgba(255,255,255,0.22)',
        lineHeight: 1.9,
      }}
    >
      {children}
    </p>
  )
}

export default function DemoGraph({ onStart }: DemoGraphProps) {
  const [searchValue, setSearchValue] = useState('')
  const [showInsights, setShowInsights] = useState(false)
  const [selection, setSelection] = useState<KnowledgeGraphSelectionDetail | null>(null)
  const [exploreHovered, setExploreHovered] = useState(false)
  const [convertHovered, setConvertHovered] = useState(false)

  const graphActionsRef = useRef<KnowledgeGraphActions | null>(null)
  const focusNodeId = useMemo(() => getDemoFocusNodeId(), [])
  const stats = useMemo(() => getDemoStats(), [])

  const ideas = useMemo(() => getDemoIdeas(), [])
  const edges = useMemo(() => getDemoEdges(), [])
  const developments = useMemo(() => getDemoDevelopments(), [])

  const handleGraphReady = useCallback((actions: KnowledgeGraphActions) => {
    graphActionsRef.current = actions
  }, [])

  const handleSelectionDetail = useCallback((detail: KnowledgeGraphSelectionDetail | null) => {
    setSelection(detail)
  }, [])

  function handleExplore() {
    graphActionsRef.current?.focusNodeById(focusNodeId)
  }

  function handleClearSelection() {
    graphActionsRef.current?.clearSelection()
  }

  const insightText = selection ? claimInsightForAgents({
    relationship_type: selection.relationshipType,
    insight: selection.insight,
    contradiction: selection.hasContradiction,
  }) : null
  const selectionHeading = !selection
    ? 'In this map'
    : selection.hasContradiction
      ? 'Contradiction'
      : insightText
        ? connectionCaption({
            relationship_type: selection.relationshipType,
            insight: selection.insight,
            contradiction: selection.hasContradiction,
          })
        : 'In this map'
  const selectionBody = insightText ?? (selection?.label ? selection.label.slice(0, 220) : null)

  return (
    <div
      className="demo-graph-page"
      style={{
        position: 'fixed',
        inset: 0,
        display: 'flex',
        flexDirection: 'row',
        background: colors.background,
        overflow: 'hidden',
      }}
    >
      {/* Left — single documentary block (static, human) */}
      <aside
        className="demo-graph-panel"
        style={{
          position: 'relative',
          zIndex: 2,
          flexShrink: 0,
          width: 'clamp(300px, 38vw, 460px)',
          height: '100vh',
          display: 'flex',
          flexDirection: 'column',
          padding: 'clamp(24px, 3.5vh, 40px) clamp(28px, 4vw, 52px)',
          boxSizing: 'border-box',
          background: colors.background,
          overflow: 'hidden',
        }}
      >
        <div style={{ flexShrink: 0, marginBottom: 24 }}>
          <OnboardingWordmark idPrefix="demo" />
        </div>

        {/* Scrollable narrative — grows without pushing CTA off screen */}
        <div
          className="demo-graph-panel__scroll"
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            maxWidth: 360,
            paddingRight: 4,
          }}
        >
          <p
            style={{
              margin: '0 0 20px',
              fontFamily: FONT.mono,
              fontSize: 11,
              fontWeight: 500,
              letterSpacing: '0.2em',
              textTransform: 'uppercase',
              color: colors.accentLight,
            }}
          >
            A corpus map
          </p>

          <h1
            style={{
              margin: 0,
              fontFamily: FONT.inter,
              fontWeight: 300,
              fontSize: 'clamp(30px, 3.8vw, 48px)',
              lineHeight: 1.05,
              letterSpacing: '-0.035em',
              color: colors.hero,
            }}
          >
            How a body
            <br />
            of captures
            <br />
            sits together.
          </h1>

          <p
            style={{
              margin: '20px 0 0',
              fontFamily: FONT.inter,
              fontSize: 15,
              lineHeight: 1.65,
              color: colors.foregroundMuted,
            }}
          >
            Layout of a corpus. The new thought is told in prose, not here.
          </p>

          {selection ? (
            <div
              style={{
                marginTop: 20,
                paddingTop: 18,
                borderTop: `1px solid ${accentAlpha(0.12)}`,
              }}
            >
              <p
                style={{
                  margin: '0 0 8px',
                  fontFamily: FONT.mono,
                  fontSize: 10,
                  letterSpacing: '0.16em',
                  textTransform: 'uppercase',
                  color: colors.accentLight,
                }}
              >
                {selectionHeading}
              </p>
              <p
                className="demo-graph-insight"
                style={{
                  margin: 0,
                  fontFamily: FONT.serif,
                  fontSize: 16,
                  lineHeight: 1.5,
                  fontStyle: 'italic',
                  color: colors.foreground,
                }}
              >
                {selectionBody}
              </p>
              {selection.hasContradiction ? (
                <p
                  style={{
                    margin: '8px 0 0',
                    fontFamily: FONT.mono,
                    fontSize: 10,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    color: colors.danger,
                  }}
                >
                  Contradiction surfaced
                </p>
              ) : null}
              <button
                type="button"
                onClick={handleClearSelection}
                style={{
                  marginTop: 12,
                  padding: 0,
                  border: 'none',
                  background: 'none',
                  cursor: 'pointer',
                  fontFamily: FONT.mono,
                  fontSize: 10,
                  letterSpacing: '0.1em',
                  textTransform: 'uppercase',
                  color: 'rgba(255,255,255,0.28)',
                }}
              >
                ← Keep exploring
              </button>
            </div>
          ) : (
            <div style={{ marginTop: 24 }}>
              <button
                type="button"
                onClick={handleExplore}
                onMouseEnter={() => setExploreHovered(true)}
                onMouseLeave={() => setExploreHovered(false)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: 0,
                  border: 'none',
                  background: 'none',
                  cursor: 'pointer',
                  fontFamily: FONT.inter,
                  fontSize: 15,
                  fontWeight: 500,
                  letterSpacing: '-0.01em',
                  color: exploreHovered ? colors.accentLight : colors.foreground,
                  transition: 'color 160ms ease, transform 160ms ease',
                  transform: exploreHovered ? 'translateX(3px)' : 'translateX(0)',
                }}
              >
                Look around the map
                <span aria-hidden style={{ color: colors.accentLight }}>
                  →
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Pinned footer — stats + convert always visible */}
        <div
          style={{
            flexShrink: 0,
            maxWidth: 360,
            paddingTop: 20,
            background: `linear-gradient(180deg, transparent 0%, ${colors.background} 28%)`,
          }}
        >
          <StatLine>{stats.thoughtCount} thoughts in this corpus</StatLine>
          <StatLine>{stats.connectionCount} relationships on the map</StatLine>
          <StatLine>{stats.contradictionCount} contradictions marked</StatLine>

          <div style={{ marginTop: 20, minHeight: 44 }}>
            <button
              type="button"
              onClick={onStart}
              onMouseEnter={() => setConvertHovered(true)}
              onMouseLeave={() => setConvertHovered(false)}
              style={{
                fontFamily: FONT.inter,
                fontSize: 14,
                fontWeight: 600,
                letterSpacing: '-0.01em',
                padding: '12px 22px',
                borderRadius: 10,
                border: 'none',
                cursor: 'pointer',
                color: '#0a0818',
                background: convertHovered
                  ? 'linear-gradient(180deg, #ede9fe, #a78bfa)'
                  : `linear-gradient(180deg, ${colors.accentLight}, ${colors.accent})`,
                boxShadow: convertHovered
                  ? `0 10px 28px ${accentAlpha(0.4)}`
                  : `0 6px 20px ${accentAlpha(0.28)}`,
              }}
            >
              Start building yours →
            </button>
          </div>
        </div>
      </aside>

      {/* Right — living graph, cropped and bleeding */}
      <div
        className="demo-graph-canvas"
        style={{
          position: 'relative',
          flex: 1,
          minWidth: 0,
          overflow: 'hidden',
        }}
      >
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
            edges={edges}
            developments={developments}
            searchValue={searchValue}
            onSearchChange={setSearchValue}
            showInsights={showInsights}
            setShowInsights={setShowInsights}
            embedMode
            onReady={handleGraphReady}
            onSelectionDetail={handleSelectionDetail}
          />
        </div>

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
            background: `linear-gradient(90deg, ${colors.background} 0%, transparent 100%)`,
          }}
        />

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
            background: `linear-gradient(0deg, ${colors.background} 0%, transparent 100%)`,
          }}
        />
      </div>

      <style>{`
        .demo-graph-insight {
          display: -webkit-box;
          -webkit-line-clamp: 5;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }
        .demo-graph-panel__scroll {
          scrollbar-width: thin;
          scrollbar-color: rgba(139, 92, 246, 0.25) transparent;
        }
        @media (max-width: 860px) {
          .demo-graph-page {
            flex-direction: column !important;
          }
          .demo-graph-panel {
            width: 100% !important;
            flex-shrink: 0 !important;
          }
          .demo-graph-canvas {
            flex: 1 !important;
            min-height: 52vh !important;
          }
        }
      `}</style>
    </div>
  )
}
