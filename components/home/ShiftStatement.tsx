'use client'

import { colors } from '@/lib/design-tokens'
import { FONT, SECTION_EYEBROW_STYLE } from './constants'
import { useReducedMotion } from './useReducedMotion'
import { useInView, revealStyle, SECTION_REVEAL_THRESHOLD, SECTION_REVEAL_ROOT_MARGIN } from './useInView'
import SectionContainer from './SectionContainer'

/** Anthropic-style standalone statement on the shared left spine. */
export default function ShiftStatement() {
  const reduced = useReducedMotion()
  const { ref, inView } = useInView<HTMLDivElement>({
    threshold: SECTION_REVEAL_THRESHOLD,
    rootMargin: SECTION_REVEAL_ROOT_MARGIN,
  })

  return (
    <section id="why-aevron" className="section">
      <SectionContainer>
        <div ref={ref} style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
          <p
            style={{
              ...SECTION_EYEBROW_STYLE,
              margin: '0 0 20px',
              ...revealStyle(inView, reduced),
            }}
          >
            Why Aevron
          </p>
          <p
            style={{
              fontFamily: FONT.inter,
              fontWeight: 400,
              fontSize: 'clamp(16px, 1.45vw, 18px)',
              lineHeight: 1.65,
              color: colors.foregroundMuted,
              margin: '0 0 28px',
              maxWidth: 560,
              ...revealStyle(inView, reduced),
            }}
          >
            Every other tool waits for you to open it and do the work. Aevron works
            in the background while you are away, then shows you a thought to keep or kill.
          </p>
          <p
            style={{
              fontFamily: FONT.serif,
              fontWeight: 500,
              fontStyle: 'normal',
              fontSize: 'clamp(48px, 9vw, 120px)',
              lineHeight: 1,
              letterSpacing: '-0.03em',
              color: colors.hero,
              margin: 0,
              ...revealStyle(inView, reduced, 160),
            }}
          >
            Aevron doesn&apos;t wait.
          </p>
        </div>
      </SectionContainer>
    </section>
  )
}
