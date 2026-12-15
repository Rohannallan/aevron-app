'use client'

import { useState, type ReactNode } from 'react'
import type { ExtractionOutput } from '@/app/agents/explorer-types'
import { accentAlpha, colors, glass, radii } from '@/lib/design-tokens'
import { stampExtractionReviewed } from '@/lib/exploration/extraction-review'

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

function EvidenceQuote({ quote, turn }: { quote: string; turn?: number }) {
  return (
    <p
      style={{
        margin: '6px 0 0',
        borderLeft: `2px solid ${accentAlpha(0.3)}`,
        paddingLeft: 8,
        fontFamily: 'Inter, sans-serif',
        fontSize: 12,
        color: colors.slateMuted,
        lineHeight: 1.55,
      }}
    >
      &ldquo;{quote}&rdquo;
      {turn != null && <span style={{ color: colors.foregroundSubtle }}> · turn {turn}</span>}
    </p>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div style={{ marginBottom: 20 }}>
      <SectionLabel>{title}</SectionLabel>
      <div style={{ marginTop: 10 }}>{children}</div>
    </div>
  )
}

type Props = {
  sessionId: string
  ideaId: string | null
  extraction: ExtractionOutput
  alreadyReviewed?: boolean
  onReviewed?: () => void
}

export default function ExtractionReviewBody({
  sessionId,
  ideaId: _ideaId,
  extraction,
  alreadyReviewed = false,
  onReviewed,
}: Props) {
  const [approvedIdeas, setApprovedIdeas] = useState<Set<string>>(() => new Set())
  const [rejectedIdeas, setRejectedIdeas] = useState<Set<string>>(() => new Set())
  const [approvalSubmitted, setApprovalSubmitted] = useState(alreadyReviewed)
  const [submitting, setSubmitting] = useState(false)

  const proposedEdges = extraction.proposed_edges ?? []

  const hasOtherContent =
    extraction.new_ideas.length > 0 ||
    extraction.resolved_contradictions.length > 0 ||
    extraction.strengthened_edges.length > 0 ||
    proposedEdges.length > 0 ||
    (extraction.thinker_pattern_notes ?? extraction.writer_pattern_notes ?? []).length > 0

  const patternNotes = (
    extraction.thinker_pattern_notes ??
    extraction.writer_pattern_notes ??
    []
  ).slice(0, 3)

  const markReviewed = async () => {
    const ok = await stampExtractionReviewed(sessionId)
    if (ok) onReviewed?.()
    return ok
  }

  const confirmIdeas = async () => {
    setSubmitting(true)
    try {
      const res = await fetch('/api/exploration/outputs/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: sessionId,
          approved_ideas: [...approvedIdeas],
        }),
      })
      if (!res.ok) throw new Error('approve failed')
      await markReviewed()
      setApprovalSubmitted(true)
    } catch (e) {
      console.error('[ExtractionReviewBody] approval failed:', e)
    } finally {
      setSubmitting(false)
    }
  }

  const confirmDone = async () => {
    setSubmitting(true)
    try {
      const ok = await markReviewed()
      if (ok) setApprovalSubmitted(true)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div>
      <div
        style={{
          borderLeft: `3px solid ${colors.accent}`,
          ...glass.banner,
          padding: '12px 14px',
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
            marginBottom: 8,
            marginTop: 0,
          }}
        >
          Your conclusion
        </p>
        <p
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 14,
            color: colors.foreground,
            lineHeight: 1.7,
            margin: 0,
          }}
        >
          {extraction.session_thesis}
        </p>
      </div>

      <div style={{ marginTop: 20 }}>
        {extraction.new_ideas.length > 0 && !approvalSubmitted && (
          <Section title="Ideas that emerged">
            <p
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 13,
                color: colors.slateMuted,
                margin: '0 0 14px',
                lineHeight: 1.6,
              }}
            >
              Aevron captured these thoughts from your session. Add the ones worth keeping to
              your graph.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {extraction.new_ideas.map((idea, i) => {
                const isApproved = approvedIdeas.has(idea.content)
                const isRejected = rejectedIdeas.has(idea.content)
                return (
                  <div
                    key={i}
                    style={{
                      padding: '12px 14px',
                      borderRadius: 10,
                      border: `1px solid ${
                        isApproved
                          ? accentAlpha(0.3)
                          : isRejected
                            ? colors.borderFaint
                            : colors.borderGhost
                      }`,
                      background: isApproved ? accentAlpha(0.06) : 'rgba(255,255,255,0.02)',
                      opacity: isRejected ? 0.4 : 1,
                      transition: 'all 0.2s ease',
                    }}
                  >
                    <p
                      style={{
                        fontFamily: 'Inter, sans-serif',
                        fontSize: 14,
                        color: colors.bodyAlt,
                        margin: '0 0 10px',
                        lineHeight: 1.55,
                      }}
                    >
                      {idea.content}
                    </p>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        onClick={() => {
                          setApprovedIdeas((prev) => new Set(prev).add(idea.content))
                          setRejectedIdeas((prev) => {
                            const next = new Set(prev)
                            next.delete(idea.content)
                            return next
                          })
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
                          setRejectedIdeas((prev) => new Set(prev).add(idea.content))
                          setApprovedIdeas((prev) => {
                            const next = new Set(prev)
                            next.delete(idea.content)
                            return next
                          })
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
                onClick={() => void confirmIdeas()}
                disabled={submitting}
                style={{
                  marginTop: 14,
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
                {submitting
                  ? '· · ·'
                  : `Confirm ${
                      approvedIdeas.size > 0
                        ? `— add ${approvedIdeas.size} idea${approvedIdeas.size > 1 ? 's' : ''}`
                        : '— skip all'
                    }`}
              </button>
            )}
          </Section>
        )}

        {extraction.new_ideas.length > 0 && approvalSubmitted && (
          <Section title="Ideas that emerged">
            <p
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 13,
                color: colors.slateMuted,
                margin: 0,
                lineHeight: 1.6,
              }}
            >
              {alreadyReviewed && approvedIdeas.size === 0
                ? 'These ideas have been reviewed.'
                : approvedIdeas.size > 0
                  ? `${approvedIdeas.size} idea${approvedIdeas.size > 1 ? 's' : ''} added to your map. Aevron will type how ${approvedIdeas.size > 1 ? 'they sit' : 'it sits'}, or stay quiet.`
                  : 'No ideas added.'}
            </p>
          </Section>
        )}

        {extraction.resolved_contradictions.length > 0 && (
          <div style={{ marginBottom: 20 }}>
            <SectionLabel>
              Contradictions resolved ({extraction.resolved_contradictions.length})
            </SectionLabel>
            <ul style={{ margin: '10px 0 0', padding: 0, listStyle: 'none' }}>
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
          </div>
        )}

        {extraction.strengthened_edges.length > 0 && (
          <div style={{ marginBottom: 20 }}>
            <SectionLabel>
              Connections strengthened ({extraction.strengthened_edges.length})
            </SectionLabel>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 10 }}>
              {extraction.strengthened_edges.map((edge, i) => (
                <div key={edge.edge_id ?? i}>
                  <p
                    style={{
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 13,
                      color: colors.foregroundMuted,
                      lineHeight: 1.6,
                      margin: 0,
                    }}
                  >
                    {edge.reason}
                  </p>
                  {edge.evidence_quote && <EvidenceQuote quote={edge.evidence_quote} turn={edge.evidence_turn} />}
                </div>
              ))}
            </div>
          </div>
        )}

        {proposedEdges.length > 0 && (
          <div style={{ marginBottom: 20 }}>
            <SectionLabel>New connections to review ({proposedEdges.length})</SectionLabel>
            <p
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 13,
                color: colors.slateMuted,
                margin: '10px 0 12px',
                lineHeight: 1.6,
              }}
            >
              These were <strong>not</strong> added to your map. Aevron read them as links you drew
              this session, but it does not create connections on its own — draw one on the map if
              it holds.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {proposedEdges.map((edge, i) => (
                <div
                  key={`${edge.idea_id_a}-${edge.idea_id_b}-${i}`}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    border: `1px dashed ${colors.borderGhost}`,
                  }}
                >
                  <p
                    style={{
                      margin: '0 0 6px',
                      fontFamily: 'JetBrains Mono, monospace',
                      fontSize: 10,
                      color: colors.foregroundSubtle,
                      textTransform: 'uppercase',
                      letterSpacing: '0.08em',
                    }}
                  >
                    {edge.relationship_type.replace(/_/g, ' ')}
                  </p>
                  <p
                    style={{
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 13,
                      color: colors.foregroundMuted,
                      lineHeight: 1.6,
                      margin: 0,
                    }}
                  >
                    {edge.reason}
                  </p>
                  {edge.evidence_quote && <EvidenceQuote quote={edge.evidence_quote} turn={edge.evidence_turn} />}
                </div>
              ))}
            </div>
          </div>
        )}

        {patternNotes.length > 0 && (
          <div style={{ marginBottom: 20 }}>
            <SectionLabel>AEVRON noticed</SectionLabel>
            <ul style={{ margin: '10px 0 0', padding: 0, listStyle: 'none' }}>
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
          </div>
        )}

        {!hasOtherContent && (
          <p
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              color: colors.foregroundSubtle,
              margin: '0 0 16px',
              lineHeight: 1.6,
            }}
          >
            No new ideas, contradictions, or connections were extracted from this session. Your
            graph has been updated with the session thesis.
          </p>
        )}
      </div>

      {extraction.new_ideas.length === 0 && !approvalSubmitted && (
        <button
          type="button"
          onClick={() => void confirmDone()}
          disabled={submitting}
          style={{
            marginTop: 4,
            padding: '8px 16px',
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
          {submitting ? '· · ·' : 'Done'}
        </button>
      )}
    </div>
  )
}
