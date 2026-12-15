'use client'

import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { glass } from '@/lib/design-tokens'

interface Contradiction {
  id: string
  raw_content: string
}

interface LatestDevelopment {
  ideaId: string
  ideaContent: string
  angles: string[]
  questions: string[]
  preview?: string | null
}

interface Props {
  displayName?: string | null
  developedCount: number
  connectionsFound: number
  contradictions: Contradiction[]
  latestDevelopment: LatestDevelopment | null
  onOpenLatestIdea?: (ideaId: string) => void
}

function truncate(text: string, max: number) {
  return text.length <= max ? text : text.slice(0, max) + '...'
}

const expandAnimation = {
  initial: { height: 0, opacity: 0 },
  animate: { height: 'auto', opacity: 1 },
  exit: { height: 0, opacity: 0 },
  transition: {
    height: { type: 'spring' as const, stiffness: 320, damping: 30, mass: 0.75 },
    opacity: { duration: 0.15, ease: 'easeOut' as const },
  },
}

function CountUp({
  target,
  duration = 1200,
}: {
  target: number
  duration?: number
}) {
  const [current, setCurrent] = useState(0)
  const startTime = useRef<number | null>(null)
  const frameRef = useRef<number | null>(null)

  useEffect(() => {
    setCurrent(0)
    startTime.current = null

    if (target === 0) return

    const animate = (timestamp: number) => {
      if (!startTime.current) startTime.current = timestamp
      const elapsed = timestamp - startTime.current
      const progress = Math.min(elapsed / duration, 1)
      const eased = 1 - Math.pow(1 - progress, 3)
      setCurrent(Math.floor(eased * target))

      if (progress < 1) {
        frameRef.current = requestAnimationFrame(animate)
      } else {
        setCurrent(target)
      }
    }

    frameRef.current = requestAnimationFrame(animate)
    return () => {
      if (frameRef.current) cancelAnimationFrame(frameRef.current)
    }
  }, [target, duration])

  return <span>{current}</span>
}

export default function BrainActivityBanner({
  displayName,
  developedCount,
  connectionsFound,
  contradictions,
  latestDevelopment,
  onOpenLatestIdea,
}: Props) {
  const [expanded, setExpanded] = useState(false)
  const hasExpandableDetail =
    !!latestDevelopment &&
    (latestDevelopment.angles.length > 0 ||
      latestDevelopment.questions.length > 0 ||
      !!latestDevelopment.preview)

  if (developedCount === 0 && connectionsFound === 0) return null

  return (
    <motion.div className="brain-banner" style={{
      fontFamily: 'Inter, sans-serif',
      ...glass.banner,
      borderRadius: 12,
      padding: '16px 20px',
      display: 'flex',
      flexDirection: 'column',
      gap: 10,
    }}>
      <p style={{
        margin: 0,
        fontSize: 10,
        fontWeight: 600,
        letterSpacing: '2px',
        textTransform: 'uppercase',
        color: 'rgba(139, 92, 246, 0.8)',
      }}>
        {displayName
          ? `Since you were last here, ${displayName}`
          : 'Since you were last here'}
      </p>

      <p style={{ margin: 0, fontSize: 13, color: 'rgba(232, 232, 242, 0.7)', lineHeight: 1.5 }}>
        Your Aevron worked on{' '}
        <span style={{ color: '#a78bfa' }}>
          <CountUp target={developedCount} /> {developedCount === 1 ? 'idea' : 'ideas'}
        </span>
        {' · '}
        <span style={{ color: '#a78bfa' }}>
          <CountUp target={connectionsFound} /> {connectionsFound === 1 ? 'link' : 'links'} on the map
        </span>
      </p>

      {contradictions.length > 0 && (
        <p style={{ margin: 0, fontSize: 12, color: 'rgba(232, 232, 242, 0.85)', lineHeight: 1.5 }}>
          A typed contradiction on your map:{' '}
          <em>'{truncate(contradictions[0].raw_content, 80)}'</em>
        </p>
      )}

      {latestDevelopment && (
        <div>
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 6,
              width: '100%',
            }}
          >
            {hasExpandableDetail && (
              <button
                type="button"
                className="btn-press"
                onClick={() => setExpanded(e => !e)}
                aria-expanded={expanded}
                aria-label={expanded ? 'Collapse latest output' : 'Expand latest output'}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  padding: '2px 0 0',
                  fontSize: 10,
                  lineHeight: 1.5,
                  color: 'rgba(232, 232, 242, 0.6)',
                  fontFamily: 'Inter, sans-serif',
                  flexShrink: 0,
                }}
              >
                {expanded ? '▾' : '▸'}
              </button>
            )}
            <button
              type="button"
              className="btn-press"
              onClick={() => onOpenLatestIdea?.(latestDevelopment.ideaId)}
              style={{
                background: 'none',
                border: 'none',
                cursor: onOpenLatestIdea ? 'pointer' : 'default',
                padding: 0,
                fontSize: 12,
                lineHeight: 1.5,
                color: 'rgba(232, 232, 242, 0.7)',
                display: 'block',
                fontFamily: 'Inter, sans-serif',
                textAlign: 'left',
                flex: 1,
              }}
              onMouseEnter={e => {
                if (onOpenLatestIdea) e.currentTarget.style.color = '#a78bfa'
              }}
              onMouseLeave={e => {
                if (onOpenLatestIdea) e.currentTarget.style.color = 'rgba(232, 232, 242, 0.7)'
              }}
            >
              Latest output:{' '}
              <em>{`'${truncate(latestDevelopment.ideaContent, 60)}'`}</em>
            </button>
          </div>

          <AnimatePresence>
          {expanded && (
            <motion.div
              key="brain-banner-expand"
              {...expandAnimation}
              style={{
                overflow: 'hidden',
                marginTop: 12,
                paddingTop: 12,
                borderTop: '1px solid rgba(255, 255, 255, 0.05)',
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
              }}
            >
              {latestDevelopment.preview && latestDevelopment.angles.length === 0 && (
                <p style={{
                  margin: 0,
                  fontSize: 12,
                  color: 'rgba(232, 232, 242, 0.7)',
                  lineHeight: 1.6,
                  fontStyle: 'italic',
                }}>
                  {latestDevelopment.preview}
                </p>
              )}

              {latestDevelopment.angles.length > 0 && (
                <div>
                  <p style={{
                    margin: '0 0 6px',
                    fontSize: 11,
                    fontWeight: 600,
                    color: 'rgba(232, 232, 242, 0.6)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.07em',
                  }}>
                    Angles to explore
                  </p>
                  <ul style={{ margin: 0, paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 5 }}>
                    {latestDevelopment.angles.map((angle, i) => (
                      <li key={i} style={{ fontSize: 12, color: 'rgba(232, 232, 242, 0.7)', lineHeight: 1.6 }}>
                        {angle}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {latestDevelopment.questions.length > 0 && (
                <div>
                  <p style={{
                    margin: '0 0 6px',
                    fontSize: 11,
                    fontWeight: 600,
                    color: 'rgba(232, 232, 242, 0.6)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.07em',
                  }}>
                    Questions to explore
                  </p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {latestDevelopment.questions.map((q, i) => (
                      <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                        <span style={{
                          fontFamily: 'JetBrains Mono, monospace',
                          fontSize: 11,
                          color: '#8b5cf6',
                          flexShrink: 0,
                          paddingTop: 1,
                        }}>
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        <p style={{ fontSize: 12, color: 'rgba(232, 232, 242, 0.7)', lineHeight: 1.6, margin: 0 }}>
                          {q}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </motion.div>
          )}
          </AnimatePresence>
        </div>
      )}
    </motion.div>
  )
}
