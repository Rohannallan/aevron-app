'use client'

import type { SignalOutput } from '@/app/agents/signal'
import type { DomainStanceMeta } from '@/lib/agents/domain-stance-meta'
import DomainStanceCue from './DomainStanceCue'

const SIGNAL_TYPE_CONFIG = {
  confirms: { color: '#34d399', bg: 'rgba(16,185,129,0.12)', border: 'rgba(16,185,129,0.3)', label: 'Confirms' },
  contradicts: { color: '#ef4444', bg: 'rgba(239,68,68,0.12)', border: 'rgba(239,68,68,0.3)', label: 'Contradicts' },
  reframes: { color: '#a78bfa', bg: 'rgba(139,92,246,0.12)', border: 'rgba(139,92,246,0.3)', label: 'Reframes' },
  extends: { color: '#fbbf24', bg: 'rgba(245,158,11,0.12)', border: 'rgba(245,158,11,0.3)', label: 'Extends' },
}

const STRENGTH_CONFIG = {
  strong: { color: '#34d399', bg: 'rgba(16,185,129,0.1)', label: 'Strong' },
  moderate: { color: '#f59e0b', bg: 'rgba(245,158,11,0.1)', label: 'Moderate' },
  weak: { color: '#64748b', bg: 'rgba(100,116,139,0.1)', label: 'Weak' },
}

export default function SignalOutputSection({
  output,
  domainMeta,
}: {
  output: SignalOutput
  domainMeta?: DomainStanceMeta | null
}) {
  const signalConfig = SIGNAL_TYPE_CONFIG[output.signal_type]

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
        Signal
      </p>

      <DomainStanceCue agentType="signal" meta={domainMeta} />

      {/* Signal type + pattern */}
      <div style={{
        padding: '16px 18px',
        borderRadius: 12,
        background: signalConfig.bg,
        border: `1px solid ${signalConfig.border}`,
        marginBottom: 16,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          <div style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 11,
            fontWeight: 600,
            color: '#64748b',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
          }}>
            Signal
          </div>
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            height: 22,
            padding: '0 10px',
            borderRadius: 11,
            background: signalConfig.bg,
            border: `1px solid ${signalConfig.border}`,
            color: signalConfig.color,
            fontSize: 11,
            fontWeight: 700,
            fontFamily: 'Inter, sans-serif',
            letterSpacing: '0.04em',
            textTransform: 'uppercase',
          }}>
            {signalConfig.label}
          </div>
        </div>
        <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 13, color: '#e2e8f0', lineHeight: 1.6, margin: 0 }}>
          {output.pattern}
        </p>
      </div>

      {/* Implication */}
      <div style={{
        padding: '12px 14px',
        borderRadius: 10,
        background: 'rgba(255,255,255,0.03)',
        border: '1px solid rgba(255,255,255,0.06)',
        marginBottom: 16,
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
          What this means
        </div>
        <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 13, color: '#e2e8f0', lineHeight: 1.5, margin: 0 }}>
          {output.implication}
        </p>
      </div>

      {/* Reframes */}
      {output.reframes.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <div style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 10,
            fontWeight: 600,
            color: '#475569',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            marginBottom: 10,
          }}>
            Ideas this reframes
          </div>
          {output.reframes.map((r, i) => {
            const strength = STRENGTH_CONFIG[r.strength]
            return (
              <div key={i} style={{
                padding: '12px 14px',
                borderRadius: 10,
                background: 'rgba(255,255,255,0.02)',
                border: '1px solid rgba(255,255,255,0.06)',
                marginBottom: 8,
              }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
                  <div style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: '#94a3b8', lineHeight: 1.4, flex: 1 }}>
                    &quot;{r.idea_content}&quot;
                  </div>
                  <div style={{
                    flexShrink: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    height: 18,
                    padding: '0 7px',
                    borderRadius: 9,
                    background: strength.bg,
                    color: strength.color,
                    fontSize: 9,
                    fontWeight: 600,
                    fontFamily: 'Inter, sans-serif',
                  }}>
                    {strength.label}
                  </div>
                </div>
                <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 13, color: '#e2e8f0', lineHeight: 1.5, margin: 0 }}>
                  {r.reframe}
                </p>
              </div>
            )
          })}
        </div>
      )}

      {/* Blind spot */}
      {output.blind_spot && (
        <div style={{
          padding: '12px 14px',
          borderRadius: 10,
          background: 'rgba(245,158,11,0.06)',
          border: '1px solid rgba(245,158,11,0.15)',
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
            Possible blind spot
          </div>
          <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 13, color: '#e2e8f0', lineHeight: 1.5, margin: 0 }}>
            {output.blind_spot}
          </p>
        </div>
      )}
    </div>
  )
}
