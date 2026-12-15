'use client'

import { colors, accentAlpha } from '@/lib/design-tokens'
import { FONT } from './constants'
import CtaButton from './CtaButton'
import { useReducedMotion } from './useReducedMotion'
import {
  useInView,
  revealStyle,
  SECTION_REVEAL_THRESHOLD,
  SECTION_REVEAL_ROOT_MARGIN,
} from './useInView'
import SectionContainer from './SectionContainer'

/** Closing call to action on the shared left spine. */
export default function ClosingCta({ appEntryHref }: { appEntryHref: string }) {
  const reduced = useReducedMotion()
  const { ref, inView } = useInView<HTMLDivElement>({
    threshold: SECTION_REVEAL_THRESHOLD,
    rootMargin: SECTION_REVEAL_ROOT_MARGIN,
  })

  return (
    <section id="use-cases" className="section">
      <SectionContainer>
        <div ref={ref} style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
          <h2
            style={{
              fontFamily: FONT.inter,
              fontWeight: 300,
              fontSize: 'clamp(36px, 6vw, 76px)',
              lineHeight: 1.08,
              letterSpacing: '-0.03em',
              color: colors.hero,
              margin: '0 0 40px',
              maxWidth: 720,
              ...revealStyle(inView, reduced),
            }}
          >
            Stop managing your notes.{' '}
            <br className="home-cta-break" />
            Start{' '}
            <span style={{ fontFamily: FONT.serif, fontWeight: 500, color: colors.foreground }}>
              thinking
            </span>
            .
          </h2>

          <div style={revealStyle(inView, reduced, 140)}>
            <CtaButton size="lg" href={appEntryHref} />
          </div>

          <p
            style={{
              fontFamily: FONT.mono,
              fontSize: 12,
              letterSpacing: '0.1em',
              color: colors.foregroundSubtle,
              marginTop: 28,
              ...revealStyle(inView, reduced, 240),
            }}
          >
            <span style={{ color: accentAlpha(0.8) }}>aevron.co</span> &nbsp;/&nbsp; cognitive
            infrastructure
          </p>
        </div>
      </SectionContainer>

      <style>{`
        @media (max-width: 620px) {
          .home-cta-break { display: none; }
        }
      `}</style>
    </section>
  )
}
