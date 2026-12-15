'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { motion } from 'framer-motion'
import { RelativeTime } from '@/components/ClientTime'
import { staggerItem } from '@/lib/animation-config'
import { colors, glass, shadows } from '@/lib/design-tokens'
import { stripAtMarkersFromContent } from '@/lib/entities/mention-text'
import { Share2Icon, Trash2Icon } from './Icons'
import type { IdeaData } from './types'

type Props = {
  idea: IdeaData
  index?: number
  onClick: (idea: IdeaData) => void
  onConnectionClick?: (idea: IdeaData, anchor: HTMLElement) => void
  onRequestDelete?: (idea: IdeaData) => void
}

export default function IdeaCard({
  idea,
  index = 0,
  onClick,
  onConnectionClick,
  onRequestDelete,
}: Props) {
  const router = useRouter()
  const [explorationLoading, setExplorationLoading] = useState(false)
  const [meridianLoading, setMeridianLoading] =
    useState<'develop' | 'explore' | null>(null)
  const [showDistressAck, setShowDistressAck] =
    useState<'develop' | 'explore' | null>(null)
  const connectionBtnRef = useRef<HTMLDivElement>(null)
  const connectionCount = idea.connectionCount
  const tags = idea.themes ?? []
  const shownTags = tags.slice(0, 3)
  const extraTags = tags.length - 3
  const findingConnections =
    (idea.status === 'tagged' || idea.status === 'connecting') &&
    connectionCount === 0
  const isHeld = idea.status === 'held'
  const isExplorerGated = idea.output_agent_gate?.status === 'EXPLORER'
  const showExplorerPendingNudge =
    isExplorerGated &&
    (idea.status === 'connected' || idea.status === 'held' || idea.status === 'tagged')
  const exploreLabel = explorationLoading
    ? '· · ·'
    : isExplorerGated
      ? 'Open Explorer'
      : 'Explore'


  async function handleMeridian(path: 'develop' | 'explore') {
    setMeridianLoading(path)
    try {
      const res = await fetch('/api/meridian', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ideaId: idea.id, path }),
      })
      const data = await res.json()
      if (!data.ok) throw new Error(data.error)

      if (path === 'explore') {
        const sessionRes = await fetch('/api/exploration/sessions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            idea_id: idea.id,
            entry_angle: idea.raw_content,
            entry_type: 'angle',
          }),
        })
        const sessionData = await sessionRes.json()
        if (sessionData.session_id) {
          window.location.href = `/exploration/${sessionData.session_id}`
        }
      }
    } catch (e) {
      console.error('[IdeaCard] meridian failed:', e)
    } finally {
      setMeridianLoading(null)
    }
  }

  function handleMeridianWithAck(path: 'develop' | 'explore') {
    setShowDistressAck(path)
  }

  const handleExplore = async (e: React.MouseEvent) => {
    e.stopPropagation()
    if (explorationLoading) return
    setExplorationLoading(true)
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
      console.error('[IdeaCard] failed to start exploration session:', err)
      setExplorationLoading(false)
    }
  }

  return (
    <motion.div
      className="idea-card"
      layout
      variants={staggerItem()}
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, margin: '0px 0px -40px 0px' }}
      transition={{ delay: Math.min(index * 0.04, 0.24) }}
      whileHover={{
        y: -2,
        borderColor: colors.borderStrong,
        background: 'rgba(255, 255, 255, 0.055)',
      }}
      whileTap={{ y: 0, scale: 0.99 }}
      onClick={() => onClick(idea)}
      style={{
        position: 'relative',
        borderRadius: 12,
        padding: 20,
        cursor: 'pointer',
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        ...glass.subtle,
        border: '1px solid rgba(255,255,255,0.052)',
      }}
    >
      {idea.is_parent === true && idea.project_name && (
        <div style={{
          display: 'flex', alignItems: 'center',
          gap: 6, marginBottom: 6
        }}>
          <div style={{
            width: 8, height: 8,
            background: 'rgba(139, 92, 246, 0.8)',
            borderRadius: 2,
            flexShrink: 0
          }} />
          <span style={{
            fontSize: 9, fontWeight: 700,
            letterSpacing: 2,
            textTransform: 'uppercase',
            color: 'rgba(139, 92, 246, 1.0)'
          }}>
            {idea.project_name}
          </span>
          <span style={{
            fontSize: 9,
            color: 'rgba(139, 92, 246, 0.5)',
            fontWeight: 400
          }}>
            Project
          </span>
        </div>
      )}
      {idea.is_child === true && idea.project_name && (
        <span style={{
          fontSize: 9, fontWeight: 600,
          letterSpacing: 1.5,
          textTransform: 'uppercase',
          color: 'rgba(139, 92, 246, 0.5)',
          marginBottom: 4,
          display: 'block',
          paddingLeft: 8
        }}>
          · {idea.project_name}
        </span>
      )}

      {/* Title */}
      <p style={{
        fontFamily: 'Inter, sans-serif',
        fontSize: 14,
        fontWeight: 500,
        color: colors.foreground,
        margin: 0,
        display: '-webkit-box',
        WebkitLineClamp: 2,
        WebkitBoxOrient: 'vertical',
        overflow: 'hidden',
        lineHeight: 1.5,
      }}>
        {stripAtMarkersFromContent(idea.raw_content)}
      </p>

      {showExplorerPendingNudge && (
        <p style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 11,
          color: '#f472b6',
          margin: '6px 0 0',
          lineHeight: 1.4,
        }}>
          Explore pending — open Explorer or develop from the idea panel.
        </p>
      )}

      {isHeld && (
        <p style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 11,
          color: '#8b5cf6',
          margin: '6px 0 0',
          lineHeight: 1.4,
        }}>
          Aevron paused — this thought needs your direction.
        </p>
      )}

      {findingConnections && (
        <p style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 11,
          color: colors.foregroundSubtle,
          margin: '6px 0 0',
          lineHeight: 1.4,
        }}>
          Finding connections…
        </p>
      )}

      {/* Tags */}
      {shownTags.length > 0 && (
        <motion.div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 6,
            marginTop: 10,
          }}
        >
          {shownTags.map(tag => (
            <span key={tag} style={{
              background: 'rgba(139, 92, 246, 0.12)',
              border: '1px solid rgba(139, 92, 246, 0.2)',
              borderRadius: 999,
              padding: '2px 8px',
              fontFamily: 'Inter, sans-serif',
              fontSize: 10,
              color: colors.accentLight,
            }}>
              {tag}
            </span>
          ))}
          {extraTags > 0 && (
            <span style={{
              background: 'rgba(139, 92, 246, 0.12)',
              border: '1px solid rgba(139, 92, 246, 0.2)',
              borderRadius: 999,
              padding: '2px 8px',
              fontFamily: 'Inter, sans-serif',
              fontSize: 10,
              color: colors.accentLight,
            }}>
              +{extraTags}
            </span>
          )}
        </motion.div>
      )}

      {isHeld && showDistressAck && (
        <div
          onClick={e => e.stopPropagation()}
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(10,10,20,0.96)',
            borderRadius: 12,
            padding: '20px 20px 16px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            zIndex: 10,
          }}
        >
          <p style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: 'rgba(255,255,255,0.7)',
            lineHeight: 1.65,
            margin: 0,
          }}>
            Before we continue — if you are going through
            a difficult time, please consider speaking with
            someone you trust or a mental health professional.
            Aevron can help you think, but it cannot replace
            human support.
          </p>
          <div style={{
            display: 'flex',
            gap: 8,
            marginTop: 16,
          }}>
            <button
              type="button"
              onClick={() => {
                setShowDistressAck(null)
                handleMeridian(showDistressAck)
              }}
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 11,
                color: '#8b5cf6',
                background: 'rgba(139,92,246,0.08)',
                border: '1px solid rgba(139,92,246,0.2)',
                borderRadius: 6,
                padding: '4px 10px',
                cursor: 'pointer',
              }}
            >
              Continue anyway
            </button>
            <button
              type="button"
              onClick={() => setShowDistressAck(null)}
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 11,
                color: 'rgba(255,255,255,0.4)',
                background: 'transparent',
                border: '1px solid rgba(255,255,255,0.08)',
                borderRadius: 6,
                padding: '4px 10px',
                cursor: 'pointer',
              }}
            >
              Not now
            </button>
          </div>
        </div>
      )}

      {/* Bottom row */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: 'auto',
        paddingTop: 12,
      }}>
        <RelativeTime
          date={idea.created_at}
          style={{
            fontFamily: 'JetBrains Mono, monospace',
            fontSize: 11,
            color: colors.foregroundSubtle,
          }}
        />
        <motion.div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {isHeld && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  handleMeridianWithAck('develop')
                }}
                disabled={meridianLoading !== null}
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 11,
                  color: meridianLoading === 'develop'
                    ? 'rgba(139,92,246,0.4)'
                    : '#8b5cf6',
                  background: 'rgba(139,92,246,0.08)',
                  border: '1px solid rgba(139,92,246,0.2)',
                  borderRadius: 6,
                  padding: '4px 10px',
                  cursor: meridianLoading !== null
                    ? 'not-allowed'
                    : 'pointer',
                }}
              >
                {meridianLoading === 'develop' ? '···' : 'Develop it'}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  handleMeridianWithAck('explore')
                }}
                disabled={meridianLoading !== null}
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 11,
                  color: meridianLoading === 'explore'
                    ? 'rgba(139,92,246,0.4)'
                    : 'rgba(255,255,255,0.5)',
                  background: 'transparent',
                  border: '1px solid rgba(255,255,255,0.1)',
                  borderRadius: 6,
                  padding: '4px 10px',
                  cursor: meridianLoading !== null
                    ? 'not-allowed'
                    : 'pointer',
                }}
              >
                {meridianLoading === 'explore' ? '···' : 'Explore with Aevron'}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleExplore}
            disabled={explorationLoading}
            style={{
              display: 'flex',
              alignItems: 'center',
              padding: '2px 8px',
              borderRadius: 6,
              border: '1px solid rgba(139,92,246,0.2)',
              background: 'rgba(139,92,246,0.06)',
              color: explorationLoading ? 'rgba(167,139,250,0.4)' : 'rgba(167,139,250,0.7)',
              fontSize: 11,
              fontFamily: 'Inter, sans-serif',
              cursor: explorationLoading ? 'default' : 'pointer',
              transition: 'all 0.15s',
            }}
            onMouseEnter={e => {
              if (!explorationLoading) {
                e.currentTarget.style.background = 'rgba(139,92,246,0.12)'
                e.currentTarget.style.borderColor = 'rgba(139,92,246,0.35)'
                e.currentTarget.style.color = '#a78bfa'
              }
            }}
            onMouseLeave={e => {
              if (!explorationLoading) {
                e.currentTarget.style.background = 'rgba(139,92,246,0.06)'
                e.currentTarget.style.borderColor = 'rgba(139,92,246,0.2)'
                e.currentTarget.style.color = 'rgba(167,139,250,0.7)'
              }
            }}
          >
            {exploreLabel}
          </button>
          {connectionCount > 0 ? (
            <motion.div
              ref={connectionBtnRef}
              className="idea-card-conn"
              onClick={e => {
                e.stopPropagation()
                onConnectionClick?.(idea, e.currentTarget)
              }}
              whileHover={{ background: 'rgba(139,92,246,0.1)' }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
                padding: '2px 4px',
                borderRadius: 4,
              }}
            >
              <Share2Icon size={12} color={colors.accent} />
              <span style={{
                fontFamily: 'JetBrains Mono, monospace',
                fontSize: 11,
                color: colors.accent,
              }}>
                {connectionCount}
              </span>
            </motion.div>
          ) : (
            <div className="idea-card-conn" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <Share2Icon size={12} color="rgba(232, 232, 242, 0.25)" />
              <span style={{
                fontFamily: 'JetBrains Mono, monospace',
                fontSize: 11,
                color: 'rgba(232, 232, 242, 0.25)',
              }}>
                {connectionCount}
              </span>
            </div>
          )}
          {onRequestDelete && (
            <button
              type="button"
              className="btn-press"
              title="Delete thought"
              aria-label="Delete thought"
              onClick={e => {
                e.stopPropagation()
                onRequestDelete(idea)
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 4,
                border: 'none',
                borderRadius: 6,
                background: 'transparent',
                cursor: 'pointer',
                color: 'rgba(232, 232, 242, 0.35)',
              }}
              onMouseEnter={e => {
                e.currentTarget.style.color = '#f87171'
                e.currentTarget.style.background = 'rgba(248,113,113,0.08)'
              }}
              onMouseLeave={e => {
                e.currentTarget.style.color = 'rgba(232, 232, 242, 0.35)'
                e.currentTarget.style.background = 'transparent'
              }}
            >
              <Trash2Icon size={14} color="currentColor" />
            </button>
          )}
        </motion.div>
      </div>
    </motion.div>
  )
}
