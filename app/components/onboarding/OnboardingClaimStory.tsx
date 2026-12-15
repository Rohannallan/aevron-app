import type { CSSProperties } from 'react'
import { colors } from '@/lib/design-tokens'

const labelStyle: CSSProperties = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  fontSize: 11,
  letterSpacing: '0.12em',
  textTransform: 'uppercase',
  color: `rgba(${colors.accentRgb}, 0.55)`,
}

export default function OnboardingClaimStory({
  quoteA,
  quoteB,
  claim,
  wrongIf,
  quietLabel,
}: {
  quoteA: string
  quoteB: string
  claim: string | null
  wrongIf?: string | null
  quietLabel?: string | null
}) {
  return (
    <div>
      {quoteA ? (
        <p
          style={{
            margin: 0,
            fontFamily: 'Inter, sans-serif',
            fontSize: 16,
            lineHeight: 1.65,
            color: colors.foregroundMuted,
          }}
        >
          You wrote “{quoteA}”
        </p>
      ) : null}
      {quoteB ? (
        <p
          style={{
            margin: quoteA ? '10px 0 0' : 0,
            fontFamily: 'Inter, sans-serif',
            fontSize: 16,
            lineHeight: 1.65,
            color: colors.foregroundMuted,
          }}
        >
          You wrote “{quoteB}”
        </p>
      ) : null}

      {claim ? (
        <p
          style={{
            margin: '22px 0 0',
            fontFamily: 'Inter, sans-serif',
            fontSize: 'clamp(22px, 2.4vw + 0.4vh, 32px)',
            fontWeight: 300,
            color: colors.hero,
            lineHeight: 1.35,
            letterSpacing: '-0.03em',
          }}
        >
          {claim}
        </p>
      ) : quietLabel ? (
        <p
          style={{
            margin: '22px 0 0',
            fontFamily: 'Inter, sans-serif',
            fontSize: 16,
            lineHeight: 1.65,
            color: colors.foregroundMuted,
          }}
        >
          {quietLabel}
        </p>
      ) : null}

      {claim && wrongIf?.trim() ? (
        <div style={{ marginTop: 22 }}>
          <div style={{ ...labelStyle, marginBottom: 8 }}>Would be wrong if</div>
          <p
            style={{
              margin: 0,
              fontFamily: 'Inter, sans-serif',
              fontSize: 15,
              lineHeight: 1.65,
              color: colors.foregroundMuted,
            }}
          >
            {wrongIf.trim()}
          </p>
        </div>
      ) : null}
    </div>
  )
}
