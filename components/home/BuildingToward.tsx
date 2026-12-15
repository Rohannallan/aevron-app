'use client'

import { colors, accentAlpha } from '@/lib/design-tokens'
import { FONT, BUILDING_TOWARD_LEAD } from './constants'
import { useReducedMotion } from './useReducedMotion'
import { useInView, revealStyle, SECTION_REVEAL_THRESHOLD, SECTION_REVEAL_ROOT_MARGIN } from './useInView'
import SectionContainer from './SectionContainer'
import BuildingTowardNeuralMap from './BuildingTowardNeuralMap'
import BuildingTowardMobileList from './BuildingTowardMobileList'

function BuildingTowardHero({ inView, reduced }: { inView: boolean; reduced: boolean }) {
  return (
    <div className="home-building-hero" style={{ ...revealStyle(inView, reduced) }}>
      <p
        className="home-building-hero-eyebrow"
        style={{
          fontFamily: FONT.mono,
          fontSize: 13,
          fontWeight: 500,
          letterSpacing: '0.2em',
          textTransform: 'uppercase',
          color: colors.accentLight,
          margin: '0 0 24px',
        }}
      >
        What it is building toward
      </p>
      <p
        className="home-building-hero-headline"
        style={{
          margin: 0,
          fontFamily: FONT.serif,
          fontWeight: 500,
          fontSize: 'clamp(32px, 5vw, 56px)',
          lineHeight: 1.12,
          letterSpacing: '-0.02em',
          color: colors.hero,
        }}
      >
        {BUILDING_TOWARD_LEAD}
      </p>
      <a
        href="#why-aevron"
        className="home-compound-link home-building-hero-cta"
        style={{
          display: 'inline-block',
          marginTop: 'clamp(28px, 4vh, 40px)',
          fontFamily: FONT.inter,
          fontSize: 16,
          fontWeight: 500,
          color: colors.accentLight,
          textDecoration: 'none',
          paddingBottom: 3,
          borderBottom: `1px solid ${accentAlpha(0.4)}`,
        }}
      >
        See why this compounds
      </a>
    </div>
  )
}

/**
 * Content Block 2 — "what it is building toward". Desktop: orbital neural brain
 * with click-to-focus. Mobile: vertical accordion list (no canvas).
 */
export default function BuildingToward() {
  const reduced = useReducedMotion()
  const { ref, inView } = useInView<HTMLElement>({
    threshold: SECTION_REVEAL_THRESHOLD,
    rootMargin: SECTION_REVEAL_ROOT_MARGIN,
  })
  const shown = inView || reduced

  return (
    <section ref={ref} className="section home-building-section">
      <div className="home-building-desktop">
        <div className="home-building-stage">
          <BuildingTowardNeuralMap active={shown} />

          <SectionContainer className="home-building-hero-wrap">
            <BuildingTowardHero inView={inView} reduced={reduced} />
          </SectionContainer>
        </div>
      </div>

      <div className="home-building-mobile">
        <SectionContainer>
          <BuildingTowardHero inView={inView} reduced={reduced} />
          <BuildingTowardMobileList />
        </SectionContainer>
      </div>

      <style>{`
        .home-building-section {
          position: relative;
          padding-top: clamp(36px, 4.5vw, 60px);
          padding-bottom: clamp(36px, 4.5vw, 60px);
        }
        .home-building-mobile {
          display: none;
        }
        .home-building-stage {
          position: relative;
          margin-inline: calc(50% - 50vw);
          width: 100vw;
          min-height: min(104vh, 1060px);
          display: flex;
          align-items: center;
          justify-content: center;
          overflow: visible;
          isolation: isolate;
        }
        .home-building-hero-wrap {
          position: relative;
          z-index: 2;
          width: 100%;
          pointer-events: none;
        }
        .home-building-hero {
          position: relative;
          z-index: 2;
          max-width: min(720px, 88vw);
          margin: 0 auto;
          padding-top: clamp(0px, 2vh, 24px);
          text-align: center;
          pointer-events: auto;
        }
        .home-building-mobile .home-building-hero {
          max-width: none;
          padding-top: 0;
        }
        .home-compound-link:hover {
          color: ${colors.accentMuted};
          border-bottom-color: ${accentAlpha(0.8)};
        }
        .home-building-mobile-list {
          list-style: none;
          margin: clamp(32px, 5vh, 48px) 0 0;
          padding: 0;
        }
        .home-building-mobile-list__item {
          border-top: 1px solid rgba(255, 255, 255, 0.08);
        }
        .home-building-mobile-list__item:last-child {
          border-bottom: 1px solid rgba(255, 255, 255, 0.08);
        }
        .home-building-mobile-list__trigger {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          width: 100%;
          min-height: 44px;
          padding: 12px 0;
          border: none;
          background: transparent;
          cursor: pointer;
          text-align: left;
        }
        .home-building-mobile-list__label {
          font-family: ${FONT.mono};
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: ${colors.accentLight};
          text-shadow:
            0 0 4px rgba(196, 181, 253, 0.55),
            0 0 8px rgba(139, 92, 246, 0.35);
        }
        .home-building-mobile-list__chevron {
          flex-shrink: 0;
          font-family: ${FONT.inter};
          font-size: 14px;
          line-height: 1;
          color: ${colors.foregroundMuted};
        }
        .home-building-mobile-list__explanation {
          margin: 0 0 14px;
          padding: 0 0 2px;
          font-family: ${FONT.inter};
          font-size: 12.5px;
          line-height: 1.55;
          color: ${colors.body};
        }
        @media (max-width: 767px) {
          .home-building-desktop {
            display: none;
          }
          .home-building-mobile {
            display: block;
          }
        }
        @media (max-width: 640px) {
          .home-building-stage {
            min-height: min(90vh, 800px);
          }
          .home-building-hero {
            padding-top: 0;
          }
        }
      `}</style>
    </section>
  )
}
