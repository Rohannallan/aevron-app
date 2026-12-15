'use client'

import { useEffect, useRef, useState } from 'react'
import { colors } from '@/lib/design-tokens'
import {
  isFamilyRelationship,
  type ConnectionDismissReason,
} from '@/lib/connections/agency'
import { useAppStore } from '@/lib/stores/app-store'
import { emitConnectionTrustNote } from '@/lib/connections/trust-note'

type Feedback = 'helpful' | 'not_helpful'

type Props = {
  edgeId: string
  feedback: Feedback | null
  relationshipType?: string | null
  userPinned?: boolean
  excludeFromAgents?: boolean
  /** Called after dismiss is committed to the store (after undo window or immediately if no undo). */
  onDismissed?: (edgeId: string) => void
  onRestored?: (edgeId: string) => void
}

const IDLE_FILL = 'rgba(232, 232, 242, 0.2)'
const UNDO_MS = 8000

const REASON_CHIPS: { id: ConnectionDismissReason; label: string }[] = [
  { id: 'wrong_pair', label: 'Wrong pair' },
  { id: 'weak_insight', label: 'Weak insight' },
  { id: 'not_useful_now', label: 'Not now' },
]

function ThumbUpIcon({ fill }: { fill: string }) {
  return (
    <svg width={14} height={14} viewBox="0 0 24 24" fill={fill} aria-hidden>
      <path d="M1 21h4V9H1v12zM23 10c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z" />
    </svg>
  )
}

function ThumbDownIcon({ fill }: { fill: string }) {
  return (
    <svg width={14} height={14} viewBox="0 0 24 24" fill={fill} aria-hidden>
      <path d="M15 3H6c-.83 0-1.54.5-1.84 1.22l-3.02 7.05c-.09.23-.14.47-.14.73v2c0 1.1.9 2 2 2h6.31l-.95 4.57-.03.32c0 .41.17.79.44 1.06L9.83 23 16.41 16.41c.37-.37.59-.87.59-1.41V5c0-1.1-.9-2-2-2zm4 0v12h4V3h-4z" />
    </svg>
  )
}

function PinIcon({ fill }: { fill: string }) {
  return (
    <svg width={13} height={13} viewBox="0 0 24 24" fill={fill} aria-hidden>
      <path d="M16 12V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z" />
    </svg>
  )
}

function ExcludeIcon({ fill }: { fill: string }) {
  return (
    <svg width={13} height={13} viewBox="0 0 24 24" fill={fill} aria-hidden>
      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.42 0-8-3.58-8-8 0-1.85.63-3.55 1.69-4.9L16.9 18.31C15.55 19.37 13.85 20 12 20zm6.31-3.1L7.1 5.69C8.45 4.63 10.15 4 12 4c4.42 0 8 3.58 8 8 0 1.85-.63 3.55-1.69 4.9z" />
    </svg>
  )
}

function thumbUpFill(
  hovered: 'up' | 'down' | 'pin' | 'exclude' | null,
  feedback: Feedback | null,
  pendingDismiss: boolean
): string {
  if (pendingDismiss || feedback === 'not_helpful') return 'transparent'
  if (feedback === 'helpful') return `rgba(${colors.accentRgb}, 1)`
  if (hovered === 'up') return `rgba(${colors.accentRgb}, 0.7)`
  return IDLE_FILL
}

function thumbDownFill(
  hovered: 'up' | 'down' | 'pin' | 'exclude' | null,
  feedback: Feedback | null,
  pendingDismiss: boolean
): string {
  if (pendingDismiss || feedback === 'not_helpful') return colors.danger
  if (feedback === 'helpful') return 'transparent'
  if (hovered === 'down') return 'rgba(239, 68, 68, 0.7)'
  return IDLE_FILL
}

/**
 * Connection ownability controls (Phase A–D).
 * Helpful / dismiss (+ reason chips) / pin / exclude-from-agents.
 */
export default function ConnectionInsightFeedback({
  edgeId,
  feedback: initialFeedback,
  relationshipType,
  userPinned: initialPinned = false,
  excludeFromAgents: initialExcluded = false,
  onDismissed,
  onRestored,
}: Props) {
  const dismissEdge = useAppStore((s) => s.dismissEdge)
  const setEdgeFeedback = useAppStore((s) => s.setEdgeFeedback)
  const setEdgePinned = useAppStore((s) => s.setEdgePinned)
  const setEdgeExcludedFromAgents = useAppStore((s) => s.setEdgeExcludedFromAgents)

  const [feedback, setFeedback] = useState<Feedback | null>(initialFeedback)
  const [pinned, setPinned] = useState(Boolean(initialPinned))
  const [excluded, setExcluded] = useState(Boolean(initialExcluded))
  const [hovered, setHovered] = useState<'up' | 'down' | 'pin' | 'exclude' | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [pendingDismiss, setPendingDismiss] = useState(false)
  const [pickedReason, setPickedReason] = useState<ConnectionDismissReason | null>(null)
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingDismissRef = useRef(false)
  pendingDismissRef.current = pendingDismiss

  const isFamily = isFamilyRelationship(relationshipType)

  useEffect(() => {
    setFeedback(initialFeedback)
    setPinned(Boolean(initialPinned))
    setExcluded(Boolean(initialExcluded))
    setPendingDismiss(false)
    setPickedReason(null)
  }, [initialFeedback, initialPinned, initialExcluded, edgeId])

  useEffect(() => {
    return () => {
      if (undoTimer.current) clearTimeout(undoTimer.current)
      if (pendingDismissRef.current) {
        dismissEdge(edgeId)
      }
    }
  }, [edgeId, dismissEdge])

  const clearUndoTimer = () => {
    if (undoTimer.current) {
      clearTimeout(undoTimer.current)
      undoTimer.current = null
    }
  }

  const commitDismissToStore = () => {
    dismissEdge(edgeId)
    onDismissed?.(edgeId)
    setPendingDismiss(false)
    pendingDismissRef.current = false
  }

  const togglePin = async () => {
    if (submitting || isFamily || pendingDismiss) return
    const next = !pinned
    setSubmitting(true)
    try {
      const res = await fetch('/api/connections/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ edge_id: edgeId, pinned: next }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => null)
        throw new Error(body?.error ?? 'pin failed')
      }
      setPinned(next)
      setEdgePinned(edgeId, next)
      emitConnectionTrustNote(next ? 'pin' : 'unpin')
    } catch (e) {
      console.error('[ConnectionInsightFeedback] pin:', e)
    } finally {
      setSubmitting(false)
    }
  }

  const toggleExclude = async () => {
    if (submitting || isFamily || pendingDismiss) return
    const next = !excluded
    setSubmitting(true)
    try {
      const res = await fetch('/api/connections/exclude', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ edge_id: edgeId, excluded: next }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => null)
        throw new Error(body?.error ?? 'exclude failed')
      }
      setExcluded(next)
      setEdgeExcludedFromAgents(edgeId, next)
      emitConnectionTrustNote(next ? 'exclude' : 'include')
    } catch (e) {
      console.error('[ConnectionInsightFeedback] exclude:', e)
    } finally {
      setSubmitting(false)
    }
  }

  const submit = async (
    action: 'helpful' | 'dismiss' | 'restore',
    reason?: ConnectionDismissReason | null
  ) => {
    if (submitting) return
    if (action === 'dismiss' && isFamily) return

    setSubmitting(true)
    try {
      const res = await fetch('/api/connections/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          edge_id: edgeId,
          action,
          ...(action === 'dismiss' && reason ? { reason } : {}),
        }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => null)
        throw new Error(body?.error ?? 'feedback failed')
      }

      if (action === 'helpful') {
        setFeedback('helpful')
        setEdgeFeedback(edgeId, 'helpful')
        setPendingDismiss(false)
        pendingDismissRef.current = false
        clearUndoTimer()
        emitConnectionTrustNote('helpful')
      } else if (action === 'dismiss') {
        setFeedback('not_helpful')
        setPendingDismiss(true)
        pendingDismissRef.current = true
        if (reason) setPickedReason(reason)
        clearUndoTimer()
        undoTimer.current = setTimeout(() => {
          commitDismissToStore()
        }, UNDO_MS)
        if (!reason) emitConnectionTrustNote('dismiss')
      } else {
        setFeedback(null)
        setEdgeFeedback(edgeId, null)
        setPendingDismiss(false)
        pendingDismissRef.current = false
        setPickedReason(null)
        clearUndoTimer()
        onRestored?.(edgeId)
      }
      setHovered(null)
    } catch (e) {
      console.error('[ConnectionInsightFeedback]', e)
    } finally {
      setSubmitting(false)
    }
  }

  const btnStyle = {
    display: 'inline-flex' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    padding: 2,
    marginLeft: 4,
    border: 'none',
    background: 'none',
    cursor: submitting ? ('default' as const) : ('pointer' as const),
    verticalAlign: 'middle' as const,
  }

  if (pendingDismiss) {
    return (
      <span
        style={{
          display: 'inline-flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          gap: 6,
          marginLeft: 8,
          verticalAlign: 'middle',
          fontFamily: 'Inter, sans-serif',
          fontSize: 11,
          color: 'rgba(232,232,242,0.65)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          Dismissed
          <button
            type="button"
            style={{
              ...btnStyle,
              marginLeft: 0,
              color: `rgba(${colors.accentRgb}, 0.95)`,
              fontSize: 11,
              textDecoration: 'underline',
              cursor: submitting ? 'default' : 'pointer',
            }}
            disabled={submitting}
            aria-label="Undo dismiss"
            onClick={(e) => {
              e.stopPropagation()
              void submit('restore')
            }}
          >
            Undo
          </button>
        </span>
        <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 4 }}>
          {REASON_CHIPS.map((chip) => {
            const active = pickedReason === chip.id
            return (
              <button
                key={chip.id}
                type="button"
                disabled={submitting || active}
                onClick={(e) => {
                  e.stopPropagation()
                  void submit('dismiss', chip.id)
                }}
                style={{
                  border: active
                    ? `1px solid rgba(${colors.accentRgb}, 0.55)`
                    : '1px solid rgba(255,255,255,0.12)',
                  borderRadius: 999,
                  background: active
                    ? `rgba(${colors.accentRgb}, 0.16)`
                    : 'rgba(255,255,255,0.04)',
                  color: active
                    ? 'rgba(232,232,242,0.95)'
                    : 'rgba(232,232,242,0.55)',
                  fontSize: 10,
                  padding: '3px 8px',
                  cursor: submitting || active ? 'default' : 'pointer',
                  fontFamily: 'Inter, sans-serif',
                }}
              >
                {chip.label}
              </button>
            )
          })}
        </span>
      </span>
    )
  }

  if (isFamily) {
    return null
  }

  const pinFill = pinned
    ? `rgba(${colors.accentRgb}, 1)`
    : hovered === 'pin'
      ? `rgba(${colors.accentRgb}, 0.7)`
      : IDLE_FILL

  const excludeFill = excluded
    ? 'rgba(251, 191, 36, 0.95)'
    : hovered === 'exclude'
      ? 'rgba(251, 191, 36, 0.7)'
      : IDLE_FILL

  return (
    <span
      style={{ display: 'inline-flex', alignItems: 'center', marginLeft: 8, verticalAlign: 'middle' }}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        style={btnStyle}
        disabled={submitting}
        aria-label={pinned ? 'Unpin connection' : 'Pin connection'}
        title={pinned ? 'Unpin' : 'Pin — keep this connection'}
        onMouseEnter={() => setHovered('pin')}
        onMouseLeave={() => setHovered(null)}
        onClick={() => void togglePin()}
      >
        <PinIcon fill={pinFill} />
      </button>
      <button
        type="button"
        style={btnStyle}
        disabled={submitting}
        aria-label={
          excluded ? 'Include in agent context' : 'Exclude from agents'
        }
        title={
          excluded
            ? 'Excluded from agents — click to include'
            : 'Exclude from agents — keep on graph, hide from developments'
        }
        onMouseEnter={() => setHovered('exclude')}
        onMouseLeave={() => setHovered(null)}
        onClick={() => void toggleExclude()}
      >
        <ExcludeIcon fill={excludeFill} />
      </button>
      {feedback !== 'helpful' && (
        <button
          type="button"
          style={btnStyle}
          disabled={submitting}
          aria-label="Helpful connection"
          title="Helpful"
          onMouseEnter={() => setHovered('up')}
          onMouseLeave={() => setHovered(null)}
          onClick={() => void submit('helpful')}
        >
          <ThumbUpIcon fill={thumbUpFill(hovered, feedback, pendingDismiss)} />
        </button>
      )}
      {feedback === 'helpful' && (
        <span style={{ marginLeft: 4, display: 'inline-flex' }}>
          <ThumbUpIcon fill={`rgba(${colors.accentRgb}, 1)`} />
        </span>
      )}
      <button
        type="button"
        style={btnStyle}
        disabled={submitting}
        aria-label="Dismiss connection"
        title="Dismiss — remove from your graph"
        onMouseEnter={() => setHovered('down')}
        onMouseLeave={() => setHovered(null)}
        onClick={() => void submit('dismiss')}
      >
        <ThumbDownIcon fill={thumbDownFill(hovered, feedback, pendingDismiss)} />
      </button>
    </span>
  )
}
