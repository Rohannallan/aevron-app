'use client'

import type { AnalystOutput } from '@/app/agents/analyst'
import type { DomainStanceMeta } from '@/lib/agents/domain-stance-meta'
import DomainStanceCue from './DomainStanceCue'

const SIGNAL_CONFIG = {
  above: { color: '#34d399', bg: 'rgba(16, 185, 129, 0.1)', label: 'Above prior' },
  below: { color: '#ef4444', bg: 'rgba(239, 68, 68, 0.1)', label: 'Below prior' },
  at: { color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.1)', label: 'In line with prior' },
  unclear: { color: '#64748b', bg: 'rgba(100, 116, 139, 0.1)', label: 'No prior to compare' },
}

function GraphList({
  label,
  items,
  accentColor,
  borderColor,
  bg,
}: {
  label: string
  items: string[]
  accentColor: string
  borderColor: string
  bg: string
}) {
  if (items.length === 0) return null

  return (
    <div>
      <div style={{
        fontFamily: 'Inter, sans-serif',
        fontSize: 10,
        fontWeight: 600,
        color: accentColor,
        letterSpacing: '0.06em',
        marginBottom: 6,
      }}>
        {label}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {items.map((item, i) => (
          <div key={i} style={{
            padding: '8px 12px',
            borderRadius: 8,
            background: bg,
            borderLeft: `2px solid ${borderColor}`,
          }}>
            <p style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 12,
              color: '#94a3b8',
              lineHeight: 1.5,
              margin: 0,
            }}>
              {item}
            </p>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function AnalystOutputSection({
  output,
  domainMeta,
}: {
  output: AnalystOutput
  domainMeta?: DomainStanceMeta | null
}) {
  const signal = SIGNAL_CONFIG[output.how_you_compare.signal]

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
        Analysis
      </p>

      <DomainStanceCue agentType="analyst" meta={domainMeta} />

      {output.evidence_basis ? (
        <p style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 11,
          color: '#64748b',
          lineHeight: 1.5,
          marginTop: -12,
          marginBottom: 16,
          fontStyle: 'italic',
        }}>
          {output.evidence_basis}
        </p>
      ) : null}

      <div style={{
        padding: '14px 16px',
        borderRadius: 10,
        background: 'rgba(255,255,255,0.02)',
        border: '1px solid rgba(255,255,255,0.06)',
        marginBottom: 20,
      }}>
        <div style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 10,
          fontWeight: 600,
          color: '#475569',
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          marginBottom: 8,
        }}>
          What the numbers say
        </div>
        <p style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 13,
          color: '#e2e8f0',
          lineHeight: 1.65,
          margin: 0,
        }}>
          {output.what_numbers_say}
        </p>
      </div>

      <div style={{
        padding: '14px 16px',
        borderRadius: 10,
        background: 'rgba(255,255,255,0.02)',
        border: '1px solid rgba(255,255,255,0.06)',
        marginBottom: 20,
      }}>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          marginBottom: 10,
        }}>
          <div style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 10,
            fontWeight: 600,
            color: '#475569',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
          }}>
            How you compare
            <span style={{
              display: 'block',
              fontWeight: 500,
              letterSpacing: '0.04em',
              color: '#64748b',
              textTransform: 'none',
              marginTop: 2,
              fontSize: 10,
            }}>
              vs your history or relevant benchmarks
            </span>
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
        {output.how_you_compare.benchmark && (
          <p style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: '#64748b',
            lineHeight: 1.5,
            margin: '0 0 8px',
          }}>
            {output.how_you_compare.benchmark}
          </p>
        )}
        {output.how_you_compare.your_position && (
          <p style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: '#94a3b8',
            lineHeight: 1.5,
            margin: 0,
          }}>
            {output.how_you_compare.your_position}
          </p>
        )}
      </div>

      {(output.graph_connection.confirms.length > 0 ||
        output.graph_connection.contradicts.length > 0 ||
        output.graph_connection.changes) && (
        <div style={{
          padding: '14px 16px',
          borderRadius: 10,
          background: 'rgba(255,255,255,0.02)',
          border: '1px solid rgba(255,255,255,0.06)',
          marginBottom: 20,
        }}>
          <div style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 10,
            fontWeight: 600,
            color: '#475569',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            marginBottom: 12,
          }}>
            Graph connection
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <GraphList
              label="CONFIRMS"
              items={output.graph_connection.confirms}
              accentColor="#34d399"
              borderColor="rgba(16, 185, 129, 0.2)"
              bg="rgba(16, 185, 129, 0.06)"
            />
            <GraphList
              label="CONTRADICTS"
              items={output.graph_connection.contradicts}
              accentColor="#ef4444"
              borderColor="rgba(239, 68, 68, 0.2)"
              bg="rgba(239, 68, 68, 0.06)"
            />
            {output.graph_connection.changes && (
              <div>
                <div style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 10,
                  fontWeight: 600,
                  color: '#8b5cf6',
                  letterSpacing: '0.06em',
                  marginBottom: 6,
                }}>
                  CHANGES
                </div>
                <p style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  color: '#94a3b8',
                  lineHeight: 1.5,
                  margin: 0,
                }}>
                  {output.graph_connection.changes}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      <div style={{
        marginBottom: 20,
        padding: '16px 18px',
        borderRadius: 12,
        background: 'rgba(20, 184, 166, 0.08)',
        border: '1px solid rgba(20, 184, 166, 0.25)',
      }}>
        <div style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 10,
          fontWeight: 600,
          color: '#2dd4bf',
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          marginBottom: 8,
        }}>
          Hidden signal
        </div>
        <p style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 13,
          color: '#e2e8f0',
          lineHeight: 1.6,
          margin: 0,
        }}>
          {output.hidden_signal}
        </p>
      </div>

      {output.qualitative_gap && (
        <div style={{
          marginBottom: 20,
          padding: '14px 16px',
          borderRadius: 10,
          background: 'rgba(255,255,255,0.02)',
          border: '1px solid rgba(255,255,255,0.06)',
        }}>
          <div style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 10,
            fontWeight: 600,
            color: '#475569',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            marginBottom: 8,
          }}>
            Qualitative gap
          </div>
          <p style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 13,
            color: '#e2e8f0',
            lineHeight: 1.6,
            margin: 0,
          }}>
            {output.qualitative_gap}
          </p>
        </div>
      )}

      {output.what_to_measure_next && (
        <div style={{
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
            Measure next
          </div>
          <p style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: '#94a3b8',
            lineHeight: 1.5,
            margin: 0,
          }}>
            {output.what_to_measure_next}
          </p>
        </div>
      )}
    </div>
  )
}
