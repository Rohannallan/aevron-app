'use client'

import { motion } from 'framer-motion'
import { colors, mind } from '@/lib/design-tokens'

export type CaptureTurnPhase = 'processing' | 'receipt' | 'explorer_hold' | 'error'

export type CaptureTurnCardProps = {
  content: string
  phase: CaptureTurnPhase
  error?: string | null
  onJustCapture?: () => void
}

export function CaptureTurnCard({
  content,
  phase,
  error,
  onJustCapture,
}: CaptureTurnCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      style={{ marginTop: 10 }}
    >
      <div
        style={{
          padding: '10px 14px',
          ...mind.chatBubbleUser,
          fontFamily: 'Inter, sans-serif',
          fontSize: 14,
          lineHeight: 1.6,
          color: colors.hero,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
        }}
      >
        {content}
      </div>

      {phase === 'processing' && (
        <div
          style={{
            marginTop: 8,
            padding: '10px 14px',
            background: 'rgba(255,255,255,0.02)',
            border: '1px solid rgba(255,255,255,0.07)',
            borderRadius: 12,
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: '#94a3b8',
          }}
        >
          Received — working on this…
        </div>
      )}

      {phase === 'explorer_hold' && (
        <div
          style={{
            marginTop: 8,
            padding: '10px 14px',
            background: 'rgba(255,255,255,0.02)',
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: 12,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <span
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 12,
              color: '#94a3b8',
            }}
          >
            Captured. Opening Explorer…
          </span>
          <button
            type="button"
            onClick={onJustCapture}
            style={{
              background: 'transparent',
              border: '1px solid rgba(255,255,255,0.12)',
              borderRadius: 8,
              padding: '6px 10px',
              fontFamily: 'Inter, sans-serif',
              fontSize: 12,
              color: 'rgba(255,255,255,0.72)',
              cursor: 'pointer',
            }}
          >
            Just capture
          </button>
        </div>
      )}

      {phase === 'receipt' && (
        <div
          style={{
            marginTop: 8,
            padding: '10px 14px',
            background: 'rgba(255,255,255,0.02)',
            border: '1px solid rgba(139,92,246,0.22)',
            borderRadius: 12,
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: '#c4b5fd',
          }}
        >
          Captured · on your graph
        </div>
      )}

      {phase === 'error' && (
        <p
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: 'rgba(255,100,100,0.9)',
            marginTop: 8,
          }}
        >
          {error ?? 'Something went wrong'}
        </p>
      )}
    </motion.div>
  )
}
