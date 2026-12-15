'use client'

import { useState } from 'react'
import type { ValidatorOutput } from '@/app/agents/validator'
import type { DomainStanceMeta } from '@/lib/agents/domain-stance-meta'
import DomainStanceCue from './DomainStanceCue'

const SIGNAL_CONFIG = {
  strong: { color: '#34d399', bg: 'rgba(16, 185, 129, 0.1)', label: 'Strong' },
  weak: { color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.1)', label: 'Weak' },
  unclear: { color: '#64748b', bg: 'rgba(100, 116, 139, 0.1)', label: 'Unclear' },
}

const VERDICT_CONFIG = {
  pursue: { color: '#34d399', bg: 'rgba(16, 185, 129, 0.12)', border: 'rgba(16, 185, 129, 0.3)', label: 'Pursue' },
  pivot: { color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.12)', border: 'rgba(245, 158, 11, 0.3)', label: 'Pivot' },
  kill: { color: '#ef4444', bg: 'rgba(239, 68, 68, 0.12)', border: 'rgba(239, 68, 68, 0.3)', label: 'Kill' },
  wait: { color: '#8b5cf6', bg: 'rgba(139, 92, 246, 0.12)', border: 'rgba(139, 92, 246, 0.3)', label: 'Wait' },
}

function ValidationDimensionRow({
  dimension,
}: {
  dimension: {
    question: string
    answer: string
    signal: 'strong' | 'weak' | 'unclear'
    graph_grounding: string
    external_grounding: string
  }
}) {
  const [expanded, setExpanded] = useState(false)
  const signal = SIGNAL_CONFIG[dimension.signal]

  return (
    <div style={{
      borderBottom: '1px solid rgba(255,255,255,0.05)',
      paddingBottom: 16,
      marginBottom: 16,
    }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 12,
          cursor: 'pointer',
        }}
        onClick={() => setExpanded(!expanded)}
      >
        <div style={{ flex: 1 }}>
          <div style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 11,
            fontWeight: 600,
            color: '#64748b',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            marginBottom: 4,
          }}>
            {dimension.question}
          </div>
          <div style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 13,
            color: '#e2e8f0',
            lineHeight: 1.5,
          }}>
            {dimension.answer}
          </div>
        </div>
        <div style={{
          flexShrink: 0,
          display: 'inline-flex',
          alignItems: 'center',
          height: 20,
          padding: '0 8px',
          borderRadius: 10,
          background: signal.bg,
          color: signal.color,
          fontSize: 10,
          fontWeight: 600,
          fontFamily: 'Inter, sans-serif',
          whiteSpace: 'nowrap',
        }}>
          {signal.label}
        </div>
      </div>

      {expanded && (
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {dimension.graph_grounding && (
            <div style={{
              padding: '8px 12px',
              borderRadius: 8,
              background: 'rgba(139, 92, 246, 0.08)',
              borderLeft: '2px solid rgba(139, 92, 246, 0.3)',
            }}>
              <div style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 10,
                fontWeight: 600,
                color: '#8b5cf6',
                letterSpacing: '0.06em',
                marginBottom: 4,
              }}>
                FROM YOUR GRAPH
              </div>
              <div style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 12,
                color: '#94a3b8',
                lineHeight: 1.5,
              }}>
                {dimension.graph_grounding}
              </div>
            </div>
          )}
          {dimension.external_grounding &&
            !/^n\/a$/i.test(dimension.external_grounding.trim()) &&
            !/no external|not invoked|graph only|tier 3 not/i.test(dimension.external_grounding) && (
            <div style={{
              padding: '8px 12px',
              borderRadius: 8,
              background: 'rgba(16, 185, 129, 0.06)',
              borderLeft: '2px solid rgba(16, 185, 129, 0.2)',
            }}>
              <div style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 10,
                fontWeight: 600,
                color: '#34d399',
                letterSpacing: '0.06em',
                marginBottom: 4,
              }}>
                MARKET INTELLIGENCE
              </div>
              <div style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 12,
                color: '#94a3b8',
                lineHeight: 1.5,
              }}>
                {dimension.external_grounding}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default function ValidatorOutputSection({
  output,
  domainMeta,
}: {
  output: ValidatorOutput
  domainMeta?: DomainStanceMeta | null
}) {
  const verdict = VERDICT_CONFIG[output.verdict]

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
        Validation
      </p>

      <DomainStanceCue agentType="validator" meta={domainMeta} />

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

      <ValidationDimensionRow dimension={output.problem_validation} />
      <ValidationDimensionRow dimension={output.market_validation} />
      <ValidationDimensionRow dimension={output.solution_validation} />
      <ValidationDimensionRow dimension={output.financial_validation} />

      <div style={{
        marginTop: 20,
        padding: '16px 18px',
        borderRadius: 12,
        background: verdict.bg,
        border: `1px solid ${verdict.border}`,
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
            Verdict
          </div>
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            height: 22,
            padding: '0 10px',
            borderRadius: 11,
            background: verdict.bg,
            border: `1px solid ${verdict.border}`,
            color: verdict.color,
            fontSize: 11,
            fontWeight: 700,
            fontFamily: 'Inter, sans-serif',
            letterSpacing: '0.04em',
            textTransform: 'uppercase',
          }}>
            {verdict.label}
          </div>
        </div>
        <p style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 13,
          color: '#e2e8f0',
          lineHeight: 1.6,
          margin: 0,
        }}>
          {output.verdict_reasoning}
        </p>
      </div>

      {output.conditions_that_change_this && (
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
            What would change this verdict
          </div>
          <p style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: '#94a3b8',
            lineHeight: 1.5,
            margin: 0,
          }}>
            {output.conditions_that_change_this}
          </p>
        </div>
      )}
    </div>
  )
}
