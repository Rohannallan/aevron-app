'use client'

import { colors } from '@/lib/design-tokens'
import { FONT } from './constants'
import { useReducedMotion } from './useReducedMotion'
import { useInView, revealStyle, SECTION_REVEAL_THRESHOLD, SECTION_REVEAL_ROOT_MARGIN } from './useInView'
import SectionContainer from './SectionContainer'

/** Quiet trust statement — lands after the six-dimension ask. */
export default function TrustSection() {
  const reduced = useReducedMotion()
  const { ref, inView } = useInView<HTMLDivElement>({
    threshold: SECTION_REVEAL_THRESHOLD,
    rootMargin: SECTION_REVEAL_ROOT_MARGIN,
  })

  return (
    <section className="section home-trust-section">
      <SectionContainer>
        <div ref={ref} style={{ maxWidth: 560 }}>
          <p
            style={{
              fontFamily: FONT.mono,
              fontSize: 13,
              fontWeight: 500,
              letterSpacing: '0.2em',
              textTransform: 'uppercase',
              color: colors.accentLight,
              margin: '0 0 20px',
              ...revealStyle(inView, reduced),
            }}
          >
            Privacy
          </p>
          <h2
            style={{
              margin: '0 0 20px',
              fontFamily: FONT.serif,
              fontWeight: 500,
              fontSize: 'clamp(26px, 3.2vw, 40px)',
              lineHeight: 1.15,
              letterSpacing: '-0.02em',
              color: colors.hero,
              ...revealStyle(inView, reduced, 80),
            }}
          >
            This stays yours.
          </h2>
          <p
            style={{
              margin: 0,
              fontFamily: FONT.inter,
              fontWeight: 400,
              fontSize: 'clamp(16px, 1.45vw, 18px)',
              lineHeight: 1.65,
              color: colors.foregroundMuted,
              ...revealStyle(inView, reduced, 140),
            }}
          >
            What you capture is not read, sold, or shared with advertisers or other users. The
            model Aevron builds of how you think exists only to be shown back to you. Export
            everything it&apos;s built, any time.
          </p>
        </div>
      </SectionContainer>

      <style>{`
        .home-trust-section {
          padding-top: clamp(24px, 3vw, 40px);
          padding-bottom: clamp(24px, 3vw, 40px);
        }
      `}</style>
    </section>
  )
}
