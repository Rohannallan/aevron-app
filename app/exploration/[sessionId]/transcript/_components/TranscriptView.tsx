'use client'

import Link from 'next/link'
import { motion } from 'framer-motion'
import { FormattedDate } from '@/components/ClientTime'
import { variants } from '@/lib/animation-config'
import { colors, glass, radii } from '@/lib/design-tokens'
import {
  applyPillMutedHover,
  applyPillVioletHover,
  pillMuted,
  pillViolet,
  resetPillMutedHover,
  resetPillVioletHover,
} from '@/lib/ui/pill-button'
import MessageBubble from '../../_components/MessageBubble'

type Props = {
  sessionId: string
  ideaId: string | null
  ideaContent: string
  entryAngle: string
  entryType?: string
  turnCount: number
  startedAt: string
  sessionThesis: string | null
  messages: Array<{ role: 'user' | 'assistant'; content: string }>
}

export default function TranscriptView({
  ideaId,
  ideaContent,
  entryAngle,
  turnCount,
  startedAt,
  sessionThesis,
  messages,
}: Props) {
  return (
    <motion.div
      initial={variants.fadeUp.initial}
      animate={variants.fadeUp.animate}
      transition={variants.fadeUp.transition}
      style={{
        // Reading surface — wider than live chat so long Explorer replies stay scannable.
        maxWidth: 'min(960px, 100%)',
        width: '100%',
        margin: '0 auto',
      }}
    >
      <p
        style={{
          margin: '0 0 12px',
          fontFamily: 'JetBrains Mono, monospace',
          fontSize: 10,
          color: colors.accent,
          letterSpacing: '0.1em',
          textTransform: 'uppercase',
        }}
      >
        Exploration thread
      </p>
      <h1
        style={{
          margin: '0 0 12px',
          fontFamily: 'Inter, sans-serif',
          fontSize: 22,
          fontWeight: 700,
          color: colors.foreground,
          lineHeight: 1.4,
        }}
      >
        {ideaContent}
      </h1>
      <p
        style={{
          margin: '0 0 8px',
          fontFamily: 'Inter, sans-serif',
          fontSize: 14,
          fontStyle: 'italic',
          color: colors.accentLight,
          lineHeight: 1.65,
        }}
      >
        {entryAngle}
      </p>
      <p
        style={{
          margin: '0 0 28px',
          fontFamily: 'JetBrains Mono, monospace',
          fontSize: 11,
          color: colors.foregroundSubtle,
        }}
      >
        {turnCount} {turnCount === 1 ? 'exchange' : 'exchanges'} · <FormattedDate date={startedAt} preset="session" />
      </p>

      {sessionThesis ? (
        <div
          style={{
            marginBottom: 32,
            borderLeft: `3px solid ${colors.accent}`,
            ...glass.banner,
            padding: '16px 20px',
            borderRadius: `0 ${radii.md}px ${radii.md}px 0`,
          }}
        >
          <p
            style={{
              margin: '0 0 10px',
              fontFamily: 'JetBrains Mono, monospace',
              fontSize: 10,
              color: colors.accent,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
            }}
          >
            Conclusion
          </p>
          <p
            style={{
              margin: 0,
              fontFamily: 'Inter, sans-serif',
              fontSize: 15,
              color: colors.foreground,
              lineHeight: 1.75,
            }}
          >
            {sessionThesis}
          </p>
        </div>
      ) : null}

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 24,
          marginBottom: 40,
        }}
      >
        {messages.map((m, i) => (
          <MessageBubble
            key={i}
            role={m.role}
            content={m.content}
            readingLayout
          />
        ))}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        <Link
          href="/dashboard"
          style={{ ...pillMuted, textDecoration: 'none' }}
          onMouseEnter={(e) => applyPillMutedHover(e.currentTarget)}
          onMouseLeave={(e) => resetPillMutedHover(e.currentTarget)}
        >
          Dashboard
        </Link>
        {ideaId ? (
          <Link
            href={`/dashboard?idea=${ideaId}`}
            style={{ ...pillViolet, textDecoration: 'none' }}
            onMouseEnter={(e) => applyPillVioletHover(e.currentTarget)}
            onMouseLeave={(e) => resetPillVioletHover(e.currentTarget)}
          >
            View idea
          </Link>
        ) : null}
      </div>
    </motion.div>
  )
}
