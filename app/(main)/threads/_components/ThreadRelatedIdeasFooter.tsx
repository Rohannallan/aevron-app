'use client'

import { accentAlpha, colors, radii } from '@/lib/design-tokens'
import { detailSectionRule } from './thread-detail-shared'
import { labelStyle, relativeTime } from './thread-home-shared'

type CrossLink = {
  linkId: string
  otherThreadId: string
  otherThreadTitle: string
  direction: 'source' | 'target'
  created_at: string
}

export default function ThreadRelatedIdeasFooter({
  links,
  onOpenThread,
}: {
  links: CrossLink[]
  onOpenThread: (threadId: string) => void
}) {
  if (!links.length) return null

  return (
    <section style={detailSectionRule}>
      <div style={labelStyle}>Related ideas</div>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 8,
          marginTop: 12,
        }}
      >
        {links.map((link) => (
          <button
            key={link.linkId}
            type="button"
            onClick={() => onOpenThread(link.otherThreadId)}
            style={{
              display: 'inline-flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              gap: 4,
              padding: '10px 14px',
              borderRadius: radii.md,
              border: '1px solid rgba(255,255,255,0.08)',
              background: 'rgba(16, 14, 28, 0.45)',
              backdropFilter: 'blur(12px)',
              WebkitBackdropFilter: 'blur(12px)',
              cursor: 'pointer',
              fontFamily: 'Inter, sans-serif',
              textAlign: 'left',
              maxWidth: 280,
            }}
          >
            <span
              style={{
                fontSize: 13,
                fontWeight: 600,
                color: colors.foreground,
                letterSpacing: '-0.01em',
              }}
            >
              {link.otherThreadTitle}
            </span>
            <span style={{ fontSize: 11, color: colors.slateMuted }}>
              {link.direction === 'source' ? 'Originated from' : 'Linked'} ·{' '}
              {relativeTime(link.created_at)}
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}
