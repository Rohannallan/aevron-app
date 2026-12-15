'use client'

import dynamic from 'next/dynamic'
import type { ExplainerOutput } from '@/app/agents/explainer'
import type { DomainStanceMeta } from '@/lib/agents/domain-stance-meta'
import DomainStanceCue from './DomainStanceCue'

const MermaidDiagram = dynamic(() => import('./MermaidDiagram'), { ssr: false })

export default function ExplainerOutputSection({
  output,
  domainMeta,
}: {
  output: ExplainerOutput
  domainMeta?: DomainStanceMeta | null
}) {
  const bridge = output.existing_knowledge_bridge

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
        Explanation
      </p>

      <DomainStanceCue agentType="explainer" meta={domainMeta} />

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

      {(bridge.from_graph.length > 0 || bridge.inferred_starting_point) && (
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
            Starting from what you know
          </div>

          {bridge.from_graph.length > 0 && (
            <div style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              marginBottom: bridge.inferred_starting_point ? 12 : 0,
            }}>
              {bridge.from_graph.map((item, i) => (
                <div key={i} style={{
                  padding: '10px 14px',
                  borderRadius: 8,
                  background: 'rgba(59, 130, 246, 0.06)',
                  borderLeft: '2px solid rgba(59, 130, 246, 0.35)',
                }}>
                  <p style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 13,
                    color: '#cbd5e1',
                    lineHeight: 1.55,
                    margin: 0,
                    fontStyle: 'italic',
                  }}>
                    &ldquo;{item}&rdquo;
                  </p>
                </div>
              ))}
            </div>
          )}

          {bridge.inferred_starting_point && (
            <div>
              <div style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 10,
                fontWeight: 600,
                color: '#60a5fa',
                letterSpacing: '0.06em',
                marginBottom: 4,
              }}>
                CALIBRATED FROM
              </div>
              <p style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 12,
                color: '#94a3b8',
                lineHeight: 1.5,
                margin: 0,
              }}>
                {bridge.inferred_starting_point}
              </p>
            </div>
          )}
        </div>
      )}

      <div style={{
        padding: '14px 16px',
        borderRadius: 10,
        background: 'rgba(255,255,255,0.02)',
        border: '1px solid rgba(255,255,255,0.06)',
        marginBottom: 20,
      }}>
        <p style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 14,
          color: '#e2e8f0',
          lineHeight: 1.75,
          margin: 0,
        }}>
          {output.explanation}
        </p>
      </div>

      {output.diagram && (
        <MermaidDiagram
          mermaid={output.diagram.mermaid}
          caption={output.diagram.caption}
        />
      )}

      <div style={{
        marginBottom: 20,
        padding: '16px 18px',
        borderRadius: 12,
        background: 'rgba(59, 130, 246, 0.1)',
        border: '1px solid rgba(59, 130, 246, 0.28)',
      }}>
        <div style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 10,
          fontWeight: 600,
          color: '#60a5fa',
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          marginBottom: 8,
        }}>
          Try this
        </div>
        <p style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 13,
          color: '#e2e8f0',
          lineHeight: 1.65,
          margin: 0,
        }}>
          {output.concrete_application}
        </p>
      </div>

      <div style={{
        marginBottom: 20,
        padding: '14px 16px',
        borderRadius: 10,
        background: 'rgba(245, 158, 11, 0.08)',
        border: '1px solid rgba(245, 158, 11, 0.25)',
        borderLeft: '3px solid rgba(245, 158, 11, 0.5)',
      }}>
        <div style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 10,
          fontWeight: 600,
          color: '#f59e0b',
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          marginBottom: 8,
        }}>
          The gap
        </div>
        <p style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 13,
          color: '#e2e8f0',
          lineHeight: 1.65,
          margin: 0,
        }}>
          {output.understanding_gap}
        </p>
      </div>

      <div style={{
        marginBottom: 20,
        padding: '18px 20px',
        borderRadius: 12,
        background: 'rgba(139, 92, 246, 0.08)',
        border: '1px solid rgba(139, 92, 246, 0.22)',
      }}>
        <div style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 10,
          fontWeight: 600,
          color: '#a78bfa',
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          marginBottom: 10,
        }}>
          Test yourself
        </div>
        <p style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 15,
          fontWeight: 500,
          color: '#f1f5f9',
          lineHeight: 1.6,
          margin: 0,
        }}>
          {output.test_question}
        </p>
      </div>

      {output.graph_connections.length > 0 && (
        <div style={{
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
            marginBottom: 12,
          }}>
            Connects to your thinking
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {output.graph_connections.map((item, i) => (
              <div key={i} style={{
                padding: '8px 12px',
                borderRadius: 8,
                background: 'rgba(139, 92, 246, 0.06)',
                borderLeft: '2px solid rgba(139, 92, 246, 0.25)',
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
      )}
    </div>
  )
}
