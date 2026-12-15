'use client'

import { useState } from 'react'
import { colors, accentAlpha } from '@/lib/design-tokens'
import { FONT, HERO_BANNER } from './constants'
import { useReducedMotion } from './useReducedMotion'
import Typewriter from './Typewriter'
import CtaButton from './CtaButton'
import SectionContainer from './SectionContainer'
import SectionReveal from './SectionReveal'

export default function Hero({ appEntryHref }: { appEntryHref: string }) {
  const reduced = useReducedMotion()
  // Sequence: 0 summary, 1 development, 2 timestamp.
  const [step, setStep] = useState(0)

  return (
    <section
      id="top"
      className="section"
      style={{
        minHeight: 'clamp(540px, 78vh, 860px)',
        display: 'flex',
      }}
    >
      <SectionContainer
        className="home-hero-grid"
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.1fr) minmax(280px, 0.9fr)',
          alignItems: 'center',
          gap: 'clamp(40px, 5vw, 72px)',
          width: '100%',
        }}
      >
        <SectionReveal style={{ minWidth: 0 }}>
          <p
            style={{
              fontFamily: FONT.mono,
              fontSize: 13,
              fontWeight: 500,
              letterSpacing: '0.22em',
              textTransform: 'uppercase',
              color: colors.accentLight,
              margin: '0 0 28px',
            }}
          >
            Cognitive Infrastructure
          </p>

          <h1
            style={{
              fontFamily: FONT.inter,
              fontWeight: 300,
              fontSize: 'clamp(38px, 4.8vw, 68px)',
              lineHeight: 1.06,
              letterSpacing: '-0.03em',
              color: colors.hero,
              margin: '0 0 28px',
            }}
          >
            When did you last{' '}
            <span
              style={{
                fontFamily: FONT.serif,
                fontWeight: 500,
                fontStyle: 'normal',
                color: colors.foreground,
              }}
            >
              finish
            </span>{' '}
            a thought?
          </h1>

          <p
            style={{
              fontFamily: FONT.inter,
              fontSize: 'clamp(17px, 1.5vw, 20px)',
              fontWeight: 400,
              lineHeight: 1.6,
              color: colors.foregroundMuted,
              margin: '0 0 40px',
              maxWidth: 520,
            }}
          >
            Not write it down. Not save it for later. See what follows from it — keep it or kill it.
          </p>

          <CtaButton size="lg" href={appEntryHref} />
        </SectionReveal>

        {/* Right: "since you were last here" banner, wired into the node field */}
        <SectionReveal
          delay={120}
          className="home-hero-banner"
          style={{
            position: 'relative',
            width: '100%',
            maxWidth: 400,
            justifySelf: 'start',
            marginTop: 'clamp(0px, 4vh, 40px)',
          }}
        >
          {/* Tether: a glowing node + thin edge that ties the card into the
              ambient field on its left, so it reads as part of the graph. */}
          <div
            aria-hidden
            className="home-banner-tether"
            style={{
              position: 'absolute',
              top: 30,
              right: '100%',
              width: 'clamp(20px, 2.5vw, 48px)',
              height: 1,
              background: `linear-gradient(90deg, transparent, ${accentAlpha(0.35)})`,
            }}
          >
            <span
              style={{
                position: 'absolute',
                left: -4,
                top: -3.5,
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: colors.accentLight,
                boxShadow: `0 0 12px ${accentAlpha(0.9)}`,
              }}
            />
          </div>
          <div
            style={{
              position: 'relative',
              background: 'rgba(139,92,246,0.06)',
              border: `1px solid ${accentAlpha(0.16)}`,
              borderRadius: 16,
              padding: '22px 24px 24px',
              backdropFilter: 'blur(16px)',
              WebkitBackdropFilter: 'blur(16px)',
              boxShadow: '0 24px 64px rgba(0,0,0,0.45)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: 'radial-gradient(ellipse at 100% 0%, rgba(167,139,250,0.12) 0%, transparent 60%)',
                pointerEvents: 'none',
              }}
            />
            <div style={{ position: 'relative' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  marginBottom: 18,
                }}
              >
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: colors.accentLight,
                    boxShadow: `0 0 10px ${accentAlpha(0.8)}`,
                  }}
                />
                <span
                  style={{
                    fontFamily: FONT.mono,
                    fontSize: 11,
                    fontWeight: 500,
                    letterSpacing: '0.18em',
                    textTransform: 'uppercase',
                    color: colors.accentMuted,
                  }}
                >
                  Since you were last here
                </span>
              </div>

              <p
                style={{
                  fontFamily: FONT.inter,
                  fontSize: 16,
                  lineHeight: 1.55,
                  color: colors.foreground,
                  margin: '0 0 14px',
                  minHeight: 24,
                }}
              >
                <Typewriter
                  text={HERO_BANNER.summary}
                  instant={reduced}
                  active={step >= 0}
                  startDelay={500}
                  speed={24}
                  onDone={() => setStep((s) => Math.max(s, 1))}
                />
              </p>

              <p
                style={{
                  fontFamily: FONT.inter,
                  fontSize: 15,
                  lineHeight: 1.6,
                  color: colors.foregroundMuted,
                  margin: 0,
                  minHeight: 24,
                  opacity: step >= 1 ? 1 : 0,
                  transition: 'opacity 300ms ease',
                }}
              >
                {step >= 1 && (
                  <Typewriter
                    text={HERO_BANNER.development}
                    instant={reduced}
                    active={step >= 1}
                    speed={18}
                    showCaret
                    onDone={() => setStep((s) => Math.max(s, 2))}
                  />
                )}
              </p>

              <div
                style={{
                  marginTop: 20,
                  paddingTop: 16,
                  borderTop: '1px solid rgba(255,255,255,0.07)',
                  opacity: step >= 2 ? 1 : 0,
                  transform: step >= 2 ? 'translateY(0)' : 'translateY(4px)',
                  transition: 'opacity 500ms ease, transform 500ms ease',
                }}
              >
                <span
                  style={{
                    fontFamily: FONT.mono,
                    fontSize: 12,
                    letterSpacing: '0.04em',
                    color: colors.foregroundSubtle,
                  }}
                >
                  {HERO_BANNER.timestamp}
                </span>
              </div>
            </div>
          </div>
        </SectionReveal>
      </SectionContainer>

      <style>{`
        @keyframes homeCaretBlink { 0%, 100% { opacity: 1; } 50% { opacity: 0; } }
        #top.section { align-items: center; }
        @media (max-width: 767px) {
          #top.section {
            padding-top: clamp(88px, 14vh, 120px);
            align-items: flex-start;
          }
        }
        @media (max-width: 880px) {
          .home-hero-grid { grid-template-columns: 1fr !important; }
          .home-hero-banner { justify-self: start !important; margin-top: 8px !important; max-width: 480px !important; }
          .home-banner-tether { display: none !important; }
        }
      `}</style>
    </section>
  )
}
