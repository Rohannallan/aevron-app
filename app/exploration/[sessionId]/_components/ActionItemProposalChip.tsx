'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { colors } from '@/lib/design-tokens'

export type ActionItemProposalSummary = {
  thread_id: string
  thread_title: string
  content: string
  proposed_at_turn: number
  similarity?: number
}

/** Poll pending action-item proposal — same cadence as SilenceProposalChip. */
export function useActionItemProposal(
  sessionId: string,
  refreshKey: number | string = 0
): {
  proposal: ActionItemProposalSummary | null
  setProposal: (p: ActionItemProposalSummary | null) => void
  refresh: () => Promise<'pending' | 'none'>
} {
  const [proposal, setProposal] = useState<ActionItemProposalSummary | null>(null)

  const refresh = useCallback(async (): Promise<'pending' | 'none'> => {
    try {
      const res = await fetch(
        `/api/exploration/sessions/${sessionId}/action-item-proposal`
      )
      if (!res.ok) return 'none'
      const data = (await res.json()) as {
        proposal: ActionItemProposalSummary | null
      }
      setProposal(data.proposal ?? null)
      return data.proposal ? 'pending' : 'none'
    } catch {
      return 'none'
    }
  }, [sessionId])

  useEffect(() => {
    let cancelled = false
    let attempts = 0
    const maxAttempts = 20

    async function tick() {
      if (cancelled) return
      attempts += 1
      const status = await refresh()
      if (cancelled) return
      if (status === 'pending') return
      if (attempts < maxAttempts) {
        window.setTimeout(tick, 400)
      }
    }

    tick()
    return () => {
      cancelled = true
    }
  }, [refresh, refreshKey])

  return { proposal, setProposal, refresh }
}

type Props = {
  sessionId: string
  proposal: ActionItemProposalSummary
  onResolved?: () => void
}

/**
 * Low-stakes capture offer — not advice or a recommendation.
 * Copy: "Want to add this as an action item on {thread}?"
 * Explicit Accept / Not now only — no auto-accept path.
 */
export function ActionItemProposalChip({
  sessionId,
  proposal,
  onResolved,
}: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [doneLabel, setDoneLabel] = useState<string | null>(null)
  const onResolvedRef = useRef(onResolved)
  onResolvedRef.current = onResolved
  const titleRef = useRef(proposal.thread_title)
  titleRef.current = proposal.thread_title

  async function resolve(action: 'accept' | 'dismiss') {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(
        `/api/exploration/sessions/${sessionId}/action-item-proposal`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action }),
        }
      )
      const data = (await res.json()) as {
        ok?: boolean
        error?: string
        threadTitle?: string
      }
      if (!res.ok || !data.ok) {
        setError(data.error ?? 'Could not update proposal')
        return
      }
      if (action === 'accept') {
        setDoneLabel(`Added on ${data.threadTitle ?? titleRef.current}`)
        window.setTimeout(() => onResolvedRef.current?.(), 1800)
      } else {
        onResolvedRef.current?.()
      }
    } catch {
      setError('Could not update proposal')
    } finally {
      setBusy(false)
    }
  }

  if (doneLabel) {
    return (
      <div
        style={{
          marginTop: 12,
          padding: '8px 12px',
          borderLeft: `2px solid ${colors.borderStrong}`,
          fontFamily: 'Inter, sans-serif',
          fontSize: 12,
          color: colors.slateMuted,
        }}
      >
        {doneLabel}
      </div>
    )
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      role="group"
      aria-label="Action item capture offer"
      style={{
        marginTop: 14,
        padding: '10px 12px',
        borderLeft: `2px solid rgba(${colors.accentRgb}, 0.45)`,
        background: 'rgba(255,255,255,0.015)',
        borderTop: `1px solid ${colors.borderFaint}`,
        borderRight: `1px solid ${colors.borderFaint}`,
        borderBottom: `1px solid ${colors.borderFaint}`,
        borderRadius: '0 8px 8px 0',
      }}
    >
      <div
        style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 11,
          letterSpacing: '0.04em',
          textTransform: 'uppercase',
          color: colors.slateMuted,
          marginBottom: 6,
        }}
      >
        System · action item
      </div>
      <p
        style={{
          margin: '0 0 10px',
          fontFamily: 'Inter, sans-serif',
          fontSize: 13,
          lineHeight: 1.45,
          color: colors.bodyAlt,
        }}
      >
        Want to add this as an action item on {proposal.thread_title}?
      </p>
      <p
        style={{
          margin: '0 0 10px',
          fontFamily: 'Inter, sans-serif',
          fontSize: 12,
          lineHeight: 1.4,
          color: colors.slate,
        }}
      >
        “{proposal.content}”
      </p>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          flexWrap: 'wrap',
        }}
      >
        <button
          type="button"
          disabled={busy}
          onClick={() => resolve('accept')}
          style={{
            height: 28,
            padding: '0 12px',
            borderRadius: 6,
            border: `1px solid rgba(${colors.accentRgb}, 0.35)`,
            background: `rgba(${colors.accentRgb}, 0.12)`,
            color: colors.accentMuted,
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            cursor: busy ? 'not-allowed' : 'pointer',
            opacity: busy ? 0.5 : 1,
            whiteSpace: 'nowrap',
          }}
        >
          Add it
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => resolve('dismiss')}
          style={{
            height: 28,
            padding: '0 12px',
            borderRadius: 6,
            border: `1px solid ${colors.border}`,
            background: 'transparent',
            color: colors.slate,
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            cursor: busy ? 'not-allowed' : 'pointer',
            opacity: busy ? 0.5 : 1,
            whiteSpace: 'nowrap',
          }}
        >
          Not now
        </button>
      </div>
      {error && (
        <p
          style={{
            margin: '8px 0 0',
            fontFamily: 'Inter, sans-serif',
            fontSize: 11,
            color: colors.danger,
          }}
        >
          {error}
        </p>
      )}
    </motion.div>
  )
}
