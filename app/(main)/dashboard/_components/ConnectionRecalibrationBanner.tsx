'use client'

import { useEffect, useState } from 'react'
import { colors, glass } from '@/lib/design-tokens'
import type { ConnectionFeedbackPhase } from '@/lib/connections/agency'

/**
 * Surfaces connection taste phase when recalibrating (mirrors development feedback_phase).
 */
export default function ConnectionRecalibrationBanner() {
  const [phase, setPhase] = useState<ConnectionFeedbackPhase | null>(null)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const res = await fetch('/api/connections/status')
        if (!res.ok) return
        const body = (await res.json()) as { phase?: ConnectionFeedbackPhase }
        if (!cancelled && body.phase) setPhase(body.phase)
      } catch {
        // non-blocking
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  if (dismissed || phase !== 'recalibrating') return null

  return (
    <div
      role="status"
      style={{
        borderRadius: 10,
        padding: '10px 14px',
        marginBottom: 4,
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        gap: 12,
        ...glass.panel,
        border: '1px solid rgba(251, 191, 36, 0.28)',
      }}
    >
      <div>
        <div
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 11,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            color: 'rgba(251, 191, 36, 0.85)',
            marginBottom: 4,
          }}
        >
          Recalibrating connections
        </div>
        <p
          style={{
            margin: 0,
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            lineHeight: 1.45,
            color: 'rgba(232,232,242,0.7)',
          }}
        >
          You dismissed several links recently — Aevron is being pickier for a few
          days. Keep capturing; autonomy continues, just more carefully.
        </p>
      </div>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => setDismissed(true)}
        style={{
          border: 'none',
          background: 'none',
          color: 'rgba(232,232,242,0.4)',
          cursor: 'pointer',
          fontSize: 16,
          lineHeight: 1,
          padding: 0,
          flexShrink: 0,
        }}
      >
        ×
      </button>
    </div>
  )
}
