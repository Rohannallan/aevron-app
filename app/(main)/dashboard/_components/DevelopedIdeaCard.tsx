'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { logBehavioralEvent } from '@/lib/behavioral-events'
import { createClient } from '@/lib/supabase/client'
import {
  applyPillMutedHover,
  applyPillVioletHover,
  pillMuted,
  pillViolet,
  resetPillMutedHover,
  resetPillVioletHover,
} from '@/lib/ui/pill-button'
import { glass } from '@/lib/design-tokens'
import ConnectionsPopover from './ConnectionsPopover'
import DevelopedIdeaCardPreview from './DevelopedIdeaCardPreview'
import IdeaPanel from './IdeaPanel'
import type { IdeaData } from './types'

type Props = {
  idea: IdeaData
  allIdeas: IdeaData[]
  isConnectionsOpen: boolean
  onToggleConnections: () => void
  onCloseConnections: () => void
  feedbackActive: boolean
  walkthroughTarget?: boolean
}

export default function DevelopedIdeaCard({
  idea,
  allIdeas,
  feedbackActive,
  isConnectionsOpen,
  onToggleConnections,
  onCloseConnections,
  walkthroughTarget = false,
}: Props) {
  const router = useRouter()
  const [selectedPanelIdea, setSelectedPanelIdea] = useState<IdeaData | null>(null)
  const [isPanelOpen, setIsPanelOpen] = useState(false)
  const [isHovered, setIsHovered] = useState(false)
  const [explorationLoading, setExplorationLoading] = useState<string | null>(null)
  const connectionsButtonRef = useRef<HTMLButtonElement>(null)
  const connectionCount = idea.connectionCount

  useEffect(() => {
    if (!isPanelOpen || !selectedPanelIdea?.id) return
    const supabase = createClient()
    void logBehavioralEvent(supabase, {
      eventType: 'opened_development',
      ideaId: selectedPanelIdea.id,
      metadata: { source: 'developed_card' },
    })
  }, [isPanelOpen, selectedPanelIdea?.id])

  const handleStartSession = async () => {
    if (!idea?.id) return
    setExplorationLoading('explore')
    try {
      const response = await fetch('/api/exploration/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idea_id: idea.id,
          entry_angle: idea.raw_content,
          entry_type: 'free',
        }),
      })
      if (!response.ok) throw new Error('Failed to start session')
      const data = await response.json()
      router.push(`/exploration/${data.session_id}`)
    } catch (err) {
      console.error('[DevelopedIdeaCard] failed to start exploration session:', err)
      setExplorationLoading(null)
    }
  }

  return (
    <>
      <div
      data-walkthrough={walkthroughTarget ? 'developed-idea' : undefined}
      className="developed-card developed-card-mobile"
      style={{
        width: 440,
        flexShrink: 0,
        minHeight: 220,
        ...glass.panel,
        border: '1px solid rgba(255,255,255,0.039)',
        borderTop: `1px solid ${isHovered ? 'rgba(139,92,246,0.26)' : 'rgba(139,92,246,0.16)'}`,
        borderRadius: 14,
        boxShadow: 'none',
        padding: 20,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
      }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      >
        {/* Top row */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
          {(idea.is_parent === true || idea.is_child === true) && idea.project_name && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                alignSelf: 'flex-start',
                background: 'rgba(139, 92, 246, 0.08)',
                color: 'rgba(139, 92, 246, 0.7)',
                fontSize: 9,
                fontWeight: 600,
                letterSpacing: '1.5px',
                textTransform: 'uppercase',
                padding: '2px 8px',
                borderRadius: 20,
                fontFamily: 'Inter, sans-serif',
                marginBottom: 4,
              }}
            >
              {idea.project_name}
            </span>
          )}
          <p className="developed-card-title" style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 15,
            fontWeight: 600,
            color: '#e8e8f2',
            flex: 1,
            margin: 0,
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}>
            {idea.raw_content}
          </p>
        </div>

        <DevelopedIdeaCardPreview idea={idea} />

        {/* Bottom row */}
        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 0 }}>
          <div className="developed-card-actions" style={{ display: 'flex', flexWrap: 'nowrap', gap: 6 }}>
          <button
            type="button"
            className="btn-press"
            onClick={() => {
              setSelectedPanelIdea(idea)
              setIsPanelOpen(true)
            }}
            style={{ ...pillViolet, padding: '5px 11px', fontSize: 11 }}
            onMouseEnter={(e) => applyPillVioletHover(e.currentTarget)}
            onMouseLeave={(e) => resetPillVioletHover(e.currentTarget)}
          >
            Read output
          </button>

            <button
              type="button"
              className="btn-press"
              ref={connectionsButtonRef}
              onClick={onToggleConnections}
              style={{ ...pillMuted, padding: '5px 11px', fontSize: 11 }}
              onMouseEnter={(e) => applyPillMutedHover(e.currentTarget)}
              onMouseLeave={(e) => resetPillMutedHover(e.currentTarget)}
            >
              {connectionCount > 0
                ? `View connections (${connectionCount})`
                : 'View connections'}
            </button>

            <button
              type="button"
              onClick={handleStartSession}
              disabled={explorationLoading === 'explore'}
              style={{
                ...pillMuted,
                padding: '5px 11px',
                fontSize: 11,
                cursor: explorationLoading === 'explore' ? 'default' : 'pointer',
                opacity: explorationLoading === 'explore' ? 0.6 : 1,
              }}
              onMouseEnter={(e) => {
                if (explorationLoading !== 'explore') applyPillMutedHover(e.currentTarget)
              }}
              onMouseLeave={(e) => {
                if (explorationLoading !== 'explore') resetPillMutedHover(e.currentTarget)
              }}
            >
              {explorationLoading === 'explore' ? '· · ·' : 'Explore'}
            </button>
          </div>
        </div>
      </div>

      <IdeaPanel
        idea={selectedPanelIdea}
        isOpen={isPanelOpen}
        onClose={() => setIsPanelOpen(false)}
        feedbackActive={feedbackActive}
      />

      <ConnectionsPopover
        isOpen={isConnectionsOpen}
        ideaId={idea.id}
        connections={idea.connections}
        anchorRef={connectionsButtonRef}
        onOpenPanel={(ideaId) => {
          const nextIdea = allIdeas.find(item => item.id === ideaId)
          if (nextIdea) {
            setSelectedPanelIdea(nextIdea)
            setIsPanelOpen(true)
          }
        }}
        onClose={onCloseConnections}
      />
    </>
  )
}
