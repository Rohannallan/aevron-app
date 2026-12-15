'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { accentAlpha, colors, dashboard, radii } from '@/lib/design-tokens'
import type { DashboardQuestion as DashboardQuestionResult } from '@/lib/dashboard/pick-dashboard-question'
import {
  applyPillMutedHover,
  applyPillVioletHover,
  pillMuted,
  pillViolet,
  resetPillMutedHover,
  resetPillVioletHover,
} from '@/lib/ui/pill-button'

type Props = {
  question: DashboardQuestionResult | null
  /** Render inner chrome only — used inside the shared catch-up panel. */
  embedded?: boolean
  onResolved?: (keys: string[]) => void
}

export default function DashboardQuestion({
  question,
  embedded = false,
  onResolved,
}: Props) {
  const router = useRouter()
  const [loading, setLoading] = useState<'explore' | 'keep' | 'kill' | null>(null)

  if (!question) return null

  const isClaim = question.tension.source === 'implication'
  const claim = (question.tension.implication ?? question.question).trim()

  const handleExplore = async () => {
    if (loading) return
    setLoading('explore')
    try {
      const res = await fetch('/api/exploration/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entry_angle: question.explorerEntryAngle,
          entry_type: 'question',
          idea_id: question.anchorIdeaIds[0] ?? null,
        }),
      })
      if (res.ok) {
        const data = await res.json()
        router.push(`/exploration/${data.session_id}`)
      }
    } finally {
      setLoading(null)
    }
  }

  const handleVerdict = async (action: 'keep' | 'kill') => {
    if (loading || !isClaim) return
    setLoading(action)
    try {
      const res = await fetch('/api/claims/verdict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          source: 'implication',
          claim,
          idea_ids: question.tension.ideaIds,
        }),
      })
      if (!res.ok) throw new Error('verdict failed')
      const data = (await res.json()) as { keys?: string[] }
      onResolved?.(data.keys ?? [])
    } catch (error) {
      console.error('[DashboardQuestion] verdict failed:', error)
    } finally {
      setLoading(null)
    }
  }

  const inner = (
    <>
      <p
        style={{
          margin: 0,
          fontSize: 10,
          fontWeight: 600,
          letterSpacing: '0.12em',
          textTransform: 'uppercase',
          color: '#a78bfa',
        }}
      >
        {isClaim ? 'A new thought' : 'Aevron has a question'}
      </p>
      <p
        style={{
          margin: '12px 0 0',
          fontSize: 20,
          fontWeight: 600,
          lineHeight: 1.5,
          color: colors.foreground,
          maxWidth: 680,
        }}
      >
        {question.question}
      </p>
      <p
        style={{
          margin: '10px 0 0',
          fontSize: 11,
          color: colors.foregroundSubtle,
        }}
      >
        {question.groundedIn}
      </p>
      <div
        style={{
          marginTop: 16,
          display: 'flex',
          flexWrap: 'wrap',
          gap: 8,
          alignItems: 'center',
        }}
      >
        {isClaim ? (
          <>
            <button
              type="button"
              disabled={loading != null}
              onClick={() => void handleVerdict('keep')}
              onMouseEnter={(e) => applyPillVioletHover(e.currentTarget)}
              onMouseLeave={(e) => resetPillVioletHover(e.currentTarget)}
              style={{
                ...pillViolet,
                opacity: loading != null ? 0.65 : 1,
                cursor: loading != null ? 'default' : 'pointer',
              }}
            >
              {loading === 'keep' ? '· · ·' : 'Keep this'}
            </button>
            <button
              type="button"
              disabled={loading != null}
              onClick={() => void handleVerdict('kill')}
              onMouseEnter={(e) => applyPillMutedHover(e.currentTarget)}
              onMouseLeave={(e) => resetPillMutedHover(e.currentTarget)}
              style={{
                ...pillMuted,
                opacity: loading != null ? 0.65 : 1,
                cursor: loading != null ? 'default' : 'pointer',
              }}
            >
              {loading === 'kill' ? '· · ·' : 'Kill this'}
            </button>
            <button
              type="button"
              className="btn-press"
              onClick={() => void handleExplore()}
              disabled={loading != null}
              style={{
                padding: '7px 14px',
                borderRadius: radii.full,
                border: '1px solid rgba(255,255,255,0.08)',
                background: 'transparent',
                color: colors.foregroundSubtle,
                fontSize: 12,
                fontWeight: 500,
                cursor: loading != null ? 'default' : 'pointer',
                opacity: loading != null ? 0.65 : 1,
              }}
            >
              {loading === 'explore' ? '· · ·' : 'Think it through'}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn-press"
            onClick={() => void handleExplore()}
            disabled={loading != null}
            style={{
              padding: '8px 16px',
              borderRadius: radii.full,
              border: `1px solid ${accentAlpha(0.32)}`,
              background: accentAlpha(0.12),
              color: colors.accentLight,
              fontSize: 12,
              fontWeight: 500,
              cursor: loading != null ? 'default' : 'pointer',
              opacity: loading != null ? 0.65 : 1,
            }}
          >
            {loading === 'explore' ? '· · ·' : 'Explore this'}
          </button>
        )}
      </div>
    </>
  )

  if (embedded) {
    return <div style={{ fontFamily: dashboard.fontFamily }}>{inner}</div>
  }

  return (
    <section
      style={{
        fontFamily: dashboard.fontFamily,
        background: 'rgba(15, 12, 35, 0.45)',
        backdropFilter: 'blur(12px) saturate(140%)',
        WebkitBackdropFilter: 'blur(12px) saturate(140%)',
        border: '1px solid rgba(255,255,255,0.06)',
        borderTop: '1px solid rgba(255,255,255,0.10)',
        boxShadow:
          '0 0 0 1px rgba(255,255,255,0.03), inset 0 1px 0 rgba(255,255,255,0.06), 0 8px 32px rgba(0,0,0,0.5), 0 0 60px rgba(124,58,237,0.12)',
        borderRadius: radii.lg,
        padding: '28px 20px',
      }}
    >
      {inner}
    </section>
  )
}
