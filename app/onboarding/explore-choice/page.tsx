'use client'

import { useRouter } from 'next/navigation'
import OnboardingWordmark from '@/app/components/onboarding/OnboardingWordmark'
import NeuralBackground from '@/components/NeuralBackground'
import {
  applyPillVioletHover,
  pillViolet,
  resetPillVioletHover,
} from '@/lib/ui/pill-button'

export default function OnboardingExploreChoicePage() {
  const router = useRouter()

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: '#080810',
        overflow: 'hidden',
      }}
    >
      <NeuralBackground variant="onboarding" />

      <div
        style={{
          position: 'fixed',
          top: 'clamp(24px, 3.5vh, 40px)',
          left: 'clamp(28px, 4vw, 52px)',
          zIndex: 10,
        }}
      >
        <OnboardingWordmark idPrefix="ob-explore-choice" />
      </div>

      <main
        style={{
          position: 'relative',
          zIndex: 2,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          width: '100%',
          maxWidth: 560,
          margin: '0 auto',
          padding: '0 24px',
          justifyContent: 'center',
          minHeight: '100vh',
          boxSizing: 'border-box',
        }}
      >
        <p
          className="explore-choice-fade-up"
          style={{
            margin: '0 0 20px',
            fontFamily: 'Inter, sans-serif',
            fontSize: 13,
            fontWeight: 500,
            color: '#475569',
          }}
        >
          Aevron has read your thinking.
        </p>

        <h1
          className="explore-choice-fade-up explore-choice-heading"
          style={{
            margin: '0 0 16px',
            fontFamily: 'Inter, sans-serif',
            fontSize: 32,
            fontWeight: 700,
            color: '#e2e8f0',
            lineHeight: 1.35,
            letterSpacing: '-0.3px',
          }}
        >
          Want to go deeper before signing up?
        </h1>

        <p
          className="explore-choice-fade-up explore-choice-subtext"
          style={{
            margin: '0 0 48px',
            fontFamily: 'Inter, sans-serif',
            fontSize: 15,
            color: '#64748b',
            lineHeight: 1.6,
          }}
        >
          It already knows what you&apos;ve been thinking about.
        </p>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            width: '100%',
            maxWidth: 360,
            margin: '0 auto',
          }}
        >
          <button
            type="button"
            className="explore-choice-fade-up explore-choice-primary"
            onClick={() => router.push('/onboarding/explore')}
            style={{
              ...pillViolet,
              padding: '10px 24px',
              fontSize: 14,
              marginBottom: 12,
            }}
            onMouseEnter={e => applyPillVioletHover(e.currentTarget)}
            onMouseLeave={e => resetPillVioletHover(e.currentTarget)}
          >
            Explore my thinking first
          </button>

          <button
            type="button"
            className="explore-choice-fade-up explore-choice-secondary"
            onClick={() => router.push('/signup?next=/onboarding/finish')}
            style={{
              width: '100%',
              height: 44,
              background: 'transparent',
              border: '1px solid rgba(255,255,255,0.08)',
              borderRadius: 10,
              fontFamily: 'Inter, sans-serif',
              fontSize: 14,
              color: '#475569',
              cursor: 'pointer',
            }}
          >
            Skip — create my account
          </button>
        </div>
      </main>

      <style>{`
        @keyframes fadeUp {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .explore-choice-fade-up {
          animation: fadeUp 0.4s ease forwards;
        }
        .explore-choice-heading {
          animation: fadeUp 0.4s ease 0.1s both;
        }
        .explore-choice-subtext {
          animation: fadeUp 0.4s ease 0.2s both;
        }
        .explore-choice-primary {
          animation: fadeUp 0.4s ease 0.3s both;
        }
        .explore-choice-secondary {
          animation: fadeUp 0.4s ease 0.35s both;
        }
      `}</style>
    </div>
  )
}
