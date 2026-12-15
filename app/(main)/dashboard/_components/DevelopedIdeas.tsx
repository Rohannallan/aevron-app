'use client'

import { RelativeTime } from '@/components/ClientTime'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import DevelopedIdeaCard from './DevelopedIdeaCard'
import { sortDevelopedIdeas } from '@/lib/dashboard/score-developed-idea'
import type { IdeaData } from './types'

type Props = {
  ideas: IdeaData[]
  allIdeas: IdeaData[]
  feedbackActive: boolean
  /** Shown in TodaysHighlight — omit from carousel to avoid duplicate */
  excludeId?: string | null
}

export default function DevelopedIdeas({ ideas, allIdeas, feedbackActive, excludeId }: Props) {
  const rankedIdeas = useMemo(
    () => sortDevelopedIdeas(ideas).filter(i => i.id !== excludeId),
    [ideas, excludeId]
  )
  const [openConnectionsIdeaId, setOpenConnectionsIdeaId] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(false)

  const updateScrollState = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    setCanScrollLeft(el.scrollLeft > 0)
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 1)
  }, [])

  // Must run unconditionally — early return with fewer hooks caused React #310
  // when developed ideas went empty → populated on first dashboard load.
  useEffect(() => {
    if (ideas.length === 0) return
    const el = scrollRef.current
    if (!el) return
    updateScrollState()
    el.addEventListener('scroll', updateScrollState)
    window.addEventListener('resize', updateScrollState)
    return () => {
      el.removeEventListener('scroll', updateScrollState)
      window.removeEventListener('resize', updateScrollState)
    }
  }, [ideas, updateScrollState])

  if (ideas.length === 0) {
    return (
      <section>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 20,
        }}>
          <span style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: '0.1em',
            textTransform: 'uppercase',
            color: 'rgba(232, 232, 242, 0.6)',
          }}>
            Developed
          </span>
        </div>
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '40px 24px',
          textAlign: 'center',
          background: 'rgba(255,255,255,0.02)',
          border: '1px dashed rgba(255,255,255,0.08)',
          borderRadius: '14px',
          width: '100%',
        }}>
          <div style={{
            width: '40px',
            height: '40px',
            borderRadius: '50%',
            background: 'rgba(139,92,246,0.1)',
            border: '1px solid rgba(139,92,246,0.2)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: '16px',
            fontSize: '18px',
          }}>
            ◎
          </div>
          <p style={{
            fontSize: '14px',
            fontWeight: '500',
            color: 'rgba(232,232,242,0.7)',
            marginBottom: '8px',
          }}>
            Your Aevron is thinking
          </p>
          <p style={{
            fontSize: '12px',
            color: 'rgba(232,232,242,0.35)',
            maxWidth: '260px',
            lineHeight: '1.6',
          }}>
            Capture a few ideas and developments will appear here automatically.
          </p>
        </div>
      </section>
    )
  }

  const lastUpdatedDate =
    rankedIdeas[0]?.developments[0]?.generated_at ?? rankedIdeas[0]?.created_at ?? null

  const scrollBy = (direction: 'left' | 'right') => {
    scrollRef.current?.scrollBy({
      left: direction === 'left' ? -400 : 400,
      behavior: 'smooth',
    })
  }

  if (rankedIdeas.length === 0) return null

  return (
    <section>
      {/* Header */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 20,
      }}>
        <span style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 11,
          fontWeight: 700,
          letterSpacing: '0.1em',
          textTransform: 'uppercase',
          color: 'rgba(232, 232, 242, 0.6)',
        }}>
          Developed
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {lastUpdatedDate && (
            <span style={{
              fontFamily: 'JetBrains Mono, monospace',
              fontSize: 11,
              color: 'rgba(232, 232, 242, 0.5)',
            }}>
              Last updated{' '}
              <RelativeTime date={lastUpdatedDate} />
            </span>
          )}
          {(canScrollLeft || canScrollRight) && (
            <div className="developed-scroll-arrows" style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className={canScrollLeft ? 'btn-press' : undefined}
                onClick={() => scrollBy('left')}
                disabled={!canScrollLeft}
                style={{
                  padding: '4px 10px',
                  borderRadius: 20,
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  background: 'rgba(255, 255, 255, 0.04)',
                  cursor: canScrollLeft ? 'pointer' : 'not-allowed',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 11,
                  color: canScrollLeft ? '#cbd5e1' : '#475569',
                  opacity: canScrollLeft ? 1 : 0.5,
                }}
              >
                Prev
              </button>
              <button
                type="button"
                className={canScrollRight ? 'btn-press' : undefined}
                onClick={() => scrollBy('right')}
                disabled={!canScrollRight}
                style={{
                  padding: '4px 10px',
                  borderRadius: 20,
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  background: 'rgba(255, 255, 255, 0.04)',
                  cursor: canScrollRight ? 'pointer' : 'not-allowed',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 11,
                  color: canScrollRight ? '#cbd5e1' : '#475569',
                  opacity: canScrollRight ? 1 : 0.5,
                }}
              >
                Next
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Horizontal scroll row on desktop; vertical stack on mobile (see globals.css) */}
      <div
        ref={scrollRef}
        className="developed-scroll developed-scroll-row"
        style={{
          display: 'flex',
          gap: 16,
          overflowX: 'auto',
          paddingBottom: 8,
          scrollBehavior: 'smooth',
        }}
      >
        {rankedIdeas.slice(0, 8).map((idea, index) => (
          <DevelopedIdeaCard
            key={idea.id}
            idea={idea}
            allIdeas={allIdeas}
            feedbackActive={feedbackActive}
            walkthroughTarget={index === 0}
            isConnectionsOpen={openConnectionsIdeaId === idea.id}
            onToggleConnections={() => {
              setOpenConnectionsIdeaId(prev => (prev === idea.id ? null : idea.id))
            }}
            onCloseConnections={() => setOpenConnectionsIdeaId(null)}
          />
        ))}
      </div>
    </section>
  )
}
