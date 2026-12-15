'use client'

import type { ReactNode } from 'react'
import OnboardingLiveGraph from '@/app/components/onboarding/OnboardingLiveGraph'
import OnboardingWordmark from '@/app/components/onboarding/OnboardingWordmark'
import NeuralBackground from '@/components/NeuralBackground'
import { colors } from '@/lib/design-tokens'

type Props = {
  children: ReactNode
  graphVersion: number
}

export default function OnboardingCaptureLayout({ children, graphVersion }: Props) {
  return (
    <div
      className="ob-capture-layout"
      style={{
        position: 'fixed',
        inset: 0,
        display: 'flex',
        flexDirection: 'row',
        background: colors.background,
        overflow: 'hidden',
      }}
    >
      <NeuralBackground variant="onboarding-capture" />

      <section
        className="ob-capture-left"
        style={{
          position: 'relative',
          zIndex: 2,
          flexShrink: 0,
          width: 'clamp(300px, 38vw, 460px)',
          height: '100vh',
          padding: 'clamp(24px, 3.5vh, 40px) clamp(28px, 4vw, 52px)',
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div style={{ flexShrink: 0 }}>
          <OnboardingWordmark idPrefix="ob-cap" />
        </div>

        <div
          className="ob-capture-content"
          style={{
            flex: 1,
            minHeight: 0,
            maxWidth: 360,
            marginTop: 'clamp(56px, 14vh, 128px)',
            paddingLeft: 'clamp(12px, 2.5vw, 36px)',
            paddingRight: 4,
          }}
        >
          {children}
        </div>
      </section>

      <div
        className="ob-capture-graph"
        style={{
          position: 'relative',
          flex: 1,
          minWidth: 0,
          overflow: 'hidden',
        }}
      >
        <OnboardingLiveGraph graphVersion={graphVersion} />
      </div>

      <style>{`
        @media (max-width: 768px) {
          .ob-capture-layout {
            flex-direction: column;
          }
          .ob-capture-left {
            width: 100% !important;
            height: auto !important;
            flex: 0 0 auto;
            max-height: 52vh;
            overflow-y: auto;
            padding: clamp(16px, 2.5vh, 28px) clamp(20px, 5vw, 36px) !important;
          }
          .ob-capture-content {
            margin-top: clamp(20px, 4vh, 36px) !important;
          }
          .ob-capture-graph {
            flex: 1;
            min-height: 0;
          }
        }
        /* Short laptop / Windows scaled displays — less vertical zoom. */
        @media (max-height: 760px) and (min-width: 769px) {
          .ob-capture-left {
            height: 100dvh !important;
            padding-top: 16px !important;
            padding-bottom: 16px !important;
          }
          .ob-capture-content {
            margin-top: clamp(24px, 6vh, 56px) !important;
          }
        }
      `}</style>
    </div>
  )
}
