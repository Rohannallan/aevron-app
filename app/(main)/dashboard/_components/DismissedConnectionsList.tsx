'use client'

import { useCallback, useEffect, useState } from 'react'
import { colors } from '@/lib/design-tokens'
import { useAppStore } from '@/lib/stores/app-store'
import type { DashboardEdgeRow } from '@/lib/data/bootstrap-dashboard-core'
import { emitConnectionTrustNote } from '@/lib/connections/trust-note'

type DismissedItem = {
  edge_id: string
  peer_idea_id: string
  peer_label: string
  insight: string | null
  strength_score: number | null
  dismiss_reason: string | null
  archived_at: string | null
  origin: string | null
}

type Props = {
  ideaId: string
  onRestored?: () => void
}

const REASON_LABEL: Record<string, string> = {
  wrong_pair: 'Wrong pair',
  weak_insight: 'Weak insight',
  not_useful_now: 'Not now',
}

/**
 * Light restore list for user-dismissed connections on this idea.
 */
export default function DismissedConnectionsList({ ideaId, onRestored }: Props) {
  const restoreEdge = useAppStore((s) => s.restoreEdge)
  const [items, setItems] = useState<DismissedItem[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(
        `/api/connections/dismissed?idea_id=${encodeURIComponent(ideaId)}`
      )
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? 'Failed to load')
      setItems((body?.items as DismissedItem[]) ?? [])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load')
      setItems([])
    } finally {
      setLoading(false)
    }
  }, [ideaId])

  useEffect(() => {
    void load()
  }, [load])

  const onRestore = async (item: DismissedItem) => {
    setBusyId(item.edge_id)
    try {
      const res = await fetch('/api/connections/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ edge_id: item.edge_id, action: 'restore' }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? 'Restore failed')

      const edge = body?.edge as {
        id: string
        source_idea_id: string
        target_idea_id: string
        strength_score: number | null
        contradiction: boolean | null
        insight: string | null
        insight_score: number | null
        feedback: 'helpful' | 'not_helpful' | null
        relationship_type: string | null
        origin?: string | null
        user_pinned?: boolean | null
      }

      const row: DashboardEdgeRow = {
        id: edge.id,
        source_idea_id: edge.source_idea_id,
        target_idea_id: edge.target_idea_id,
        strength_score: edge.strength_score,
        contradiction: edge.contradiction,
        insight: edge.insight,
        insight_score: edge.insight_score,
        feedback: edge.feedback,
        relationship_type: edge.relationship_type,
        archived_at: null,
        user_pinned: edge.user_pinned ?? false,
        origin: edge.origin ?? 'tagger',
      }
      restoreEdge(row)
      emitConnectionTrustNote('include')
      setItems((prev) => prev.filter((x) => x.edge_id !== item.edge_id))
      onRestored?.()
    } catch (e) {
      console.error('[DismissedConnectionsList]', e)
      setError(e instanceof Error ? e.message : 'Restore failed')
    } finally {
      setBusyId(null)
    }
  }

  if (loading) {
    return (
      <p
        style={{
          margin: 0,
          padding: '8px 16px',
          fontSize: 11,
          color: 'rgba(232,232,242,0.35)',
          fontFamily: 'Inter, sans-serif',
        }}
      >
        Loading dismissed…
      </p>
    )
  }

  if (error) {
    return (
      <p
        style={{
          margin: 0,
          padding: '8px 16px',
          fontSize: 11,
          color: colors.danger,
          fontFamily: 'Inter, sans-serif',
        }}
      >
        {error}
      </p>
    )
  }

  if (items.length === 0) {
    return (
      <p
        style={{
          margin: 0,
          padding: '8px 16px',
          fontSize: 11,
          color: 'rgba(232,232,242,0.35)',
          fontFamily: 'Inter, sans-serif',
        }}
      >
        No dismissed connections for this idea.
      </p>
    )
  }

  return (
    <div style={{ padding: '4px 0 8px' }}>
      {items.map((item) => (
        <div
          key={item.edge_id}
          style={{
            padding: '8px 16px',
            borderTop: '1px solid rgba(255,255,255,0.04)',
          }}
        >
          <div
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 12,
              color: 'rgba(232,232,242,0.65)',
              marginBottom: 4,
            }}
          >
            {item.peer_label}
          </div>
          {item.dismiss_reason && (
            <div
              style={{
                fontSize: 10,
                color: 'rgba(232,232,242,0.35)',
                marginBottom: 6,
                fontFamily: 'Inter, sans-serif',
              }}
            >
              {REASON_LABEL[item.dismiss_reason] ?? item.dismiss_reason}
            </div>
          )}
          <button
            type="button"
            disabled={busyId === item.edge_id}
            onClick={() => void onRestore(item)}
            style={{
              border: `1px solid rgba(${colors.accentRgb}, 0.35)`,
              borderRadius: 6,
              background: `rgba(${colors.accentRgb}, 0.1)`,
              color: `rgba(${colors.accentRgb}, 0.95)`,
              fontSize: 11,
              padding: '4px 10px',
              cursor: busyId === item.edge_id ? 'default' : 'pointer',
              fontFamily: 'Inter, sans-serif',
            }}
          >
            {busyId === item.edge_id ? 'Restoring…' : 'Restore'}
          </button>
        </div>
      ))}
    </div>
  )
}
