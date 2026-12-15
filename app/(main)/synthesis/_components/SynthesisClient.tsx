'use client'

import { useEffect, useRef, useState, type RefObject } from 'react'
import { usePathname } from 'next/navigation'
import { motion, type ViewportOptions } from 'framer-motion'
import NeuralBackground from '@/components/NeuralBackground'
import { staggerContainer, staggerItem } from '@/lib/animation-config'
import { colors, glass, pageGradients, radii } from '@/lib/design-tokens'
import SynthesisSurpriseFeedback from './SynthesisSurpriseFeedback'

const CONTENT_MAX_WIDTH = 840

/** Scroll container is <main>, not the window — viewport must use that root. */
function scrollViewport(scrollRoot: RefObject<HTMLElement | null>): ViewportOptions {
  return {
    root: scrollRoot,
    once: false,
    margin: '-50px',
    amount: 0.15,
  }
}

const THEME_RGB: Record<string, string> = {
  philosophy: '139, 92, 246',
  technology: '245, 158, 11',
  sport: '13, 148, 136',
  business: '249, 115, 22',
  productivity: '236, 72, 153',
}

const DEFAULT_RGB = THEME_RGB.philosophy

type SynthesisRow = {
  id: string
  title: string
  hidden_thesis: string
  development_angle: string
  wrong_if: string | null
  cluster_idea_ids: string[]
  confidence_score: number
  created_at: string
  surprise_reaction: 'yes_new' | 'partially' | 'already_knew' | null
}

type IdeaRow = {
  id: string
  raw_content: string
  themes: string[] | null
}

type Props = {
  syntheses: SynthesisRow[]
  ideas: IdeaRow[]
}

function themeRgb(theme: string | undefined): string {
  const key = theme?.toLowerCase().trim() ?? ''
  return THEME_RGB[key] ?? DEFAULT_RGB
}

function dominantTheme(ideaIds: string[], ideaMap: Map<string, IdeaRow>): string {
  const counts = new Map<string, number>()
  for (const id of ideaIds) {
    const primary = ideaMap.get(id)?.themes?.[0]?.toLowerCase().trim()
    if (!primary) continue
    counts.set(primary, (counts.get(primary) ?? 0) + 1)
  }
  let best = 'philosophy'
  let max = 0
  for (const [theme, count] of counts) {
    if (count > max) {
      max = count
      best = theme
    }
  }
  return best
}

function firstSentence(text: string, max = 180): string {
  const trimmed = text.trim().replace(/\s+/g, ' ')
  if (!trimmed) return ''
  const match = trimmed.match(/^[^.?!]+[.?!]?/)
  const sentence = (match ? match[0] : trimmed).trim()
  if (sentence.length <= max) return sentence
  const slice = sentence.slice(0, max)
  const lastSpace = slice.lastIndexOf(' ')
  return `${lastSpace > max * 0.5 ? slice.slice(0, lastSpace) : slice}…`
}

const labelStyle: React.CSSProperties = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  fontSize: 11,
  letterSpacing: '0.12em',
  textTransform: 'uppercase',
}

function CopyIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="9" y="9" width="13" height="13" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  )
}

function CopyAngleButton({ developmentAngle }: { developmentAngle: string }) {
  const [copied, setCopied] = useState(false)

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(developmentAngle)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      /* clipboard unavailable */
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      style={{
        marginTop: 28,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 8,
        padding: '10px 16px',
        borderRadius: radii.md,
        ...glass.banner,
        color: colors.accentLight,
        fontFamily: 'Inter, sans-serif',
        fontSize: 13,
        cursor: 'pointer',
        transition: 'background 150ms, border-color 150ms',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.background = `rgba(${colors.accentRgb}, 0.1)`
        e.currentTarget.style.borderColor = `rgba(${colors.accentRgb}, 0.35)`
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.background = glass.banner.background as string
        e.currentTarget.style.borderColor = glass.banner.border as string
      }}
    >
      <CopyIcon />
      {copied ? 'Copied ✓' : 'Copy angle'}
    </button>
  )
}

function SynthesisSection({
  synthesis,
  index,
  ideaMap,
  scrollRoot,
}: {
  synthesis: SynthesisRow
  index: number
  ideaMap: Map<string, IdeaRow>
  scrollRoot: RefObject<HTMLElement | null>
}) {
  const viewport = scrollViewport(scrollRoot)
  const theme = dominantTheme(synthesis.cluster_idea_ids, ideaMap)
  const rgb = themeRgb(theme)
  const clusterIdeas = synthesis.cluster_idea_ids
    .map((id) => ideaMap.get(id))
    .filter((i): i is IdeaRow => Boolean(i))

  return (
    <motion.section
      className="synthesis-section"
      data-walkthrough={index === 0 ? 'synthesis-pattern' : undefined}
      variants={staggerContainer()}
      initial="hidden"
      whileInView="visible"
      viewport={viewport}
      style={{
        position: 'relative',
        padding: '36px 40px 44px',
        overflow: 'hidden',
        borderTop: `1px solid ${colors.border}`,
      }}
    >
      <motion.div
        style={{
          position: 'relative',
          zIndex: 1,
          maxWidth: CONTENT_MAX_WIDTH,
          padding: '28px 32px',
          borderRadius: radii.sheet,
          ...glass.panel,
        }}
      >
        <motion.h2
          variants={staggerItem()}
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 28,
            fontWeight: 700,
            color: colors.foreground,
            margin: '0 0 20px',
            lineHeight: 1.25,
          }}
        >
          {synthesis.title}
        </motion.h2>

        <motion.div
          variants={staggerItem()}
          style={{
            position: 'relative',
            borderLeft: `2px solid rgba(${colors.accentRgb}, 0.35)`,
            paddingLeft: 20,
            marginBottom: 20,
          }}
        >
          <div
            className="synthesis-orb-wrap"
            aria-hidden
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: '50%',
              transform: 'translateY(-50%)',
              display: 'flex',
              justifyContent: 'center',
              pointerEvents: 'none',
              zIndex: 0,
            }}
          >
            <div
              className="synthesis-orb"
              style={{
                width: 580,
                height: 580,
                borderRadius: '50%',
                background: `radial-gradient(circle, rgba(${rgb}, 0.07) 0%, transparent 68%)`,
                animation: `breathe 6s ease-in-out infinite alternate`,
                animationDelay: `${index * 2}s`,
              }}
            />
          </div>
          <div
            style={{
              ...labelStyle,
              color: `rgba(${colors.accentRgb}, 0.45)`,
              marginBottom: 10,
              position: 'relative',
              zIndex: 1,
            }}
          >
            What follows
          </div>
          <p
            style={{
              position: 'relative',
              zIndex: 1,
              fontFamily: 'Inter, sans-serif',
              fontSize: 17,
              lineHeight: 1.7,
              color: colors.foregroundMuted,
              margin: 0,
            }}
          >
            {synthesis.hidden_thesis}
          </p>
        </motion.div>

        {synthesis.wrong_if?.trim() && (
          <motion.div variants={staggerItem()} style={{ marginBottom: 20 }}>
            <div style={{ ...labelStyle, color: colors.foregroundSubtle, marginBottom: 10 }}>
              Would be wrong if
            </div>
            <p
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 14,
                lineHeight: 1.7,
                color: colors.foregroundMuted,
                margin: 0,
              }}
            >
              {synthesis.wrong_if.trim()}
            </p>
          </motion.div>
        )}

        <motion.div variants={staggerItem()} style={{ marginBottom: 20 }}>
          <div style={{ ...labelStyle, color: colors.foregroundSubtle, marginBottom: 10 }}>The angle only you can take</div>
          <p
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 14,
              fontStyle: 'italic',
              lineHeight: 1.7,
              color: colors.foregroundMuted,
              margin: 0,
            }}
          >
            {synthesis.development_angle}
          </p>
        </motion.div>

        <motion.div variants={staggerItem()} data-walkthrough={index === 0 ? 'synthesis-feedback' : undefined}>
          <SynthesisSurpriseFeedback
            synthesisId={synthesis.id}
            surpriseReaction={synthesis.surprise_reaction ?? null}
            claim={synthesis.hidden_thesis}
            ideaIds={synthesis.cluster_idea_ids}
          />
        </motion.div>

        <motion.div variants={staggerItem()}>
          <div style={{ ...labelStyle, color: colors.foregroundSubtle, marginBottom: 10 }}>Stands on</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {clusterIdeas.map((idea) => (
              <p
                key={idea.id}
                style={{
                  margin: 0,
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 14,
                  lineHeight: 1.6,
                  color: colors.foregroundMuted,
                }}
              >
                “{firstSentence(idea.raw_content)}”
              </p>
            ))}
          </div>
        </motion.div>

        <motion.div variants={staggerItem()}>
          <CopyAngleButton developmentAngle={synthesis.development_angle} />
        </motion.div>
      </motion.div>
    </motion.section>
  )
}

export default function SynthesisClient({ syntheses, ideas }: Props) {
  const pathname = usePathname()
  const scrollRef = useRef<HTMLElement>(null)
  const ideaMap = new Map(ideas.map((i) => [i.id, i]))
  const count = syntheses.length
  const patternLabel = count === 1 ? '1 pattern found' : `${count} patterns found`
  const heroViewport = scrollViewport(scrollRef)

  useEffect(() => {
    scrollRef.current?.scrollTo(0, 0)
  }, [pathname])

  return (
    <div style={{ width: '100%', minHeight: '100vh', background: pageGradients.synthesis }}>
      {/* Fixed neural layer — login-style, toned down; does not scroll through top bar */}
      <div
        className="synthesis-neural-layer"
        aria-hidden
        style={{
          position: 'fixed',
          top: 57,
          left: 220,
          right: 0,
          bottom: 0,
          zIndex: 0,
          pointerEvents: 'none',
          overflow: 'hidden',
        }}
      >
        <div style={{ position: 'absolute', inset: 0, background: pageGradients.synthesisNeural }} />
        <NeuralBackground variant="synthesis" />
      </div>


      <main
        ref={scrollRef}
        className="synthesis-main purple-scroll"
        style={{
          position: 'relative',
          minHeight: '100vh',
          overflowY: 'auto',
          zIndex: 1,
        }}
      >
        <motion.div key={pathname} style={{ position: 'relative', zIndex: 1 }}>
          {count === 0 ? (
            <div
              data-walkthrough="synthesis-hero"
              style={{
                minHeight: 'calc(100vh - 57px)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '40px',
                textAlign: 'center',
              }}
            >
              <p
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 18,
                  color: colors.foregroundMuted,
                  margin: '0 0 12px',
                }}
              >
                Your brain is still finding patterns.
              </p>
              <p
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 14,
                  color: colors.foregroundSubtle,
                  margin: 0,
                  maxWidth: 360,
                  lineHeight: 1.6,
                }}
              >
                Synthesis happens automatically as your ideas grow. Come back soon.
              </p>
            </div>
          ) : (
            <>
              <motion.section
                className="synthesis-hero"
                data-walkthrough="synthesis-hero"
                variants={staggerContainer(0.06, 0.02)}
                initial="hidden"
                whileInView="visible"
                viewport={heroViewport}
                style={{
                  position: 'relative',
                  padding: '28px 40px 32px',
                  maxWidth: CONTENT_MAX_WIDTH,
                }}
              >
                <motion.div variants={staggerItem()} style={{ ...labelStyle, letterSpacing: '0.14em', color: `rgba(${colors.accentRgb}, 0.55)`, marginBottom: 12 }}>
                  Synthesis
                </motion.div>
                <motion.h1
                  variants={staggerItem()}
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 32,
                    fontWeight: 700,
                    color: colors.foreground,
                    margin: '0 0 12px',
                    lineHeight: 1.15,
                  }}
                >
                  What your thoughts are building toward
                </motion.h1>
                <motion.p
                  variants={staggerItem()}
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 15,
                    lineHeight: 1.65,
                    color: colors.foregroundMuted,
                    margin: '0 0 16px',
                  }}
                >
                  Aevron names thoughts that follow from more than one of your captures — not written by you. Keep them or kill them.
                </motion.p>
                <motion.p
                  variants={staggerItem()}
                  style={{
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    fontSize: 11,
                    color: colors.foregroundSubtle,
                    margin: 0,
                  }}
                >
                  {patternLabel}
                </motion.p>
              </motion.section>

              {syntheses.map((synthesis, index) => (
                <SynthesisSection
                  key={synthesis.id}
                  synthesis={synthesis}
                  index={index}
                  ideaMap={ideaMap}
                  scrollRoot={scrollRef}
                />
              ))}
            </>
          )}
        </motion.div>
      </main>

      <style>{`
        * { box-sizing: border-box; }
        @keyframes breathe {
          0% { transform: scale(1); opacity: 0.6; }
          100% { transform: scale(1.06); opacity: 1; }
        }
        @media (max-width: 767px) {
          .synthesis-main {
            margin-left: 0 !important;
            width: 100% !important;
          }
          .synthesis-neural-layer {
            left: 0 !important;
          }
          .synthesis-hero,
          .synthesis-section {
            padding-left: 24px !important;
            padding-right: 24px !important;
          }
          .synthesis-orb {
            width: 360px !important;
            height: 360px !important;
          }
        }
      `}</style>
    </div>
  )
}
