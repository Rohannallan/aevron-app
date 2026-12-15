'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

type Props = {
  ideaId: string
  ideaContent: string
  gateStatus: string | null | undefined
  explorerPending?: boolean
  hasActiveSession?: boolean
  activeSessionId?: string | null
  onStarted: () => void
}

export default function DevelopFromCaptureSection({
  ideaId,
  ideaContent,
  gateStatus,
  explorerPending = false,
  hasActiveSession = false,
  activeSessionId = null,
  onStarted,
}: Props) {
  const router = useRouter()
  const [developLoading, setDevelopLoading] = useState(false)
  const [exploreLoading, setExploreLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const showExplorerNudge = explorerPending && gateStatus === 'EXPLORER'

  const description = showExplorerNudge
    ? hasActiveSession
      ? 'You have an Explorer session in progress. Continue thinking, or run output agents from what you have so far.'
      : 'You chose Explore for this capture. Start a session to think it through — output agents run when you end the session. Or develop directly from the capture.'
    : gateStatus === 'SILENT'
      ? 'Graph connections are ready. Run an output agent when you want structured analysis or development.'
      : 'Run output agents using your capture and any Explorer session on this idea.'

  async function handleDevelop() {
    if (developLoading || exploreLoading) return
    setDevelopLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/ideas/${ideaId}/run-orchestrate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        setError(data?.error ?? 'Could not start output agents')
        return
      }
      onStarted()
    } catch {
      setError('Could not start output agents')
    } finally {
      setDevelopLoading(false)
    }
  }

  async function handleExplore() {
    if (developLoading || exploreLoading) return
    setExploreLoading(true)
    setError(null)
    try {
      if (hasActiveSession && activeSessionId) {
        router.push(`/exploration/${activeSessionId}`)
        return
      }

      const res = await fetch('/api/exploration/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idea_id: ideaId,
          entry_angle: ideaContent.slice(0, 500),
          entry_type: 'angle',
          auto_start: true,
        }),
      })
      if (!res.ok) {
        setError('Could not start Explorer session')
        return
      }
      const data = (await res.json()) as { session_id: string }
      router.push(`/exploration/${data.session_id}`)
    } catch {
      setError('Could not start Explorer session')
    } finally {
      setExploreLoading(false)
    }
  }

  const sectionTitle = showExplorerNudge ? 'Explore first' : 'Output agents'
  const developLabel = showExplorerNudge ? 'Develop from capture' : 'Develop from capture'

  return (
    <div
      style={{
        marginTop: 24,
        padding: '16px 18px',
        borderRadius: 12,
        background: showExplorerNudge
          ? 'rgba(236, 72, 153, 0.06)'
          : 'rgba(139, 92, 246, 0.06)',
        border: showExplorerNudge
          ? '1px solid rgba(236, 72, 153, 0.22)'
          : '1px solid rgba(139, 92, 246, 0.18)',
      }}
    >
      <div
        style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 11,
          fontWeight: 600,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          color: showExplorerNudge ? '#f472b6' : '#a78bfa',
          marginBottom: 8,
        }}
      >
        {sectionTitle}
      </div>
      <p
        style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 13,
          color: '#94a3b8',
          lineHeight: 1.55,
          margin: '0 0 14px',
        }}
      >
        {description}
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {showExplorerNudge ? (
          <button
            type="button"
            onClick={() => void handleExplore()}
            disabled={developLoading || exploreLoading}
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 12,
              fontWeight: 500,
              color: exploreLoading ? 'rgba(244,114,182,0.5)' : '#f1f5f9',
              background: exploreLoading
                ? 'rgba(236,72,153,0.08)'
                : 'rgba(236,72,153,0.18)',
              border: '1px solid rgba(236,72,153,0.35)',
              borderRadius: 8,
              padding: '8px 14px',
              cursor: developLoading || exploreLoading ? 'not-allowed' : 'pointer',
            }}
          >
            {exploreLoading
              ? 'Starting…'
              : hasActiveSession
                ? 'Continue Explorer'
                : 'Start Explorer'}
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => void handleDevelop()}
          disabled={developLoading || exploreLoading}
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            fontWeight: 500,
            color: developLoading ? 'rgba(167,139,250,0.5)' : '#f1f5f9',
            background: developLoading
              ? 'rgba(139,92,246,0.08)'
              : 'rgba(139,92,246,0.18)',
            border: '1px solid rgba(139,92,246,0.35)',
            borderRadius: 8,
            padding: '8px 14px',
            cursor: developLoading || exploreLoading ? 'not-allowed' : 'pointer',
          }}
        >
          {developLoading ? 'Starting…' : developLabel}
        </button>
      </div>
      {error ? (
        <p
          style={{
            margin: '10px 0 0',
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: '#f87171',
          }}
        >
          {error}
        </p>
      ) : null}
    </div>
  )
}
