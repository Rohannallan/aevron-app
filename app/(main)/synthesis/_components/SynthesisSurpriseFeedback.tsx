'use client'

import { useState } from 'react'
import { motion } from 'framer-motion'
import { colors } from '@/lib/design-tokens'
import {
  pillViolet,
  pillMuted,
  applyPillVioletHover,
  resetPillVioletHover,
  applyPillMutedHover,
  resetPillMutedHover,
} from '@/lib/ui/pill-button'

type Reaction = 'yes_new' | 'partially' | 'already_knew'

type Props = {
  synthesisId: string
  surpriseReaction: Reaction | null
  claim: string
  ideaIds: string[]
}

export default function SynthesisSurpriseFeedback({
  synthesisId,
  surpriseReaction,
  claim,
  ideaIds,
}: Props) {
  const [done, setDone] = useState(surpriseReaction != null)
  const [verdict, setVerdict] = useState<'keep' | 'kill' | null>(
    surpriseReaction === 'yes_new'
      ? 'keep'
      : surpriseReaction === 'already_knew'
        ? 'kill'
        : null
  )
  const [submitting, setSubmitting] = useState(false)

  if (surpriseReaction != null || done) {
    return (
      <motion.p
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.4 }}
        style={{
          fontFamily: 'JetBrains Mono, monospace',
          fontSize: 11,
          color: `rgba(${colors.accentRgb}, 0.55)`,
          margin: '16px 0 0',
        }}
      >
        {verdict === 'keep'
          ? 'Kept. This can become the live claim on its thread.'
          : verdict === 'kill'
            ? 'Killed. This will not come back.'
            : 'Noted.'}
      </motion.p>
    )
  }

  const submit = async (action: 'keep' | 'kill') => {
    setSubmitting(true)
    try {
      const res = await fetch('/api/claims/verdict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          source: 'synthesis',
          claim,
          idea_ids: ideaIds,
          synthesis_id: synthesisId,
        }),
      })
      if (!res.ok) throw new Error('verdict failed')
      setVerdict(action)
      setDone(true)
    } catch (e) {
      console.error('[SynthesisSurpriseFeedback]', e)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div style={{ marginTop: 20, marginBottom: 4 }}>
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
        Does this thought survive?
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button
          type="button"
          style={{ ...pillViolet, padding: '7px 16px', fontSize: 12 }}
          disabled={submitting}
          onClick={() => void submit('keep')}
          onMouseEnter={(e) => applyPillVioletHover(e.currentTarget)}
          onMouseLeave={(e) => resetPillVioletHover(e.currentTarget)}
        >
          Keep this
        </button>
        <button
          type="button"
          style={{ ...pillMuted, padding: '7px 16px', fontSize: 12 }}
          disabled={submitting}
          onClick={() => void submit('kill')}
          onMouseEnter={(e) => applyPillMutedHover(e.currentTarget)}
          onMouseLeave={(e) => resetPillMutedHover(e.currentTarget)}
        >
          Kill this
        </button>
      </div>
    </div>
  )
}
