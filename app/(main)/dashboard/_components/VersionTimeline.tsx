'use client'

import { FormattedDate } from '@/components/ClientTime'
import { motion } from 'framer-motion'
import type { Development } from './types'

type Props = {
  developments: Development[]
  activeDevelopmentId: string | null
  onSelectVersion: (developmentId: string) => void
}

function formatScore(score: number | null): string {
  return score != null ? score.toFixed(2) : '—'
}

function versionKind(
  dev: Development,
  previous: Development | null
): 'first' | 'maturity' | 'angle_rejection' | 'redeveloped' {
  if (dev.version_number === 1) return 'first'
  if (dev.triggered_by === 'angle_rejection') return 'angle_rejection'
  const prevScore = previous?.triggered_score ?? null
  const score = dev.triggered_score
  if (
    prevScore != null &&
    score != null &&
    score - prevScore >= 0.15
  ) {
    return 'maturity'
  }
  return 'redeveloped'
}

function versionLabel(
  dev: Development,
  previous: Development | null
): string {
  const score = formatScore(dev.triggered_score)
  const kind = versionKind(dev, previous)
  if (kind === 'first') return `first development · ${score}`
  if (kind === 'angle_rejection') return 'angle replaced'
  if (kind === 'maturity') {
    const prev = formatScore(previous?.triggered_score ?? null)
    return `maturity ↑ ${prev} → ${score}`
  }
  return `redeveloped · ${score}`
}

export default function VersionTimeline({
  developments,
  activeDevelopmentId,
  onSelectVersion,
}: Props) {
  const chronological = [...developments].sort((a, b) => a.version_number - b.version_number)
  const activeIdx = chronological.findIndex(d => d.id === activeDevelopmentId)

  return (
    <motion.div
      style={{
        marginTop: 10,
        paddingTop: 10,
        borderTop: '1px solid rgba(139, 92, 246, 0.08)',
        overflowX: 'auto',
        maxWidth: '100%',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: 8,
          minWidth: 'min-content',
        }}
      >
        {chronological.map((dev, i) => {
          const previous = i > 0 ? chronological[i - 1]! : null
          const isActive = dev.id === activeDevelopmentId
          const segmentActive = i > 0 && i <= activeIdx
          const subtitle = versionLabel(dev, previous)

          return (
            <div
              key={dev.id}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                flex: '0 0 auto',
                minWidth: 0,
              }}
            >
              {i > 0 && (
                <motion.div
                  animate={{
                    background: segmentActive
                      ? 'linear-gradient(90deg, rgba(139,92,246,0.35), rgba(139,92,246,0.6))'
                      : 'rgba(255,255,255,0.08)',
                  }}
                  style={{
                    width: 40,
                    height: 2,
                    marginTop: 14,
                    marginLeft: 4,
                    marginRight: 4,
                    borderRadius: 1,
                    flexShrink: 0,
                  }}
                />
              )}

              <button
                type="button"
                className="btn-press"
                onClick={() => {
                  if (!isActive) onSelectVersion(dev.id)
                }}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 3,
                  background: 'none',
                  border: 'none',
                  padding: '0 4px 4px',
                  cursor: isActive ? 'default' : 'pointer',
                  flexShrink: 0,
                  width: 88,
                }}
              >
                <motion.div
                  animate={{
                    width: isActive ? 28 : 20,
                    height: isActive ? 28 : 20,
                  }}
                  transition={{ type: 'spring', stiffness: 400, damping: 28 }}
                  style={{
                    borderRadius: '50%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: isActive ? 'rgba(139, 92, 246, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                    border: '2px solid',
                    borderColor: isActive ? '#8b5cf6' : 'rgba(148, 163, 184, 0.35)',
                    boxShadow: isActive
                      ? '0 0 20px rgba(139, 92, 246, 0.55), 0 0 40px rgba(139, 92, 246, 0.2)'
                      : 'none',
                  }}
                >
                  <span
                    style={{
                      fontFamily: 'JetBrains Mono, monospace',
                      fontSize: isActive ? 10 : 8,
                      fontWeight: 600,
                      color: isActive ? '#c4b5fd' : '#64748b',
                    }}
                  >
                    v{dev.version_number}
                  </span>
                </motion.div>

                <span
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 9,
                    color: isActive ? '#94a3b8' : '#475569',
                    textAlign: 'center',
                    lineHeight: 1.2,
                    whiteSpace: 'nowrap',
                  }}
                >
                  <FormattedDate date={dev.generated_at} preset="short" /> · {subtitle}
                </span>
              </button>
            </div>
          )
        })}
      </div>
    </motion.div>
  )
}
