'use client'

import { useState } from 'react'
import { accentAlpha, colors } from '@/lib/design-tokens'
import type { ThreadEntailedClaimView } from '@/lib/threads/types'
import { labelStyle } from './thread-home-shared'

type Props = {
  claim: ThreadEntailedClaimView
  capturePositionByIdeaId: Map<string, number>
  busy: boolean
  compact?: boolean
  onVerdict: (entailedClaimId: string, verdict: 'keep' | 'kill') => Promise<void>
}

export default function ThreadEntailedCCard({
  claim,
  capturePositionByIdeaId,
  busy,
  compact = false,
  onVerdict,
}: Props) {
  const [showWhy, setShowWhy] = useState(false)

  const premiseLabel =
    claim.premise_idea_ids.length > 0
      ? claim.premise_idea_ids
          .map((id) => {
            const pos = capturePositionByIdeaId.get(id)
            return pos != null ? `capture ${pos}` : null
          })
          .filter(Boolean)
          .join(', ')
      : null

  return (
    <div
      style={{
        padding: compact ? '10px 12px' : '14px 16px',
        borderRadius: 8,
        border: `1px solid ${colors.border}`,
        background: 'rgba(255,255,255,0.02)',
      }}
    >
      {!compact ? (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          marginBottom: 10,
        }}
      >
        <div style={{ ...labelStyle, marginBottom: 0 }}>Proposed thought</div>
        {claim.reasoning && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setShowWhy((v) => !v)}
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              fontFamily: 'Inter, sans-serif',
              fontSize: 11,
              color: colors.slate,
              cursor: busy ? 'not-allowed' : 'pointer',
            }}
          >
            {showWhy ? 'Hide why' : 'Why?'}
          </button>
        )}
      </div>
      ) : claim.reasoning ? (
        <div style={{ marginBottom: 6, textAlign: 'right' }}>
          <button
            type="button"
            disabled={busy}
            onClick={() => setShowWhy((v) => !v)}
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              fontFamily: 'Inter, sans-serif',
              fontSize: 11,
              color: colors.slate,
              cursor: busy ? 'not-allowed' : 'pointer',
            }}
          >
            {showWhy ? 'Hide why' : 'Why?'}
          </button>
        </div>
      ) : null}

      <p
        style={{
          margin: 0,
          fontFamily: 'Inter, sans-serif',
          fontSize: 14,
          lineHeight: 1.55,
          color: colors.foreground,
        }}
      >
        {claim.claim_text}
      </p>

      {showWhy && claim.reasoning && (
        <p
          style={{
            margin: '10px 0 0',
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            lineHeight: 1.45,
            color: colors.slateMuted,
          }}
        >
          {claim.reasoning}
        </p>
      )}

      {premiseLabel && (
        <p
          style={{
            margin: '10px 0 0',
            fontFamily: 'Inter, sans-serif',
            fontSize: 11,
            color: colors.slateMuted,
          }}
        >
          Premises: {premiseLabel}
        </p>
      )}

      <div style={{ marginTop: 14, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button
          type="button"
          disabled={busy}
          onClick={() => void onVerdict(claim.id, 'keep')}
          style={{
            height: 32,
            padding: '0 12px',
            borderRadius: 6,
            border: `1px solid rgba(${colors.accentRgb}, 0.35)`,
            background: `rgba(${colors.accentRgb}, 0.12)`,
            color: colors.accentMuted,
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            cursor: busy ? 'not-allowed' : 'pointer',
            opacity: busy ? 0.5 : 1,
          }}
        >
          Keep
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void onVerdict(claim.id, 'kill')}
          style={{
            height: 32,
            padding: '0 12px',
            borderRadius: 6,
            border: `1px solid ${colors.border}`,
            background: 'transparent',
            color: colors.slate,
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            cursor: busy ? 'not-allowed' : 'pointer',
            opacity: busy ? 0.5 : 1,
          }}
        >
          Kill
        </button>
      </div>
    </div>
  )
}

function ConjectureCard({
  claimText,
  premiseLabel,
  pinned,
  busy,
  onPin,
  onUnpin,
}: {
  claimText: string
  premiseLabel: string | null
  pinned: boolean
  busy: boolean
  onPin: () => void
  onUnpin: () => void
}) {
  return (
    <div
      style={{
        padding: '14px 16px',
        borderRadius: 8,
        border: pinned
          ? `1px solid rgba(${colors.accentRgb}, 0.28)`
          : `1px solid ${colors.borderFaint}`,
        background: pinned ? accentAlpha(0.05) : 'rgba(255,255,255,0.02)',
      }}
    >
      {pinned && (
        <div style={{ ...labelStyle, marginBottom: 8, color: colors.accentMuted }}>
          Pinned
        </div>
      )}
      <p
        style={{
          margin: 0,
          fontFamily: 'Inter, sans-serif',
          fontSize: 14,
          lineHeight: 1.55,
          color: colors.foreground,
        }}
      >
        {claimText}
      </p>
      {premiseLabel && (
        <p
          style={{
            margin: '10px 0 0',
            fontFamily: 'Inter, sans-serif',
            fontSize: 11,
            color: colors.slateMuted,
          }}
        >
          Premises: {premiseLabel}
        </p>
      )}
      <div style={{ marginTop: 12 }}>
        <button
          type="button"
          disabled={busy}
          onClick={() => (pinned ? onUnpin() : onPin())}
          style={{
            height: 28,
            padding: '0 10px',
            borderRadius: 6,
            border: `1px solid ${colors.border}`,
            background: 'transparent',
            color: colors.slate,
            fontFamily: 'Inter, sans-serif',
            fontSize: 11,
            cursor: busy ? 'not-allowed' : 'pointer',
            opacity: busy ? 0.5 : 1,
          }}
        >
          {pinned ? 'Unpin' : 'Pin'}
        </button>
      </div>
    </div>
  )
}

export function ThreadWorkingConjecturesSection({
  conjectures,
  pinnedConjectureId,
  capturePositionByIdeaId,
  busy,
  compact = false,
  onPin,
  onUnpin,
}: {
  conjectures: Array<{
    id: string
    claim_text: string
    premise_idea_ids: string[]
    pinned: boolean
  }>
  pinnedConjectureId: string | null
  capturePositionByIdeaId: Map<string, number>
  busy: boolean
  compact?: boolean
  onPin: (conjectureId: string) => Promise<void>
  onUnpin: () => Promise<void>
}) {
  if (conjectures.length === 0) {
    if (compact) return null
    return (
      <section>
        <div style={{ ...labelStyle, marginBottom: 10 }}>Working conjectures</div>
        <p
          style={{
            margin: 0,
            fontFamily: 'Inter, sans-serif',
            fontSize: 13,
            lineHeight: 1.5,
            color: colors.slateMuted,
          }}
        >
          Kept claims will appear here after you review proposed thoughts.
        </p>
      </section>
    )
  }

  const body = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 8 : 10 }}>
        {conjectures.map((row) => {
          const pinned =
            row.pinned || (pinnedConjectureId != null && row.id === pinnedConjectureId)
          const premiseLabel =
            row.premise_idea_ids.length > 0
              ? row.premise_idea_ids
                  .map((id) => {
                    const pos = capturePositionByIdeaId.get(id)
                    return pos != null ? `capture ${pos}` : null
                  })
                  .filter(Boolean)
                  .join(', ')
              : null
          return (
            <ConjectureCard
              key={row.id}
              claimText={row.claim_text}
              premiseLabel={premiseLabel}
              pinned={pinned}
              busy={busy}
              onPin={() => void onPin(row.id)}
              onUnpin={() => void onUnpin()}
            />
          )
        })}
      </div>
  )

  if (compact) return body

  return (
    <section>
      <div style={{ ...labelStyle, marginBottom: 10 }}>Working conjectures</div>
      {body}
    </section>
  )
}
