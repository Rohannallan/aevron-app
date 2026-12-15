'use client'

import { accentAlpha, colors, radii } from '@/lib/design-tokens'
import { connectionCaption, connectionWhyForUi } from '@/lib/claims'
import type { ThreadArcEdge } from '@/lib/threads/types'
import { truncate } from './thread-home-shared'

type Props = {
  connections: ThreadArcEdge[]
  contradictions: ThreadArcEdge[]
  onFocusIdea: (ideaId: string) => void
  maxItems?: number
}

function pickStripEdges(
  connections: ThreadArcEdge[],
  contradictions: ThreadArcEdge[],
  maxItems: number
): Array<{ edge: ThreadArcEdge; contradiction: boolean }> {
  const out: Array<{ edge: ThreadArcEdge; contradiction: boolean }> = []
  for (const edge of contradictions.slice(0, 1)) {
    out.push({ edge, contradiction: true })
  }
  const sorted = [...connections].sort(
    (a, b) => (b.strength_score ?? 0) - (a.strength_score ?? 0)
  )
  for (const edge of sorted) {
    if (out.length >= maxItems) break
    out.push({ edge, contradiction: false })
  }
  return out
}

export default function ThreadConnectionStrip({
  connections,
  contradictions,
  onFocusIdea,
  maxItems = 3,
}: Props) {
  const items = pickStripEdges(connections, contradictions, maxItems)
  if (!items.length) return null

  return (
    <div
      style={{
        marginTop: 14,
        paddingTop: 12,
        borderTop: `1px solid ${colors.borderFaint}`,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div
        style={{
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          fontSize: 10,
          letterSpacing: '0.12em',
          textTransform: 'uppercase',
          color: colors.slateMuted,
        }}
      >
        Arc connections
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {items.map(({ edge, contradiction }) => {
          const insight = connectionWhyForUi(
            edge,
            edge.source_content,
            edge.target_content,
            true
          )
          const linkLabel = contradiction
            ? 'CONTRADICTS'
            : connectionCaption(edge).toUpperCase()

          return (
            <button
              key={edge.id}
              type="button"
              onClick={() => onFocusIdea(edge.source_idea_id)}
              title={insight ?? undefined}
              style={{
                textAlign: 'left',
                padding: '8px 12px',
                borderRadius: radii.md,
                border: contradiction
                  ? '1px solid rgba(248,113,113,0.28)'
                  : `1px solid ${accentAlpha(0.22)}`,
                background: contradiction
                  ? 'rgba(248,113,113,0.06)'
                  : accentAlpha(0.06),
                cursor: 'pointer',
                maxWidth: '100%',
                minWidth: 0,
              }}
            >
              <div
                style={{
                  fontFamily: 'ui-monospace, Menlo, monospace',
                  fontSize: 9,
                  letterSpacing: '0.08em',
                  color: contradiction
                    ? 'rgba(248,113,113,0.75)'
                    : colors.accentMuted,
                }}
              >
                {linkLabel}
              </div>
              <div
                style={{
                  marginTop: 6,
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  lineHeight: 1.4,
                  color: colors.bodyAlt,
                }}
              >
                {truncate(edge.source_content, 56) || 'Thought'}
              </div>
              <div
                style={{
                  marginTop: 4,
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  lineHeight: 1.4,
                  color: colors.slateMuted,
                }}
              >
                {truncate(edge.target_content, 56) || 'Thought'}
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
