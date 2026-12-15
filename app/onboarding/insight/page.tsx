'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import NeuralBackground from '@/components/NeuralBackground'
import MiniThoughtGraph, {
  MiniThoughtGraphFade,
  type ThoughtEdge,
  type ThoughtNode,
} from '@/app/components/onboarding/MiniThoughtGraph'
import OnboardingClaimStory from '@/app/components/onboarding/OnboardingClaimStory'
import OnboardingWordmark from '@/app/components/onboarding/OnboardingWordmark'
import {
  claimInsightForAgents,
  firstSentence,
  formatClaimStory,
  formatDerivedClaimStory,
  relationshipLabel,
  sanitizeClaimInsight,
} from '@/lib/claims'
import {
  applyPillVioletHover,
  pillViolet,
  resetPillVioletHover,
} from '@/lib/ui/pill-button'

type PageState = 'loading' | 'ready'

type ConnectionState = {
  insight: string | null
  contradiction: boolean
  relationshipType: string | null
  nodeA: string
  nodeB: string
}

function buildMiniGraph(
  thoughts: string[],
  connection: ConnectionState
): { nodes: ThoughtNode[]; edges: ThoughtEdge[] } {
  const nodes = thoughts.map((content, index) => ({
    id: `t${index}`,
    content,
  }))

  const indexOf = (text: string) =>
    thoughts.findIndex(thought => thought.trim() === text.trim())

  const idxA = indexOf(connection.nodeA)
  const idxB = indexOf(connection.nodeB)
  const safeA = idxA >= 0 ? idxA : 0
  const safeB = idxB >= 0 ? idxB : Math.min(1, thoughts.length - 1)

  const edges: ThoughtEdge[] = []

  for (let i = 0; i < thoughts.length; i += 1) {
    for (let j = i + 1; j < thoughts.length; j += 1) {
      const isPrimary =
        (i === safeA && j === safeB) || (i === safeB && j === safeA)

      edges.push({
        source_id: `t${i}`,
        target_id: `t${j}`,
        insight: '',
        contradiction: isPrimary ? connection.contradiction : false,
        strength_score: isPrimary ? 0.85 : 0.45,
      })
    }
  }

  return { nodes, edges }
}

export default function OnboardingInsightPage() {
  const router = useRouter()
  const [pageState, setPageState] = useState<PageState>('loading')
  const [synthesis, setSynthesis] = useState('')
  const [insightSource, setInsightSource] = useState<'synthesis' | 'reframe'>(
    'synthesis'
  )
  const [connection, setConnection] = useState<ConnectionState | null>(null)
  const [contentVisible, setContentVisible] = useState(false)
  const [thoughts, setThoughts] = useState<string[]>([])
  const [isMobile, setIsMobile] = useState(false)
  const [showLoadingText, setShowLoadingText] = useState(false)
  const focusedRef = useRef(false)

  const miniGraph = useMemo(() => {
    if (!connection || thoughts.length < 2) return null
    return buildMiniGraph(thoughts, connection)
  }, [connection, thoughts])

  const claimStory = useMemo(() => {
    if (!connection) return null
    if (connection.insight) {
      return formatDerivedClaimStory({
        textA: connection.nodeA,
        textB: connection.nodeB,
        claim: connection.insight,
      })
    }
    if (connection.contradiction) {
      return formatClaimStory({
        textA: connection.nodeA,
        textB: connection.nodeB,
        contradiction: true,
      })
    }
    return {
      quoteA: firstSentence(connection.nodeA),
      quoteB: firstSentence(connection.nodeB),
      claim: null as string | null,
      wrongIf: null as string | null,
      relationLabel: relationshipLabel(connection.relationshipType),
    }
  }, [connection])

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768)
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [])

  useEffect(() => {
    const t = setTimeout(() => setShowLoadingText(true), 1000)
    return () => clearTimeout(t)
  }, [])

  useEffect(() => {
    const q1 = sessionStorage.getItem('ob_first_thought')
    const q2 = sessionStorage.getItem('ob_second_thought') ?? ''
    const q3 = sessionStorage.getItem('ob_third_thought') ?? ''

    if (!q1?.trim()) {
      router.push('/onboarding/welcome')
      return
    }

    const thoughtsArray: string[] = [q1.trim()]
    if (q2.trim()) thoughtsArray.push(q2.trim())
    if (q3.trim()) thoughtsArray.push(q3.trim())
    setThoughts(thoughtsArray)

    const thoughtA = q1.trim()
    const thoughtB = q2.trim() || q3.trim()

    async function resolveSynthesis() {
      const r1 = sessionStorage.getItem('ob_reframe') ?? ''
      const r2 = sessionStorage.getItem('ob_second_reframe') ?? ''
      const r3 = sessionStorage.getItem('ob_third_reframe') ?? ''

      const best =
        [r1, r2, r3]
          .filter(r => r.trim().length > 0)
          .sort((a, b) => b.length - a.length)[0] ?? ''

      if (best) {
        sessionStorage.setItem('ob_insight', best)
        setSynthesis(best)
        setInsightSource('reframe')
        return
      }

      console.error(
        '[onboarding/insight] No synthesis or reframe available for insight'
      )
      const fallback =
        'Something in your thinking is worth examining more closely.'
      sessionStorage.setItem('ob_insight', fallback)
      setSynthesis(fallback)
      setInsightSource('reframe')
    }

    async function loadInsight() {
      const [synthesisResult, connectionResult] = await Promise.allSettled([
        fetch('/api/onboarding/synthesise', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            thoughts: thoughtsArray.map(t => ({ content: t })),
          }),
        }),
        thoughtB
          ? fetch('/api/onboarding/connect', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ thoughtA, thoughtB }),
            })
          : Promise.resolve(null),
      ])

      let resolvedSynthesis = ''

      if (synthesisResult.status === 'fulfilled') {
        try {
          const data = (await synthesisResult.value.json()) as {
            synthesis?: string | null
          }
          if (data.synthesis) {
            sessionStorage.setItem('ob_insight', data.synthesis)
            resolvedSynthesis = data.synthesis
            setSynthesis(data.synthesis)
            setInsightSource('synthesis')
          } else {
            await resolveSynthesis()
            resolvedSynthesis = sessionStorage.getItem('ob_insight') ?? ''
          }
        } catch {
          await resolveSynthesis()
          resolvedSynthesis = sessionStorage.getItem('ob_insight') ?? ''
        }
      } else {
        await resolveSynthesis()
        resolvedSynthesis = sessionStorage.getItem('ob_insight') ?? ''
      }

      let connectionInsight: string | null = null
      let connectionContradiction = false
      let relationshipType: string | null = null

      if (
        connectionResult.status === 'fulfilled' &&
        connectionResult.value !== null
      ) {
        try {
          const data = (await connectionResult.value.json()) as {
            insight?: string | null
            contradiction?: boolean
            relationship_type?: string | null
          }
          connectionContradiction = Boolean(data.contradiction)
          relationshipType = data.relationship_type ?? null
          connectionInsight = claimInsightForAgents({
            insight: data.insight,
            contradiction: connectionContradiction,
            relationship_type: relationshipType,
          })
        } catch {
          // stay silent
        }
      }

      if (thoughtB) {
        setConnection({
          insight: connectionInsight,
          contradiction: connectionContradiction,
          relationshipType,
          nodeA: thoughtA,
          nodeB: thoughtB,
        })
        if (connectionInsight) {
          sessionStorage.setItem('ob_connection_insight', connectionInsight)
        }
        sessionStorage.setItem(
          'ob_connection_contradiction',
          String(connectionContradiction)
        )
      }

      setPageState('ready')
      setTimeout(() => setContentVisible(true), 400)
    }

    void loadInsight()
  }, [router])

  return (
    <div
      className="insight-shell"
      style={{
        position: 'fixed',
        inset: 0,
        background: '#080810',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <NeuralBackground variant="onboarding" focusedRef={focusedRef} />

      <header
        className="insight-header"
        style={{
          position: 'relative',
          zIndex: 10,
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          padding: 'clamp(16px, 2.5vh, 28px) clamp(20px, 4vw, 52px)',
          boxSizing: 'border-box',
        }}
      >
        <OnboardingWordmark idPrefix="ob-insight" />
      </header>

      {pageState === 'loading' ? (
        <div
          style={{
            position: 'relative',
            zIndex: 2,
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 16,
          }}
        >
          <div className="insight-spinner" />
          {showLoadingText ? (
            <p
              style={{
                margin: 0,
                fontFamily: 'Inter, sans-serif',
                fontSize: 13,
                color: '#475569',
                opacity: showLoadingText ? 1 : 0,
                transition: 'opacity 0.5s ease',
              }}
            >
              Aevron is reading across your thoughts...
            </p>
          ) : null}
        </div>
      ) : null}

      {pageState === 'ready' ? (
        <>
          <main
            className="insight-ready-layout"
            style={{
              position: 'relative',
              zIndex: 2,
              flex: 1,
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
              width: '100%',
              overflow: 'auto',
              boxSizing: 'border-box',
              opacity: contentVisible ? 1 : 0,
              transition: 'opacity 1s ease',
            }}
          >
            <aside
              className="insight-synthesis-panel"
              style={{
                position: 'relative',
                zIndex: 2,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: isMobile ? 'flex-start' : 'center',
                padding: isMobile
                  ? '8px 24px 16px'
                  : 'clamp(12px, 2vh, 24px) clamp(24px, 5vw, 72px) clamp(16px, 3vh, 32px)',
                boxSizing: 'border-box',
                minHeight: 0,
                flex: 1,
              }}
            >
              <div
                className="insight-synthesis-copy"
                style={{ maxWidth: 640 }}
              >
                <p
                  className="insight-synthesis-eyebrow"
                  style={{
                    margin: '0 0 clamp(12px, 2vh, 20px)',
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 11,
                    fontWeight: 500,
                    color: '#a78bfa',
                    letterSpacing: '0.14em',
                    textTransform: 'uppercase',
                  }}
                >
                  What follows
                </p>

                {claimStory ? (
                  <OnboardingClaimStory
                    quoteA={claimStory.quoteA}
                    quoteB={claimStory.quoteB}
                    claim={claimStory.claim}
                    quietLabel={
                      claimStory.claim
                        ? null
                        : connection?.contradiction
                          ? 'These two cannot both be true.'
                          : 'Aevron stayed quiet. These two do not yield a new thought yet.'
                    }
                  />
                ) : (
                  <p
                    className="insight-synthesis-hero"
                    style={{
                      margin: 0,
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 'clamp(22px, 2.6vw + 0.4vh, 36px)',
                      fontWeight: 300,
                      color: '#f0f0f8',
                      lineHeight: 1.35,
                      letterSpacing: '-0.03em',
                    }}
                  >
                    {sanitizeClaimInsight(synthesis, thoughts[0] ?? '', thoughts[1] ?? '', [], 60) ??
                      firstSentence(thoughts[0] ?? synthesis)}
                  </p>
                )}
              </div>
            </aside>

            {miniGraph ? (
              <div
                className="insight-graph-canvas"
                style={{
                  position: 'relative',
                  width: '100%',
                  flexShrink: 0,
                  minHeight: isMobile ? '22vh' : 180,
                  height: isMobile ? '22vh' : 200,
                  overflow: 'hidden',
                  opacity: contentVisible ? 1 : 0,
                  transition: 'opacity 1s ease 0.15s',
                }}
              >
                <p
                  style={{
                    position: 'absolute',
                    zIndex: 2,
                    left: 24,
                    top: 8,
                    margin: 0,
                    fontFamily: 'ui-monospace, Menlo, monospace',
                    fontSize: 10,
                    letterSpacing: '0.12em',
                    textTransform: 'uppercase',
                    color: 'rgba(167, 139, 250, 0.45)',
                  }}
                >
                  Map of these captures
                </p>
                <MiniThoughtGraph
                  nodes={miniGraph.nodes}
                  edges={miniGraph.edges}
                />
                <MiniThoughtGraphFade side="left" />
                <MiniThoughtGraphFade side="bottom" />
              </div>
            ) : null}
          </main>

          <footer
            className="insight-footer"
            style={{
              position: 'relative',
              zIndex: 10,
              flexShrink: 0,
              padding:
                'clamp(12px, 2vh, 20px) clamp(20px, 4vw, 52px) max(clamp(16px, 2.5vh, 28px), env(safe-area-inset-bottom, 0px))',
              boxSizing: 'border-box',
              opacity: contentVisible ? 1 : 0,
              transition: 'opacity 1s ease',
            }}
          >
            <button
              type="button"
              onClick={() => router.push('/onboarding/explore-choice')}
              style={{
                ...pillViolet,
                padding: '10px 24px',
                fontSize: 14,
              }}
              onMouseEnter={e => applyPillVioletHover(e.currentTarget)}
              onMouseLeave={e => resetPillVioletHover(e.currentTarget)}
            >
              Continue
            </button>
          </footer>
        </>
      ) : null}

      <style>{`
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
        .insight-spinner {
          width: 32px;
          height: 32px;
          border: 2px solid rgba(139,92,246,0.2);
          border-top: 2px solid #8b5cf6;
          border-radius: 50%;
          animation: spin 0.8s linear infinite;
        }
        @media (max-width: 768px) {
          .insight-ready-layout {
            display: flex !important;
            flex-direction: column !important;
          }
          .insight-synthesis-hero {
            font-size: clamp(20px, 5.5vw, 28px) !important;
          }
          .insight-graph-canvas {
            min-height: 28vh !important;
            max-height: 38vh;
          }
        }
        @media (max-height: 760px) {
          .insight-header {
            padding-top: 12px !important;
            padding-bottom: 8px !important;
          }
          .insight-synthesis-hero {
            font-size: clamp(18px, 2.2vw + 0.6vh, 28px) !important;
          }
          .insight-synthesis-eyebrow {
            margin-bottom: 10px !important;
          }
          .insight-footer {
            padding-top: 10px !important;
            padding-bottom: max(12px, env(safe-area-inset-bottom, 0px)) !important;
          }
        }
      `}</style>
    </div>
  )
}
