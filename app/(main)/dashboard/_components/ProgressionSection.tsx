'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { getNextAgentOptions } from '@/lib/agents/progression'
import type { NextAgentOption } from '@/lib/agents/progression'

const AGENT_POLL_MS = 5000
const AGENT_POLL_TIMEOUT_MS = 180_000

const AGENT_COLORS: Record<string, { bg: string; border: string; color: string }> = {
  validator: { bg: 'rgba(16,185,129,0.08)', border: 'rgba(16,185,129,0.2)', color: '#34d399' },
  advisor: { bg: 'rgba(245,158,11,0.08)', border: 'rgba(245,158,11,0.2)', color: '#fbbf24' },
  analyst: { bg: 'rgba(20,184,166,0.08)', border: 'rgba(20,184,166,0.2)', color: '#2dd4bf' },
  executor: { bg: 'rgba(249,115,22,0.08)', border: 'rgba(249,115,22,0.2)', color: '#fb923c' },
  explainer: { bg: 'rgba(59,130,246,0.08)', border: 'rgba(59,130,246,0.2)', color: '#60a5fa' },
  developer: { bg: 'rgba(139,92,246,0.08)', border: 'rgba(139,92,246,0.2)', color: '#a78bfa' },
  explorer: { bg: 'rgba(236,72,153,0.08)', border: 'rgba(236,72,153,0.2)', color: '#f472b6' },
}

interface Props {
  ideaId: string
  /** Latest progression step from DB — used to detect completion, not display agent badge */
  latestProgressionAgent: string | null
  output: Record<string, unknown> | null
  onAgentStarted: (agent: string) => void
  onRefresh: () => void
}

export default function ProgressionSection({
  ideaId,
  latestProgressionAgent,
  output,
  onAgentStarted,
  onRefresh,
}: Props) {
  const router = useRouter()
  const [running, setRunning] = useState<string | null>(null)
  const [pendingAgent, setPendingAgent] = useState<string | null>(null)
  const [pollTimedOut, setPollTimedOut] = useState(false)

  const options = getNextAgentOptions(latestProgressionAgent, output)

  useEffect(() => {
    if (!pendingAgent) return
    if (latestProgressionAgent === pendingAgent) {
      setPendingAgent(null)
      setRunning(null)
      setPollTimedOut(false)
    }
  }, [latestProgressionAgent, pendingAgent])

  useEffect(() => {
    if (!pendingAgent) return

    const pollId = window.setInterval(() => {
      onRefresh()
    }, AGENT_POLL_MS)

    const timeoutId = window.setTimeout(() => {
      setPendingAgent(null)
      setRunning(null)
      setPollTimedOut(true)
    }, AGENT_POLL_TIMEOUT_MS)

    return () => {
      window.clearInterval(pollId)
      window.clearTimeout(timeoutId)
    }
  }, [pendingAgent, onRefresh])

  if (options.length === 0) return null

  async function handleOption(option: NextAgentOption) {
    if (running) return

    if (option.agent === 'explorer') {
      setRunning('explorer')
      try {
        const res = await fetch('/api/exploration/sessions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            idea_id: ideaId,
            entry_angle: 'Explore this idea further',
            entry_type: 'angle',
            auto_start: true,
          }),
        })
        if (res.ok) {
          const data = (await res.json()) as { session_id: string }
          router.push(`/exploration/${data.session_id}`)
        }
      } catch {
        // Silent fail — user can retry
      } finally {
        setRunning(null)
      }
      return
    }

    setRunning(option.agent)
    setPollTimedOut(false)

    try {
      const res = await fetch(`/api/ideas/${ideaId}/run-agent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agent: option.agent }),
      })

      if (res.ok) {
        onAgentStarted(option.agent)
        setPendingAgent(option.agent)
        onRefresh()
      } else {
        setRunning(null)
      }
    } catch {
      setRunning(null)
    }
  }

  return (
    <div
      style={{
        marginTop: 32,
        paddingTop: 24,
        borderTop: '1px solid rgba(255,255,255,0.05)',
      }}
    >
      <div
        style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 11,
          fontWeight: 600,
          color: '#334155',
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          marginBottom: 14,
        }}
      >
        What next?
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {options.map((option) => {
          const colors = AGENT_COLORS[option.agent] ?? AGENT_COLORS.developer
          const isRunning = running === option.agent
          const isPending = pendingAgent === option.agent

          return (
            <button
              key={option.agent}
              type="button"
              onClick={() => handleOption(option)}
              disabled={!!running}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 16px',
                background: isPending ? colors.bg : 'rgba(255,255,255,0.02)',
                border: `1px solid ${isPending ? colors.border : 'rgba(255,255,255,0.06)'}`,
                borderRadius: 10,
                cursor: running ? 'default' : 'pointer',
                textAlign: 'left',
                transition: 'all 150ms',
                opacity: running && running !== option.agent ? 0.4 : 1,
              }}
              onMouseEnter={(e) => {
                if (!running) {
                  e.currentTarget.style.background = colors.bg
                  e.currentTarget.style.borderColor = colors.border
                }
              }}
              onMouseLeave={(e) => {
                if (!running && !isPending) {
                  e.currentTarget.style.background = 'rgba(255,255,255,0.02)'
                  e.currentTarget.style.borderColor = 'rgba(255,255,255,0.06)'
                }
              }}
            >
              <div>
                <div
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 13,
                    fontWeight: 600,
                    color: isPending ? colors.color : '#e2e8f0',
                    marginBottom: 3,
                  }}
                >
                  {option.label}
                </div>
                <div
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 12,
                    color: '#475569',
                  }}
                >
                  {option.reason}
                </div>
              </div>

              {isRunning ? (
                <div
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 11,
                    color: colors.color,
                    whiteSpace: 'nowrap',
                    marginLeft: 12,
                  }}
                >
                  Running...
                </div>
              ) : (
                <div
                  style={{
                    color: '#334155',
                    marginLeft: 12,
                    fontSize: 14,
                  }}
                >
                  →
                </div>
              )}
            </button>
          )
        })}
      </div>

      {pendingAgent && (
        <p
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: '#475569',
            marginTop: 12,
            textAlign: 'center',
          }}
        >
          Aevron is working on it — output will appear when ready (usually 1–2 minutes).
        </p>
      )}

      {pollTimedOut && (
        <p
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: '#fb923c',
            marginTop: 12,
            textAlign: 'center',
          }}
        >
          This is taking longer than expected. Try again, or check back in a moment.
        </p>
      )}
    </div>
  )
}
