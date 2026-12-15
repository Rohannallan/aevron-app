'use client'

import { useState, type CSSProperties } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { colors, glass, radii } from '@/lib/design-tokens'
import {
  pillViolet,
  pillMuted,
  applyPillVioletHover,
  resetPillVioletHover,
  applyPillMutedHover,
  resetPillMutedHover,
} from '@/lib/ui/pill-button'

type Props = {
  developmentId: string
  feedback: 'positive' | 'negative' | null
  feedbackActive: boolean
}

type UiPhase = 'prompt' | 'reason' | 'done_positive' | 'done_negative'

export default function DevelopmentFeedbackSection({
  developmentId,
  feedback,
  feedbackActive,
}: Props) {
  const [phase, setPhase] = useState<UiPhase>('prompt')
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)

  if (feedback != null || !feedbackActive) return null

  const submit = async (body: { feedback: 'positive' | 'negative'; reason?: string }) => {
    setSubmitting(true)
    try {
      const res = await fetch('/api/developments/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ development_id: developmentId, ...body }),
      })
      if (!res.ok) throw new Error('feedback failed')
      const data = await res.json()
      if (data.status === 'feedback_paused') return
      setPhase(body.feedback === 'positive' ? 'done_positive' : 'done_negative')
    } catch (e) {
      console.error('[DevelopmentFeedbackSection]', e)
    } finally {
      setSubmitting(false)
    }
  }

  const cancelLinkStyle: CSSProperties = {
    fontFamily: 'Inter, sans-serif',
    fontSize: 12,
    color: colors.foregroundSubtle,
    cursor: 'pointer',
    background: 'none',
    border: 'none',
    padding: 0,
    marginTop: 10,
  }

  const inputStyle: CSSProperties = {
    width: '100%',
    boxSizing: 'border-box',
    borderRadius: radii.md,
    padding: '10px 14px',
    color: colors.foreground,
    fontSize: 14,
    lineHeight: 1.4,
    fontFamily: 'Inter, sans-serif',
    outline: 'none',
    ...glass.panel,
    border: `1px solid rgba(${colors.accentRgb}, 0.35)`,
  }

  return (
    <div style={{ marginTop: 28, paddingTop: 20, borderTop: `1px solid ${colors.border}` }}>
      <AnimatePresence mode="wait">
        {phase === 'prompt' && (
          <motion.div
            key="prompt"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
          >
            <p
              style={{
                fontFamily: 'JetBrains Mono, monospace',
                fontSize: 10,
                color: colors.foregroundSubtle,
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
                margin: '0 0 12px',
              }}
            >
              Did this development open new thinking?
            </p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                style={{ ...pillViolet, padding: '7px 20px', fontSize: 13 }}
                onMouseEnter={(e) => applyPillVioletHover(e.currentTarget)}
                onMouseLeave={(e) => resetPillVioletHover(e.currentTarget)}
                disabled={submitting}
                onClick={() => void submit({ feedback: 'positive' })}
              >
                Yes
              </button>
              <button
                type="button"
                style={{ ...pillMuted, padding: '7px 20px', fontSize: 13 }}
                onMouseEnter={(e) => applyPillMutedHover(e.currentTarget)}
                onMouseLeave={(e) => resetPillMutedHover(e.currentTarget)}
                disabled={submitting}
                onClick={() => setPhase('reason')}
              >
                No
              </button>
            </div>
          </motion.div>
        )}

        {phase === 'reason' && (
          <motion.div
            key="reason"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
          >
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value.slice(0, 500))}
              placeholder="What missed? One line is enough."
              maxLength={500}
              disabled={submitting}
              style={inputStyle}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginTop: 12, flexWrap: 'wrap' }}>
              <button
                type="button"
                style={{ ...pillViolet, padding: '7px 20px', fontSize: 13 }}
                onMouseEnter={(e) => applyPillVioletHover(e.currentTarget)}
                onMouseLeave={(e) => resetPillVioletHover(e.currentTarget)}
                disabled={submitting}
                onClick={() => void submit({ feedback: 'negative', reason: reason.trim() || undefined })}
              >
                Send feedback
              </button>
              <button
                type="button"
                style={cancelLinkStyle}
                disabled={submitting}
                onClick={() => {
                  setReason('')
                  setPhase('prompt')
                }}
              >
                Cancel
              </button>
            </div>
          </motion.div>
        )}

        {phase === 'done_positive' && (
          <motion.p
            key="done-pos"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.4 }}
            style={{
              fontFamily: 'JetBrains Mono, monospace',
              fontSize: 11,
              color: `rgba(${colors.accentRgb}, 0.6)`,
              margin: 0,
            }}
          >
            Noted. Aevron will build on this.
          </motion.p>
        )}

        {phase === 'done_negative' && (
          <motion.p
            key="done-neg"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.4 }}
            style={{
              fontFamily: 'JetBrains Mono, monospace',
              fontSize: 11,
              color: colors.foregroundSubtle,
              margin: 0,
            }}
          >
            Aevron is working on a new direction.
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  )
}
