'use client'

import { colors, mind } from '@/lib/design-tokens'
import type { ChatMessage } from '@/lib/exploration/session-chat-types'

type Props = {
  messages: ChatMessage[]
  pinnedIndices: number[]
  onJump: (index: number) => void
  onUnpin: (index: number) => void
}

export default function PinnedMessagesStrip({
  messages,
  pinnedIndices,
  onJump,
  onUnpin,
}: Props) {
  if (pinnedIndices.length === 0) return null

  return (
    <div
      style={{
        display: 'flex',
        gap: 8,
        overflowX: 'auto',
        padding: '0 0 12px',
        scrollbarWidth: 'thin',
      }}
    >
      {pinnedIndices.map((index) => {
        const message = messages[index]
        if (!message) return null
        const preview = message.content.replace(/\s+/g, ' ').trim().slice(0, 64)
        return (
          <button
            key={`pin-${index}`}
            type="button"
            onClick={() => onJump(index)}
            style={{
              flexShrink: 0,
              maxWidth: 220,
              padding: '8px 12px',
              borderRadius: 8,
              border: `1px solid rgba(${colors.accentRgb}, 0.22)`,
              background: `rgba(${colors.accentRgb}, 0.08)`,
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ ...mind.label, fontSize: 8, color: mind.glow(0.7) }}>Pinned</span>
              <span
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation()
                  onUnpin(index)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.stopPropagation()
                    onUnpin(index)
                  }
                }}
                style={{ fontSize: 10, color: mind.grey, cursor: 'pointer' }}
              >
                ×
              </span>
            </div>
            <p
              style={{
                margin: '4px 0 0',
                fontSize: 11,
                fontFamily: 'Inter, sans-serif',
                color: colors.foregroundMuted,
                lineHeight: 1.35,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {preview}
              {message.content.length > 64 ? '…' : ''}
            </p>
          </button>
        )
      })}
    </div>
  )
}
