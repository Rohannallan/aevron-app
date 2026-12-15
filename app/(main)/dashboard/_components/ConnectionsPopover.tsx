'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { createPortal } from 'react-dom'
import ConnectionInsightFeedback from './ConnectionInsightFeedback'
import ConnectionInsightEditor from './ConnectionInsightEditor'
import ConnectionOriginBadge from './ConnectionOriginBadge'
import DismissedConnectionsList from './DismissedConnectionsList'
import FormConnectionDialog from './FormConnectionDialog'
import type { Connection } from './types'
import { variants } from '@/lib/animation-config'
import { colors, glass } from '@/lib/design-tokens'
import { sortConnectionsForDisplay } from '@/lib/connections/sort-connections-for-display'
import { connectionWhyForUi, claimInsightForAgents } from '@/lib/claims'

const POPOVER_MIN_WIDTH = 280
const POPOVER_MAX_WIDTH = 360
const VIEWPORT_GUTTER = 12

type Props = {
  isOpen: boolean
  ideaId: string
  anchorContent?: string | null
  connections: Connection[]
  anchorRef: RefObject<HTMLButtonElement | null>
  onClose: () => void
  onOpenPanel?: (ideaId: string) => void
}

type Coords = {
  left: number
  top: number
  transform: string
  width: number
}

function computeCoords(anchor: DOMRect): Coords {
  const width = Math.min(
    POPOVER_MAX_WIDTH,
    Math.max(POPOVER_MIN_WIDTH, anchor.width),
  )
  const left = Math.max(
    VIEWPORT_GUTTER,
    Math.min(anchor.left, window.innerWidth - width - VIEWPORT_GUTTER),
  )
  const spaceAbove = anchor.top
  const spaceBelow = window.innerHeight - anchor.bottom
  const preferAbove = spaceAbove >= spaceBelow || spaceAbove > 180

  if (preferAbove) {
    return {
      left,
      top: anchor.top,
      width,
      transform: 'translateY(calc(-100% - 8px))',
    }
  }
  return {
    left,
    top: anchor.bottom,
    width,
    transform: 'translateY(8px)',
  }
}

export default function ConnectionsPopover({ isOpen, ideaId, anchorContent, connections, anchorRef, onClose, onOpenPanel }: Props) {
  const popoverRef = useRef<HTMLDivElement>(null)
  const [coords, setCoords] = useState<Coords | null>(null)
  const [activeConnection, setActiveConnection] = useState<{
    ideaId: string
    edgeId: string
    content: string
    insight: string
    feedback: Connection['feedback']
    relationshipType: string | null
    userPinned: boolean
    excludeFromAgents: boolean
    origin: string | null
    anchorIsEdgeSource: boolean
  } | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [showDismissed, setShowDismissed] = useState(false)

  const sortedConnections = useMemo(
    () => sortConnectionsForDisplay(connections),
    [connections]
  )

  const updatePosition = () => {
    const el = anchorRef.current
    if (!el) return
    setCoords(computeCoords(el.getBoundingClientRect()))
  }

  useLayoutEffect(() => {
    updatePosition()
  }, [connections, anchorRef])

  useEffect(() => {
    if (!isOpen) return
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [anchorRef, isOpen])

  useEffect(() => {
    if (!isOpen) {
      setActiveConnection(null)
      setFormOpen(false)
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activeConnection) {
          setActiveConnection(null)
          return
        }
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, isOpen, activeConnection])

  useEffect(() => {
    if (!isOpen) return
    function onClickOutside(e: MouseEvent) {
      const target = e.target as Node
      if (
        popoverRef.current?.contains(target) ||
        anchorRef.current?.contains(target)
      ) {
        return
      }
      onClose()
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [onClose, anchorRef, isOpen])

  if (typeof document === 'undefined' || coords === null) return null

  const content = (
    <>
      <AnimatePresence>
        {isOpen && (
          <>
            {/* Backdrop — mobile bottom-sheet only (hidden on desktop via .mobile-only) */}
            <motion.div
              className="connections-sheet-overlay mobile-only"
              onClick={onClose}
              aria-hidden
              initial={variants.backdrop.initial}
              animate={variants.backdrop.animate}
              exit={variants.backdrop.exit}
              transition={variants.backdrop.transition}
              style={glass.overlay}
            />
          <div
            className="connections-sheet-positioner"
            style={{
              position: 'fixed',
              left: coords.left,
              top: coords.top,
              transform: coords.transform,
              width: coords.width,
              zIndex: 60,
            }}
          >
          <motion.div
            key="connections-popover"
            ref={popoverRef}
            className="conn-popover-scroll purple-scroll connections-sheet-card"
            role="dialog"
            aria-label="Connections"
            initial={variants.dropdown.initial}
            animate={variants.dropdown.animate}
            exit={variants.dropdown.exit}
            transition={variants.dropdown.transition}
            style={{
              maxHeight: 'min(55vh, 420px)',
              overflowY: 'auto',
              borderRadius: 10,
              padding: '12px 0',
              transformOrigin: 'top center',
              ...glass.elevated,
              border: `1px solid rgba(${colors.accentRgb}, 0.15)`,
              boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
            }}
            onMouseDown={(e) => e.stopPropagation()}
            onMouseEnter={() => { updatePosition() }}
          >
            <div className="connections-sheet-handle" aria-hidden />
            <div style={{ position: 'relative', minHeight: 140, overflow: 'hidden' }}>
              <div
                style={{
                  opacity: activeConnection ? 0 : 1,
                  transform: activeConnection ? 'translateX(-14px)' : 'translateX(0)',
                  transition: 'opacity 180ms ease, transform 180ms ease',
                  pointerEvents: activeConnection ? 'none' : 'auto',
                  willChange: 'opacity, transform',
                }}
              >
                <div style={{ padding: '0 16px 8px' }}>
                  <button
                    type="button"
                    onClick={() => setFormOpen(true)}
                    style={{
                      width: '100%',
                      border: `1px dashed rgba(${colors.accentRgb}, 0.35)`,
                      borderRadius: 8,
                      background: `rgba(${colors.accentRgb}, 0.06)`,
                      color: `rgba(${colors.accentRgb}, 0.95)`,
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 12,
                      padding: '8px 10px',
                      cursor: 'pointer',
                    }}
                  >
                    Link to another idea
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDismissed((v) => !v)}
                    style={{
                      width: '100%',
                      marginTop: 6,
                      border: 'none',
                      background: 'none',
                      color: showDismissed
                        ? 'rgba(232,232,242,0.75)'
                        : 'rgba(232,232,242,0.4)',
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 11,
                      padding: '4px 2px',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    {showDismissed ? 'Hide dismissed' : 'Show dismissed'}
                  </button>
                </div>
                {showDismissed ? (
                  <DismissedConnectionsList
                    ideaId={ideaId}
                    onRestored={() => {
                      /* store restore refreshes lists via store */
                    }}
                  />
                ) : sortedConnections.length === 0 ? (
                  <p
                    style={{
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 12,
                      color: '#475569',
                      textAlign: 'center',
                      padding: '8px 16px',
                      margin: 0,
                    }}
                  >
                    No links yet — add one yourself, or wait for Aevron to type a relation.
                  </p>
                ) : (
                  sortedConnections.map((conn, i) => (
                    <div key={conn.ideaId}>
                      {i > 0 && (
                        <div
                          style={{
                            height: 1,
                            background: 'rgba(255,255,255,0.04)',
                            margin: '0 16px',
                          }}
                        />
                      )}
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setActiveConnection({
                            ideaId: conn.ideaId,
                            edgeId: conn.edgeId,
                            content: conn.raw_content,
                            insight: conn.insight ?? '',
                            feedback: conn.feedback ?? null,
                            relationshipType: conn.relationship_type ?? null,
                            userPinned: Boolean(conn.user_pinned),
                            excludeFromAgents: Boolean(conn.exclude_from_agents),
                            origin: conn.origin ?? null,
                            anchorIsEdgeSource: conn.anchorIsEdgeSource ?? true,
                          })
                        }}
                        style={{
                          width: '100%',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 6,
                          padding: '8px 16px',
                          border: 'none',
                          background: 'transparent',
                          textAlign: 'left',
                          cursor: 'pointer',
                          outline: 'none',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <p
                            title={conn.title}
                            style={{
                              fontFamily: 'Inter, sans-serif',
                              fontSize: 12,
                              color: '#94a3b8',
                              flex: 1,
                              margin: 0,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {conn.title.length > 60 ? `${conn.title.slice(0, 60)}...` : conn.title}
                            <ConnectionOriginBadge
                              origin={conn.origin}
                              userPinned={conn.user_pinned}
                              relationshipType={conn.relationship_type}
                            />
                          </p>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 6,
                              flexShrink: 0,
                            }}
                          >
                            <div
                              style={{
                                width: 48,
                                height: 3,
                                background: 'rgba(255,255,255,0.06)',
                                borderRadius: 2,
                                overflow: 'hidden',
                              }}
                            >
                              <div
                                style={{
                                  width: `${Math.round(conn.strength_score * 100)}%`,
                                  height: '100%',
                                  background: '#8b5cf6',
                                  borderRadius: 2,
                                }}
                              />
                            </div>
                            <span
                              style={{
                                fontFamily: 'JetBrains Mono, monospace',
                                fontSize: 10,
                                color: '#475569',
                              }}
                            >
                              {conn.strength_score.toFixed(2)}
                            </span>
                          </div>
                        </div>
                        {(conn.relationship_why ||
                          claimInsightForAgents(conn) ||
                          conn.contradiction_reason ||
                          conn.strength_score > 0) && (
                          <p
                            style={{
                              fontFamily: 'Inter, sans-serif',
                              fontSize: 11,
                              color: '#475569',
                              lineHeight: 1.6,
                              margin: 0,
                              fontStyle:
                                claimInsightForAgents(conn) && !conn.relationship_why
                                  ? 'italic'
                                  : 'normal',
                              borderLeft: '2px solid rgba(139,92,246,0.2)',
                              paddingLeft: 8,
                            }}
                          >
                            {connectionWhyForUi(
                              {
                                relationship_type: conn.relationship_type,
                                insight: conn.insight,
                                contradiction: conn.contradiction,
                                contradiction_reason: conn.contradiction_reason,
                                relationship_why: conn.relationship_why,
                              },
                              anchorContent,
                              conn.raw_content,
                              conn.anchorIsEdgeSource ?? true
                            )}
                            <ConnectionInsightFeedback
                              edgeId={conn.edgeId}
                              feedback={conn.feedback ?? null}
                              relationshipType={conn.relationship_type ?? null}
                              userPinned={conn.user_pinned}
                              excludeFromAgents={conn.exclude_from_agents}
                              onDismissed={() => {
                                setActiveConnection((prev) =>
                                  prev?.edgeId === conn.edgeId ? null : prev
                                )
                              }}
                            />
                          </p>
                        )}
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  padding: '8px 16px',
                  opacity: activeConnection ? 1 : 0,
                  transform: activeConnection ? 'translateX(0)' : 'translateX(14px)',
                  transition: 'opacity 180ms ease, transform 180ms ease',
                  pointerEvents: activeConnection ? 'auto' : 'none',
                  background: glass.elevated.background,
                }}
              >
                {activeConnection && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <button
                      type="button"
                      onClick={() => setActiveConnection(null)}
                      style={{
                        border: 'none',
                        background: 'none',
                        padding: 0,
                        cursor: 'pointer',
                        textAlign: 'left',
                        fontFamily: 'Inter, sans-serif',
                        fontSize: 12,
                        color: 'rgba(232,232,242,0.7)',
                      }}
                    >
                      Back to connections
                    </button>

                    <p
                      style={{
                        margin: 0,
                        fontFamily: 'Inter, sans-serif',
                        fontSize: 13,
                        lineHeight: 1.6,
                        color: 'rgba(232,232,242,0.85)',
                        whiteSpace: 'pre-wrap',
                      }}
                    >
                      {activeConnection.content}
                    </p>

                    <div>
                      <p
                        style={{
                          margin: '0 0 6px 0',
                          fontFamily: 'Inter, sans-serif',
                          fontSize: 11,
                          letterSpacing: '0.06em',
                          textTransform: 'uppercase',
                          color: 'rgba(255,255,255,0.45)',
                        }}
                      >
                        Why connected
                      </p>
                      {(() => {
                        const conn = connections.find(
                          (c) => c.edgeId === activeConnection.edgeId
                        )
                        const edgeInput = {
                          relationship_type: activeConnection.relationshipType,
                          insight: activeConnection.insight,
                          contradiction: conn?.contradiction,
                          contradiction_reason: conn?.contradiction_reason,
                          relationship_why: conn?.relationship_why,
                        }
                        const whyLine = connectionWhyForUi(
                          edgeInput,
                          anchorContent,
                          activeConnection.content,
                          activeConnection.anchorIsEdgeSource
                        )
                        const insightClaim = claimInsightForAgents(edgeInput)

                        if (insightClaim && conn?.relationship_why) {
                          return (
                            <>
                              <p
                                style={{
                                  margin: '0 0 10px 0',
                                  fontFamily: 'Inter, sans-serif',
                                  fontSize: 12,
                                  lineHeight: 1.6,
                                  color: 'rgba(255,255,255,0.5)',
                                }}
                              >
                                {whyLine}
                              </p>
                              <ConnectionInsightEditor
                                edgeId={activeConnection.edgeId}
                                insight={insightClaim}
                                compact
                              />
                            </>
                          )
                        }

                        if (insightClaim) {
                          return (
                            <ConnectionInsightEditor
                              edgeId={activeConnection.edgeId}
                              insight={insightClaim}
                              compact
                            />
                          )
                        }

                        return (
                          <p
                            style={{
                              margin: 0,
                              fontFamily: 'Inter, sans-serif',
                              fontSize: 12,
                              lineHeight: 1.6,
                              color: 'rgba(255,255,255,0.5)',
                            }}
                          >
                            {whyLine}
                          </p>
                        )
                      })()}
                      <ConnectionInsightFeedback
                        edgeId={activeConnection.edgeId}
                        feedback={activeConnection.feedback}
                        relationshipType={activeConnection.relationshipType}
                        userPinned={activeConnection.userPinned}
                        excludeFromAgents={activeConnection.excludeFromAgents}
                        onDismissed={() => setActiveConnection(null)}
                      />
                    </div>

                    {connections.find(conn => conn.ideaId === activeConnection.ideaId)?.has_agent_output && (
                      <button
                        type="button"
                        onClick={() => onOpenPanel?.(activeConnection.ideaId)}
                        style={{
                          marginTop: 4,
                          border: 'none',
                          background: 'none',
                          padding: 0,
                          cursor: 'pointer',
                          textAlign: 'left',
                          fontFamily: 'Inter, sans-serif',
                          fontSize: 13,
                          color: '#8b5cf6',
                        }}
                      >
                        Read development
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </motion.div>
          </div>
          </>
        )}
      </AnimatePresence>
      {formOpen && (
        <FormConnectionDialog
          sourceIdeaId={ideaId}
          excludeIdeaIds={connections.map((c) => c.ideaId)}
          onClose={() => setFormOpen(false)}
        />
      )}
    </>
  )

  return createPortal(content, document.body)
}
