'use client'

import { useEffect, useState } from 'react'
import { colors } from '@/lib/design-tokens'
import { useAppStore } from '@/lib/stores/app-store'
import { emitConnectionTrustNote } from '@/lib/connections/trust-note'

type Props = {
  edgeId: string
  insight: string
  /** Compact inline style for popover / panel lists */
  compact?: boolean
}

/**
 * Click-to-edit connection insight. Locks the insight so Connector won’t overwrite it.
 */
export default function ConnectionInsightEditor({
  edgeId,
  insight: initialInsight,
  compact = false,
}: Props) {
  const setEdgeInsight = useAppStore((s) => s.setEdgeInsight)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(initialInsight)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setDraft(initialInsight)
    setEditing(false)
    setError(null)
  }, [initialInsight, edgeId])

  const save = async () => {
    const trimmed = draft.trim()
    if (!trimmed || trimmed === initialInsight.trim()) {
      setEditing(false)
      setDraft(initialInsight)
      return
    }
    setSaving(true)
    setError(null)
    try {
      const res = await fetch('/api/connections/insight', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ edge_id: edgeId, insight: trimmed }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? 'Could not save insight')
      setEdgeInsight(edgeId, trimmed, true)
      emitConnectionTrustNote('helpful')
      setEditing(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save insight')
    } finally {
      setSaving(false)
    }
  }

  if (!initialInsight.trim() && !editing) return null

  if (editing) {
    return (
      <div onClick={(e) => e.stopPropagation()} style={{ marginTop: compact ? 4 : 6 }}>
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={compact ? 3 : 4}
          maxLength={600}
          disabled={saving}
          autoFocus
          style={{
            width: '100%',
            resize: 'vertical',
            borderRadius: 8,
            border: `1px solid rgba(${colors.accentRgb}, 0.35)`,
            background: 'rgba(0,0,0,0.25)',
            color: 'rgba(232,232,242,0.92)',
            fontFamily: 'Inter, sans-serif',
            fontSize: compact ? 11 : 12,
            lineHeight: 1.45,
            padding: 8,
            outline: 'none',
          }}
        />
        <div style={{ display: 'flex', gap: 8, marginTop: 6, alignItems: 'center' }}>
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            style={{
              border: 'none',
              borderRadius: 6,
              background: `rgba(${colors.accentRgb}, 0.85)`,
              color: '#0b0b12',
              fontSize: 11,
              padding: '4px 10px',
              cursor: saving ? 'default' : 'pointer',
              fontFamily: 'Inter, sans-serif',
            }}
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              setDraft(initialInsight)
              setEditing(false)
              setError(null)
            }}
            style={{
              border: 'none',
              background: 'none',
              color: 'rgba(232,232,242,0.5)',
              fontSize: 11,
              cursor: 'pointer',
              fontFamily: 'Inter, sans-serif',
            }}
          >
            Cancel
          </button>
          {error && (
            <span style={{ fontSize: 11, color: colors.danger }}>{error}</span>
          )}
        </div>
      </div>
    )
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        setEditing(true)
      }}
      title="Edit insight"
      style={{
        display: 'block',
        width: '100%',
        textAlign: 'left',
        border: 'none',
        background: 'transparent',
        padding: 0,
        margin: 0,
        cursor: 'text',
        fontFamily: 'Inter, sans-serif',
        fontSize: compact ? 11 : 12,
        lineHeight: 1.45,
        color: 'rgba(232,232,242,0.55)',
        fontStyle: 'italic',
      }}
    >
      {initialInsight}
    </button>
  )
}
