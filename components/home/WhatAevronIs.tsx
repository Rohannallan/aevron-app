'use client'

import { colors, accentAlpha } from '@/lib/design-tokens'
import {
  FONT,
  THEME_PALETTE,
  CAPABILITIES,
  WHAT_IS_DEFINITION_LEAD,
  WHAT_IS_DEFINITION_REST,
} from './constants'
import { useReducedMotion } from './useReducedMotion'
import { useInView } from './useInView'
import SectionReveal from './SectionReveal'
import SectionContainer from './SectionContainer'

/**
 * Content Block 1 — "what Aevron is". The definition sits left; the five
 * capabilities are a scroll-driven pipeline (a spine of nodes that light up
 * and connect as each line reveals), so it reads as the system working rather
 * than a feature list. No bullets, no arrows.
 */
function CapabilityRow({
  index,
  verb,
  rest,
  color,
}: {
  index: number
  verb: string
  rest: string
  color: string
}) {
  const reduced = useReducedMotion()
  const { ref, inView } = useInView<HTMLDivElement>({ threshold: 0.55 })
  const shown = inView || reduced

  return (
    <div
      ref={ref}
      style={{
        display: 'flex',
        gap: 'clamp(16px, 2.5vw, 28px)',
        alignItems: 'center',
        position: 'relative',
        minHeight: 'clamp(64px, 9vh, 92px)',
      }}
    >
      {/* Rail node + the connector segment that "draws" up to it */}
      <div style={{ position: 'relative', width: 30, alignSelf: 'stretch', flexShrink: 0 }}>
        {index > 0 && (
          <span
            aria-hidden
            style={{
              position: 'absolute',
              left: 14,
              top: 0,
              bottom: '50%',
              width: 2,
              background: `linear-gradient(${accentAlpha(0)}, ${color})`,
              transformOrigin: 'top',
              transform: shown ? 'scaleY(1)' : 'scaleY(0)',
              transition: reduced ? 'none' : 'transform 520ms cubic-bezier(0.16,1,0.3,1)',
            }}
          />
        )}
        <span
          aria-hidden
          style={{
            position: 'absolute',
            left: 6,
            top: 'calc(50% - 9px)',
            width: 18,
            height: 18,
            borderRadius: '50%',
            background: color,
            boxShadow: shown ? `0 0 18px ${color}` : 'none',
            transform: shown ? 'scale(1)' : 'scale(0.2)',
            opacity: shown ? 1 : 0.2,
            transition: reduced ? 'none' : 'transform 520ms cubic-bezier(0.16,1,0.3,1) 80ms, opacity 420ms ease 80ms, box-shadow 600ms ease',
          }}
        />
      </div>

      <p
        style={{
          margin: 0,
          fontFamily: FONT.inter,
          fontSize: 'clamp(18px, 2.2vw, 26px)',
          fontWeight: 300,
          lineHeight: 1.3,
          letterSpacing: '-0.01em',
          color: colors.foregroundMuted,
        }}
      >
        <span style={{ color: colors.hero, fontWeight: 500 }}>{verb}</span> {rest}
      </p>
    </div>
  )
}

export default function WhatAevronIs() {
  return (
    <section className="section">
      <SectionContainer
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.05fr) minmax(0, 0.95fr)',
          gap: 'clamp(36px, 4.5vw, 64px)',
          alignItems: 'start',
        }}
        className="home-what-grid"
      >
        <SectionReveal>
          <p
            style={{
              fontFamily: FONT.mono,
              fontSize: 13,
              fontWeight: 500,
              letterSpacing: '0.2em',
              textTransform: 'uppercase',
              color: colors.accentLight,
              margin: '0 0 22px',
            }}
          >
            What Aevron is
          </p>
          <p
            style={{
              margin: 0,
              fontFamily: FONT.inter,
              fontWeight: 300,
              fontSize: 'clamp(26px, 3.4vw, 42px)',
              lineHeight: 1.22,
              letterSpacing: '-0.02em',
              color: colors.hero,
            }}
          >
            <span style={{ fontFamily: FONT.serif, fontWeight: 500 }}>{WHAT_IS_DEFINITION_LEAD}</span>{' '}
            <span style={{ color: colors.foregroundMuted }}>{WHAT_IS_DEFINITION_REST}</span>
          </p>
        </SectionReveal>

        <SectionReveal delay={120} style={{ position: 'relative', width: '100%' }}>
          {/* Faint full-height spine behind the lit segments */}
          <span
            aria-hidden
            style={{
              position: 'absolute',
              left: 20,
              top: 'clamp(32px, 4.5vh, 46px)',
              bottom: 'clamp(32px, 4.5vh, 46px)',
              width: 2,
              background: 'rgba(255,255,255,0.07)',
            }}
          />
          {CAPABILITIES.map((c, i) => (
            <CapabilityRow
              key={c.verb}
              index={i}
              verb={c.verb}
              rest={c.rest}
              color={THEME_PALETTE[i % THEME_PALETTE.length]}
            />
          ))}
        </SectionReveal>
      </SectionContainer>

      <style>{`
        @media (max-width: 960px) {
          .home-what-grid { grid-template-columns: 1fr !important; }
        }
      `}</style>
    </section>
  )
}
