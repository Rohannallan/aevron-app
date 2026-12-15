'use client'

import type { AdvisorOutput } from '@/app/agents/advisor'
import type { DomainStanceMeta } from '@/lib/agents/domain-stance-meta'
import DomainStanceCue from './DomainStanceCue'

const RECOMMENDATION_CONFIG = {
  yes: { color: '#34d399', bg: 'rgba(16, 185, 129, 0.12)', border: 'rgba(16, 185, 129, 0.3)', label: 'Yes' },
  no: { color: '#ef4444', bg: 'rgba(239, 68, 68, 0.12)', border: 'rgba(239, 68, 68, 0.3)', label: 'No' },
  not_yet: { color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.12)', border: 'rgba(245, 158, 11, 0.3)', label: 'Not yet' },
  reframe: { color: '#8b5cf6', bg: 'rgba(139, 92, 246, 0.12)', border: 'rgba(139, 92, 246, 0.3)', label: 'Reframe' },
}

function EvidenceBlock({
  label,
  value,
  accentColor,
  borderColor,
  bg,
}: {
  label: string
  value: string
  accentColor: string
  borderColor: string
  bg: string
}) {
  if (!value) return null

  return (
    <div style={{
      padding: '10px 12px',
      borderRadius: 8,
      background: bg,
      borderLeft: `2px solid ${borderColor}`,
    }}>
      <div style={{
        fontFamily: 'Inter, sans-serif',
        fontSize: 10,
        fontWeight: 600,
        color: accentColor,
        letterSpacing: '0.06em',
        marginBottom: 4,
      }}>
        {label}
      </div>
      <div style={{
        fontFamily: 'Inter, sans-serif',
        fontSize: 12,
        color: '#94a3b8',
        lineHeight: 1.5,
      }}>
        {value}
      </div>
    </div>
  )
}

function isPlaceholderExternalValue(value: string): boolean {
  const v = value.trim().toLowerCase()
  if (!v) return true
  return (
    v.startsWith('judgment call') ||
    v.includes('no external fact') ||
    v.includes('not applicable') ||
    v === 'n/a'
  )
}

function hasDisplayableExternalEvidence(output: AdvisorOutput): boolean {
  if (!output.external_sources_used) return false
  const { what_works, what_fails, conditions } = output.external_evidence
  return [what_works, what_fails, conditions].some((v) => !isPlaceholderExternalValue(v))
}

export default function AdvisorOutputSection({
  output,
  domainMeta,
}: {
  output: AdvisorOutput
  domainMeta?: DomainStanceMeta | null
}) {
  const recommendation = RECOMMENDATION_CONFIG[output.recommendation]

  return (
    <div style={{ marginTop: 28 }}>
      <p style={{
        fontFamily: 'Inter, sans-serif',
        fontSize: 11,
        fontWeight: 600,
        letterSpacing: '0.08em',
        color: '#475569',
        textTransform: 'uppercase',
        marginBottom: 20,
      }}>
        Recommendation
      </p>

      <DomainStanceCue agentType="advisor" meta={domainMeta} />

      {output.evidence_basis ? (
        <p style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 11,
          color: '#64748b',
          lineHeight: 1.5,
          marginTop: 0,
          marginBottom: 16,
        }}>
          {output.evidence_basis}
        </p>
      ) : null}

      {output.context_from_thinking.relevant_captures.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <div style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 10,
            fontWeight: 600,
            color: '#475569',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            marginBottom: 8,
          }}>
            From your thinking
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {output.context_from_thinking.relevant_captures.map((capture, i) => (
              <div key={i} style={{
                padding: '10px 12px',
                borderRadius: 8,
                background: 'rgba(139, 92, 246, 0.08)',
                borderLeft: '2px solid rgba(139, 92, 246, 0.3)',
              }}>
                <p style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  color: '#94a3b8',
                  lineHeight: 1.5,
                  margin: 0,
                }}>
                  {capture}
                </p>
              </div>
            ))}
          </div>
          {output.context_from_thinking.pattern && (
            <p style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 12,
              color: '#64748b',
              lineHeight: 1.5,
              marginTop: 10,
              marginBottom: 0,
            }}>
              {output.context_from_thinking.pattern}
            </p>
          )}
          {output.context_from_thinking.contradiction && (
            <p style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 12,
              color: '#f59e0b',
              lineHeight: 1.5,
              marginTop: 8,
              marginBottom: 0,
            }}>
              {output.context_from_thinking.contradiction}
            </p>
          )}
          {(output.context_from_thinking.competing_explanations ?? []).length > 0 && (
            <div style={{ marginTop: 12 }}>
              <div style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 10,
                fontWeight: 600,
                color: '#475569',
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
                marginBottom: 6,
              }}>
                Competing explanations
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {(output.context_from_thinking.competing_explanations ?? []).map((explanation, i) => (
                  <p key={i} style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 12,
                    color: '#94a3b8',
                    lineHeight: 1.5,
                    margin: 0,
                  }}>
                    {explanation}
                  </p>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {hasDisplayableExternalEvidence(output) ? (
      <div style={{ marginBottom: 20 }}>
        <div style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 10,
          fontWeight: 600,
          color: '#475569',
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          marginBottom: 8,
        }}>
          External evidence
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <EvidenceBlock
            label="WHAT WORKS"
            value={output.external_evidence.what_works}
            accentColor="#34d399"
            borderColor="rgba(16, 185, 129, 0.2)"
            bg="rgba(16, 185, 129, 0.06)"
          />
          <EvidenceBlock
            label="WHAT FAILS"
            value={output.external_evidence.what_fails}
            accentColor="#ef4444"
            borderColor="rgba(239, 68, 68, 0.2)"
            bg="rgba(239, 68, 68, 0.06)"
          />
          <EvidenceBlock
            label="CONDITIONS"
            value={output.external_evidence.conditions}
            accentColor="#64748b"
            borderColor="rgba(100, 116, 139, 0.2)"
            bg="rgba(255,255,255,0.03)"
          />
        </div>
      </div>
      ) : null}

      {output.tension && (
        <div style={{
          marginBottom: 20,
          padding: '12px 14px',
          borderRadius: 10,
          background: 'rgba(245, 158, 11, 0.06)',
          border: '1px solid rgba(245, 158, 11, 0.15)',
        }}>
          <div style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 10,
            fontWeight: 600,
            color: '#f59e0b',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            marginBottom: 6,
          }}>
            Tension
          </div>
          <p style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: '#94a3b8',
            lineHeight: 1.5,
            margin: 0,
          }}>
            {output.tension}
          </p>
        </div>
      )}

      <div style={{
        marginTop: 20,
        padding: '16px 18px',
        borderRadius: 12,
        background: recommendation.bg,
        border: `1px solid ${recommendation.border}`,
      }}>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          marginBottom: 10,
        }}>
          <div style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 11,
            fontWeight: 600,
            color: '#64748b',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
          }}>
            Call
          </div>
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            height: 22,
            padding: '0 10px',
            borderRadius: 11,
            background: recommendation.bg,
            border: `1px solid ${recommendation.border}`,
            color: recommendation.color,
            fontSize: 11,
            fontWeight: 700,
            fontFamily: 'Inter, sans-serif',
            letterSpacing: '0.04em',
            textTransform: 'uppercase',
          }}>
            {recommendation.label}
          </div>
        </div>
        <p style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 13,
          color: '#e2e8f0',
          lineHeight: 1.6,
          margin: 0,
        }}>
          {output.recommendation_reasoning}
        </p>
      </div>

      {output.what_to_find_out_first && (
        <div style={{
          marginTop: 12,
          padding: '12px 14px',
          borderRadius: 10,
          background: 'rgba(255,255,255,0.03)',
          border: '1px solid rgba(255,255,255,0.06)',
        }}>
          <div style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 10,
            fontWeight: 600,
            color: '#475569',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            marginBottom: 6,
          }}>
            Find out first
          </div>
          <p style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: '#94a3b8',
            lineHeight: 1.5,
            margin: 0,
          }}>
            {output.what_to_find_out_first}
          </p>
        </div>
      )}
    </div>
  )
}
