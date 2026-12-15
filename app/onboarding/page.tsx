'use client'

import Link from 'next/link'
import OnboardingClaimStory from '@/app/components/onboarding/OnboardingClaimStory'
import OnboardingWordmark from '@/app/components/onboarding/OnboardingWordmark'
import NeuralBackground from '@/components/NeuralBackground'
import { ONBOARDING_DEMO_CLAIM } from '@/lib/onboarding/demo-claim'
import { colors } from '@/lib/design-tokens'
import {
  applyPillVioletHover,
  pillViolet,
  resetPillVioletHover,
} from '@/lib/ui/pill-button'

export default function OnboardingPage() {
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: '#080810',
        overflow: 'hidden',
      }}
    >
      <NeuralBackground variant="onboarding" interactive={false} />

      <div
        style={{
          position: 'fixed',
          top: 'clamp(24px, 3.5vh, 40px)',
          left: 'clamp(28px, 4vw, 52px)',
          zIndex: 10,
        }}
      >
        <OnboardingWordmark idPrefix="ob-landing" />
      </div>

      <main
        style={{
          position: 'relative',
          zIndex: 2,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          width: '100%',
          maxWidth: 640,
          margin: '0 auto',
          padding: '96px 24px 48px',
          minHeight: '100vh',
          boxSizing: 'border-box',
        }}
      >
        <p
          style={{
            margin: '0 0 20px',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontSize: 11,
            fontWeight: 500,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            color: colors.accentLight,
          }}
        >
          A new thought
        </p>

        <OnboardingClaimStory
          quoteA={ONBOARDING_DEMO_CLAIM.textA}
          quoteB={ONBOARDING_DEMO_CLAIM.textB}
          claim={ONBOARDING_DEMO_CLAIM.claim}
          wrongIf={ONBOARDING_DEMO_CLAIM.wrongIf}
        />

        <p
          style={{
            margin: '28px 0 0',
            fontFamily: 'Inter, sans-serif',
            fontSize: 14,
            lineHeight: 1.65,
            color: colors.slateDim,
            maxWidth: 520,
          }}
        >
          Two captures you already wrote. One consequence you did not. Aevron
          shows that, or stays quiet.
        </p>

        <div
          style={{
            marginTop: 36,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 16,
          }}
        >
          <Link
            href="/onboarding/welcome"
            style={{
              ...pillViolet,
              padding: '12px 24px',
              fontSize: 14,
              fontWeight: 600,
              textDecoration: 'none',
            }}
            onMouseEnter={e => applyPillVioletHover(e.currentTarget)}
            onMouseLeave={e => resetPillVioletHover(e.currentTarget)}
          >
            Start
          </Link>
          <Link
            href="/onboarding/map"
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              color: colors.slateMuted,
              textDecoration: 'none',
            }}
          >
            Look at a corpus map
          </Link>
        </div>
      </main>
    </div>
  )
}
