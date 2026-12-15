'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { colors, glass } from '@/lib/design-tokens'
import { useAppStore } from '@/lib/stores/app-store'
import type { DashboardEdgeRow } from '@/lib/data/bootstrap-dashboard-core'
import { emitConnectionTrustNote } from '@/lib/connections/trust-note'

type SearchHit = {
  id: string
  raw_content: string
  similarity?: number
}

type Props = {
  sourceIdeaId: string
  /** Idea ids already connected (active) — excluded from results */
  excludeIdeaIds: string[]
  onClose: () => void
  onFormed?: (edge: DashboardEdgeRow) => void
}

export default function FormConnectionDialog({
  sourceIdeaId,
  excludeIdeaIds,
  onClose,
  onFormed,
}: Props) {
  const upsertEdge = useAppStore((s) => s.upsertEdge)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchHit[]>([])
  const [searching, setSearching] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const exclude = useMemo(
    () => new Set([sourceIdeaId, ...excludeIdeaIds].map((id) => id.toLowerCase())),
    [sourceIdeaId, excludeIdeaIds]
  )

  const runSearch = useCallback(
    async (q: string) => {
      const trimmed = q.trim()
      if (trimmed.length < 2) {
        setResults([])
        return
      }
      setSearching(true)
      setError(null)
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`)
        if (!res.ok) throw new Error('Search failed')
        const body = (await res.json()) as { results?: SearchHit[] }
        const hits = (body.results ?? []).filter(
          (r) => !exclude.has(r.id.toLowerCase())
        )
        setResults(hits)
      } catch (e) {
        console.error('[FormConnectionDialog] search:', e)
        setError('Search failed')
        setResults([])
      } finally {
        setSearching(false)
      }
    },
    [exclude]
  )

  useEffect(() => {
    const t = setTimeout(() => {
      void runSearch(query)
    }, 280)
    return () => clearTimeout(t)
  }, [query, runSearch])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const confirm = async () => {
    if (!selectedId || submitting) return
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch('/api/connections/form', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source_idea_id: sourceIdeaId,
          target_idea_id: selectedId,
        }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) {
        throw new Error(body?.error ?? 'Could not create connection')
      }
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
        archived_at: string | null
        user_pinned: boolean
        origin: string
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
        user_pinned: true,
        origin: edge.origin ?? 'user',
      }
      upsertEdge(row)
      onFormed?.(row)
      emitConnectionTrustNote('form')
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create connection')
    } finally {
      setSubmitting(false)
    }
  }

  if (typeof document === 'undefined') return null

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Link to another idea"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 80,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        style={{
          position: 'absolute',
          inset: 0,
          border: 'none',
          ...glass.overlay,
          cursor: 'pointer',
        }}
      />
      <div
        style={{
          position: 'relative',
          width: 'min(420px, 100%)',
          maxHeight: 'min(70vh, 520px)',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: 12,
          padding: 16,
          ...glass.elevated,
          border: `1px solid rgba(${colors.accentRgb}, 0.2)`,
          boxShadow: '0 12px 40px rgba(0,0,0,0.55)',
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <p
          style={{
            margin: '0 0 4px',
            fontFamily: 'Inter, sans-serif',
            fontSize: 14,
            fontWeight: 600,
            color: 'rgba(232,232,242,0.95)',
          }}
        >
          Link to another idea
        </p>
        <p
          style={{
            margin: '0 0 12px',
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: 'rgba(232,232,242,0.55)',
            lineHeight: 1.45,
          }}
        >
          Optional — Aevron usually connects for you. Use this when a link is missing.
        </p>
        <input
          autoFocus
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setSelectedId(null)
          }}
          placeholder="Search your ideas…"
          style={{
            width: '100%',
            boxSizing: 'border-box',
            padding: '10px 12px',
            borderRadius: 8,
            border: `1px solid rgba(${colors.accentRgb}, 0.25)`,
            background: 'rgba(0,0,0,0.35)',
            color: 'rgba(232,232,242,0.92)',
            fontFamily: 'Inter, sans-serif',
            fontSize: 13,
            outline: 'none',
            marginBottom: 10,
          }}
        />
        <div
          className="purple-scroll"
          style={{
            flex: 1,
            overflowY: 'auto',
            minHeight: 120,
            marginBottom: 12,
          }}
        >
          {searching && (
            <p style={{ margin: 8, fontSize: 12, color: 'rgba(232,232,242,0.45)' }}>
              Searching…
            </p>
          )}
          {!searching && query.trim().length >= 2 && results.length === 0 && (
            <p style={{ margin: 8, fontSize: 12, color: 'rgba(232,232,242,0.45)' }}>
              No matching ideas
            </p>
          )}
          {results.map((hit) => {
            const selected = selectedId === hit.id
            const label =
              hit.raw_content.length > 140
                ? `${hit.raw_content.slice(0, 140)}…`
                : hit.raw_content
            return (
              <button
                key={hit.id}
                type="button"
                onClick={() => setSelectedId(hit.id)}
                style={{
                  display: 'block',
                  width: '100%',
                  textAlign: 'left',
                  padding: '10px 12px',
                  marginBottom: 4,
                  borderRadius: 8,
                  border: selected
                    ? `1px solid rgba(${colors.accentRgb}, 0.55)`
                    : '1px solid transparent',
                  background: selected
                    ? `rgba(${colors.accentRgb}, 0.12)`
                    : 'transparent',
                  color: 'rgba(232,232,242,0.85)',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  lineHeight: 1.5,
                  cursor: 'pointer',
                }}
              >
                {label}
              </button>
            )
          })}
        </div>
        {error && (
          <p
            style={{
              margin: '0 0 8px',
              fontSize: 12,
              color: colors.danger,
              fontFamily: 'Inter, sans-serif',
            }}
          >
            {error}
          </p>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            style={{
              border: 'none',
              background: 'transparent',
              color: 'rgba(232,232,242,0.6)',
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              padding: '8px 12px',
              cursor: 'pointer',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void confirm()}
            disabled={!selectedId || submitting}
            style={{
              border: 'none',
              borderRadius: 8,
              padding: '8px 14px',
              background:
                !selectedId || submitting
                  ? 'rgba(139,92,246,0.25)'
                  : `rgba(${colors.accentRgb}, 0.85)`,
              color: '#fff',
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              fontWeight: 600,
              cursor: !selectedId || submitting ? 'default' : 'pointer',
            }}
          >
            {submitting ? 'Linking…' : 'Confirm link'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
