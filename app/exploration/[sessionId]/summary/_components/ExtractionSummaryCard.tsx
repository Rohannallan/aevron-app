'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { motion } from 'framer-motion'
import type { ExtractionOutput } from '@/app/agents/explorer-types'
import { staggerContainer, staggerItem, variants } from '@/lib/animation-config'
import { accentAlpha, colors, glass, radii } from '@/lib/design-tokens'
import {
  applyPillMutedHover,
  applyPillVioletHover,
  pillMuted,
  pillViolet,
  resetPillMutedHover,
  resetPillVioletHover,
} from '@/lib/ui/pill-button'

interface ExtractionSummaryCardProps {
  sessionId: string
  ideaId: string
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <p
      style={{
        margin: 0,
        fontFamily: 'JetBrains Mono, monospace',
        fontSize: 10,
        color: colors.foregroundSubtle,
        textTransform: 'uppercase',
        letterSpacing: '0.08em',
      }}
    >
      {children}
    </p>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <motion.div variants={staggerItem()} style={{ marginBottom: 24 }}>
      <SectionLabel>{title}</SectionLabel>
      <motion.div variants={staggerItem()} style={{ marginTop: 12 }}>
        {children}
      </motion.div>
    </motion.div>
  )
}

const cardShell = {
  maxWidth: 580,
  width: '100%',
  ...glass.modal,
  border: `1px solid rgba(${colors.accentRgb}, 0.15)`,
  borderRadius: radii.sheet,
  padding: 40,
} as const

export default function ExtractionSummaryCard({
  sessionId,
  ideaId,
}: ExtractionSummaryCardProps) {
  const router = useRouter()
  const [extraction, setExtraction] = useState<ExtractionOutput | null>(null)
  const [loading, setLoading] = useState(true)
  const [approvedIdeas, setApprovedIdeas] = useState<Set<string>>(new Set())
  const [rejectedIdeas, setRejectedIdeas] = useState<Set<string>>(new Set())
  const [approvalSubmitted, setApprovalSubmitted] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    const load = async () => {
      // Try sessionStorage first (fastest)
      const stored = sessionStorage.getItem(`extraction_${sessionId}`)
      if (stored) {
        try {
          setExtraction(JSON.parse(stored) as ExtractionOutput)
          setLoading(false)
          return
        } catch {
          // fall through to DB
        }
      }

      // Fall back to DB
      try {
        const res = await fetch(`/api/exploration/sessions/${sessionId}/extraction`)
        if (res.ok) {
          const data = await res.json()
          if (data.extraction) {
            setExtraction(data.extraction as ExtractionOutput)
          }
        }
      } catch (e) {
        console.error('[ExtractionSummaryCard] failed to load from DB:', e)
      }

      setLoading(false)
    }

    void load()

    return () => {
      sessionStorage.removeItem(`extraction_${sessionId}`)
    }
  }, [sessionId])

  if (loading) {
    return (
      <div
        style={{
          ...cardShell,
          textAlign: 'center',
          fontFamily: 'Inter, sans-serif',
          fontSize: 14,
          color: colors.foregroundSubtle,
        }}
      >
        Loading...
      </div>
    )
  }

  if (!extraction) {
    return (
      <motion.div
        initial={variants.fadeUp.initial}
        animate={variants.fadeUp.animate}
        transition={variants.fadeUp.transition}
        style={{ ...cardShell, textAlign: 'center' }}
      >
        <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 14, color: colors.foregroundMuted, margin: 0 }}>
          Session complete. Your graph has been updated.
        </p>
        <button
          type="button"
          onClick={() => router.push('/dashboard')}
          style={{ marginTop: 24, ...pillMuted, cursor: 'pointer' }}
          onMouseEnter={(e) => applyPillMutedHover(e.currentTarget)}
          onMouseLeave={(e) => resetPillMutedHover(e.currentTarget)}
        >
          Return to dashboard
        </button>
      </motion.div>
    )
  }

  const hasOtherContent =
    extraction.new_ideas.length > 0 ||
    extraction.resolved_contradictions.length > 0 ||
    extraction.strengthened_edges.length > 0 ||
    (extraction.thinker_pattern_notes ?? extraction.writer_pattern_notes ?? []).length > 0

  const patternNotes = (extraction.thinker_pattern_notes ?? extraction.writer_pattern_notes ?? []).slice(0, 3)

  return (
    <motion.div
      initial={variants.fadeUp.initial}
      animate={variants.fadeUp.animate}
      transition={variants.fadeUp.transition}
      style={cardShell}
    >
      <p
        style={{
          margin: '0 0 12px',
          fontFamily: 'JetBrains Mono, monospace',
          fontSize: 10,
          color: colors.foregroundSubtle,
          textTransform: 'uppercase',
          letterSpacing: '0.1em',
        }}
      >
        Session complete
      </p>
      <h1
        style={{
          margin: '0 0 8px',
          fontFamily: 'Inter, sans-serif',
          fontSize: 22,
          fontWeight: 700,
          color: colors.foreground,
        }}
      >
        AEVRON has finished processing your session
      </h1>
      <p
        style={{
          margin: 0,
          fontFamily: 'Inter, sans-serif',
          fontSize: 14,
          color: colors.foregroundSubtle,
          lineHeight: 1.7,
        }}
      >
        Here is what was captured from your exploration
      </p>

      <div
        style={{
          marginTop: 28,
          borderLeft: `3px solid ${colors.accent}`,
          ...glass.banner,
          padding: '16px 20px',
          borderRadius: `0 ${radii.md}px ${radii.md}px 0`,
        }}
      >
        <p
          style={{
            fontFamily: 'JetBrains Mono, monospace',
            fontSize: 10,
            color: colors.accent,
            letterSpacing: '0.1em',
            textTransform: 'uppercase',
            marginBottom: 10,
            marginTop: 0,
          }}
        >
          Your conclusion
        </p>
        <p
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 15,
            color: colors.foreground,
            lineHeight: 1.75,
            margin: 0,
          }}
        >
          {extraction.session_thesis}
        </p>
      </div>

      <motion.div
        variants={staggerContainer()}
        initial="hidden"
        animate="visible"
        style={{ marginTop: 28 }}
      >
        {extraction.new_ideas.length > 0 && !approvalSubmitted && (
          <Section title="Ideas that emerged">
            <p style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              color: colors.slateMuted,
              margin: '0 0 16px',
              lineHeight: 1.6,
            }}>
              Aevron captured these thoughts from your session. Add the ones worth keeping to your graph.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {extraction.new_ideas.map((idea, i) => {
                const isApproved = approvedIdeas.has(idea.content)
                const isRejected = rejectedIdeas.has(idea.content)
                return (
                  <div key={i} style={{
                    padding: '12px 14px',
                    borderRadius: 10,
                    border: `1px solid ${isApproved ? accentAlpha(0.3) : isRejected ? colors.borderFaint : colors.borderGhost}`,
                    background: isApproved ? accentAlpha(0.06) : 'rgba(255,255,255,0.02)',
                    opacity: isRejected ? 0.4 : 1,
                    transition: 'all 0.2s ease',
                  }}>
                    <p style={{
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 14,
                      color: colors.bodyAlt,
                      margin: '0 0 10px',
                      lineHeight: 1.55,
                    }}>
                      {idea.content}
                    </p>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        onClick={() => {
                          setApprovedIdeas(prev => new Set(prev).add(idea.content))
                          setRejectedIdeas(prev => { const n = new Set(prev); n.delete(idea.content); return n })
                        }}
                        style={{
                          padding: '4px 12px',
                          borderRadius: 6,
                          border: `1px solid ${accentAlpha(0.3)}`,
                          background: isApproved ? accentAlpha(0.15) : accentAlpha(0.06),
                          color: colors.accentLight,
                          fontSize: 12,
                          fontFamily: 'Inter, sans-serif',
                          cursor: 'pointer',
                        }}
                      >
                        Add to graph
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRejectedIdeas(prev => new Set(prev).add(idea.content))
                          setApprovedIdeas(prev => { const n = new Set(prev); n.delete(idea.content); return n })
                        }}
                        style={{
                          padding: '4px 12px',
                          borderRadius: 6,
                          border: `1px solid ${colors.borderGhost}`,
                          background: 'none',
                          color: colors.slateDim,
                          fontSize: 12,
                          fontFamily: 'Inter, sans-serif',
                          cursor: 'pointer',
                        }}
                      >
                        Skip
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
            {(approvedIdeas.size > 0 || rejectedIdeas.size > 0) && (
              <button
                type="button"
                onClick={async () => {
                  setSubmitting(true)
                  try {
                    await fetch('/api/exploration/outputs/approve', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        session_id: sessionId,
                        approved_ideas: [...approvedIdeas],
                      }),
                    })
                    setApprovalSubmitted(true)
                  } catch (e) {
                    console.error('[ExtractionSummaryCard] approval failed:', e)
                  } finally {
                    setSubmitting(false)
                  }
                }}
                disabled={submitting}
                style={{
                  marginTop: 16,
                  padding: '10px 20px',
                  borderRadius: 8,
                  border: `1px solid ${accentAlpha(0.3)}`,
                  background: accentAlpha(0.1),
                  color: colors.accentLight,
                  fontSize: 13,
                  fontFamily: 'Inter, sans-serif',
                  fontWeight: 500,
                  cursor: submitting ? 'default' : 'pointer',
                  opacity: submitting ? 0.6 : 1,
                }}
              >
                {submitting ? '· · ·' : `Confirm ${approvedIdeas.size > 0 ? `— add ${approvedIdeas.size} idea${approvedIdeas.size > 1 ? 's' : ''}` : '— skip all'}`}
              </button>
            )}
          </Section>
        )}

        {extraction.new_ideas.length > 0 && approvalSubmitted && (
          <Section title="Ideas that emerged">
            <p style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              color: colors.slateMuted,
              margin: 0,
              lineHeight: 1.6,
            }}>
              {approvedIdeas.size > 0
                ? `${approvedIdeas.size} idea${approvedIdeas.size > 1 ? 's' : ''} added to your map. Aevron will type how ${approvedIdeas.size > 1 ? 'they sit' : 'it sits'}, or stay quiet.`
                : 'No ideas added.'}
            </p>
          </Section>
        )}

        {extraction.resolved_contradictions.length > 0 && (
          <motion.div variants={staggerItem()} style={{ marginBottom: 24 }}>
            <SectionLabel>
              Contradictions resolved ({extraction.resolved_contradictions.length})
            </SectionLabel>
            <ul style={{ margin: '12px 0 0', padding: 0, listStyle: 'none' }}>
              {extraction.resolved_contradictions.map((item, i) => (
                <li
                  key={i}
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 13,
                    color: colors.foregroundMuted,
                    lineHeight: 1.6,
                    marginBottom: 8,
                  }}
                >
                  {item.resolution_note}
                </li>
              ))}
            </ul>
          </motion.div>
        )}

        {extraction.strengthened_edges.length > 0 && (
          <motion.div variants={staggerItem()} style={{ marginBottom: 24 }}>
            <SectionLabel>
              Connections strengthened ({extraction.strengthened_edges.length})
            </SectionLabel>
          </motion.div>
        )}

        {patternNotes.length > 0 && (
          <motion.div variants={staggerItem()} style={{ marginBottom: 24 }}>
            <SectionLabel>AEVRON noticed</SectionLabel>
            <ul style={{ margin: '12px 0 0', padding: 0, listStyle: 'none' }}>
              {patternNotes.map((note, i) => (
                <li
                  key={i}
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 13,
                    color: colors.foregroundMuted,
                    lineHeight: 1.6,
                    marginBottom: 8,
                  }}
                >
                  {note.description}
                </li>
              ))}
            </ul>
          </motion.div>
        )}

        {!hasOtherContent && (
          <motion.p
            variants={staggerItem()}
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              color: colors.foregroundSubtle,
              margin: '0 0 24px',
            }}
          >
            No new ideas, contradictions, or connections were extracted from this session.
            Your graph has been updated with the session thesis.
          </motion.p>
        )}
      </motion.div>

      <div style={{ marginTop: 32, display: 'flex', gap: 12 }}>
        <button
          type="button"
          onClick={() => router.push('/dashboard')}
          style={{ flex: 1, ...pillMuted, cursor: 'pointer' }}
          onMouseEnter={(e) => applyPillMutedHover(e.currentTarget)}
          onMouseLeave={(e) => resetPillMutedHover(e.currentTarget)}
        >
          Return to dashboard
        </button>
        {ideaId && (
          <button
            type="button"
            onClick={() => router.push(`/dashboard?idea=${ideaId}`)}
            style={{ flex: 1, ...pillViolet, cursor: 'pointer' }}
            onMouseEnter={(e) => applyPillVioletHover(e.currentTarget)}
            onMouseLeave={(e) => resetPillVioletHover(e.currentTarget)}
          >
            View this idea
          </button>
        )}
      </div>

      <p
        style={{
          marginTop: 24,
          textAlign: 'center',
          fontFamily: 'JetBrains Mono, monospace',
          fontSize: 10,
          color: colors.foregroundSubtle,
        }}
      >
        Your graph has been updated. New ideas will be processed by AEVRON automatically.
      </p>
    </motion.div>
  )
}
