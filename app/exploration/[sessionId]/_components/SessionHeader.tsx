'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { motion } from 'framer-motion'
import type { ExplorationClientSession as ExplorationSession } from '@/lib/data/fetch-exploration-session'
import { variants } from '@/lib/animation-config'
import { colors, glass, radii } from '@/lib/design-tokens'
import { formatSessionStartedLabel } from '@/lib/exploration/memory-time'
import { isClosedSessionStatus } from '@/app/agents/explorer-types'
import {
  SESSION_IDLE_ABANDON_MS,
  SESSION_IDLE_PROPOSE_MS,
} from '@/lib/exploration/session-idle'
import { useSessionIdleEnd } from '@/lib/exploration/use-session-idle-end'
import { ExtractionReviewPanel } from '@/components/extraction-review/ExtractionReviewPanel'
import {
  pillViolet,
  pillMuted,
  applyPillVioletHover,
  resetPillVioletHover,
  applyPillMutedHover,
  resetPillMutedHover,
} from '@/lib/ui/pill-button'

interface SessionHeaderProps {
  session: ExplorationSession
  idea: { id: string; raw_content: string; themes: string[] | null } | null
  exchangeCount?: number
  /** Mobile only — opens the inquiry bottom sheet owned by the stage. */
  onOpenInquiry?: () => void
  inquiryOpen?: boolean
  sessionClosed: boolean
  onSessionClosed: () => void
  /** Pause idle while a turn is in flight so a long reply cannot burn the clock. */
  pauseIdle?: boolean
}

export default function SessionHeader({
  session,
  idea,
  exchangeCount = 0,
  onOpenInquiry,
  inquiryOpen = false,
  sessionClosed,
  onSessionClosed,
  pauseIdle = false,
}: SessionHeaderProps) {
  const [ending, setEnding] = useState(false)
  const [showClosingPrompt, setShowClosingPrompt] = useState(false)
  const [closingSource, setClosingSource] = useState<'user' | 'idle' | null>(null)
  const [isMobile, setIsMobile] = useState(false)

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768)
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [])

  useEffect(() => {
    if (!sessionClosed) return
    setShowClosingPrompt(false)
    setClosingSource(null)
  }, [sessionClosed])

  const entryAngle = session.entry_angle.trim()
  const ideaText = idea?.raw_content?.trim() ?? ''
  const showIdeaLine = Boolean(ideaText && ideaText !== entryAngle)
  const sessionKind = session.idea_id ? 'Development' : 'Exploration'
  const startedLabel = formatSessionStartedLabel(session.started_at)
  const exchangeLabel =
    exchangeCount === 0
      ? 'No exchanges yet'
      : exchangeCount === 1
        ? '1 exchange'
        : `${exchangeCount} exchanges`

  const completeEndSession = async (moved: 'yes' | 'no' | null) => {
    setShowClosingPrompt(false)
    setClosingSource(null)
    setEnding(true)
    try {
      const response = await fetch(`/api/exploration/sessions/${session.id}/end`, {
        method: 'POST',
      })
      if (!response.ok && response.status !== 409) {
        throw new Error('Failed to end session')
      }
      onSessionClosed()

      if (moved === 'yes' || moved === 'no') {
        void fetch(`/api/exploration/sessions/${session.id}/moved`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ moved }),
        }).catch((err) => {
          console.error('[SessionHeader] moved feedback:', err)
        })
      }
    } catch (err) {
      console.error('[SessionHeader] failed to end session:', err)
    } finally {
      setEnding(false)
    }
  }

  const dismissIdleProposal = () => {
    setShowClosingPrompt(false)
    setClosingSource(null)
  }

  const handleEndSessionClick = () => {
    if (ending || sessionClosed) return
    setClosingSource('user')
    setShowClosingPrompt(true)
  }

  const idleEnabled =
    !sessionClosed &&
    !ending &&
    !isClosedSessionStatus(session.status)

  useSessionIdleEnd({
    enabled: idleEnabled,
    idleProposalVisible: showClosingPrompt && closingSource === 'idle',
    pauseIdle: pauseIdle || (showClosingPrompt && closingSource === 'user'),
    onPropose: () => {
      if (ending || sessionClosed) return
      setClosingSource('idle')
      setShowClosingPrompt(true)
    },
    onContinue: dismissIdleProposal,
    onAbandon: () => {
      if (ending || sessionClosed) return
      void completeEndSession(null)
    },
  })

  if (isMobile) {
    return (
      <>
        {/* Floating pills — top left */}
        <div
          style={{
            position: 'fixed',
            top: 16,
            left: 16,
            zIndex: 50,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <Link
            href="/dashboard"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              height: 36,
              padding: '0 14px',
              borderRadius: 20,
              background: 'rgba(8,8,15,0.85)',
              border: '1px solid rgba(255,255,255,0.1)',
              color: 'rgba(232,232,242,0.7)',
              textDecoration: 'none',
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              fontWeight: 500,
              backdropFilter: 'blur(12px)',
              WebkitBackdropFilter: 'blur(12px)',
            }}
          >
            Dashboard
          </Link>
          {onOpenInquiry && (
            <button
              type="button"
              onClick={onOpenInquiry}
              aria-haspopup="dialog"
              aria-expanded={inquiryOpen}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                height: 36,
                padding: '0 14px',
                borderRadius: 20,
                background: 'rgba(8,8,15,0.85)',
                border: `1px solid rgba(${colors.accentRgb}, 0.28)`,
                color: '#c4b5fd',
                fontFamily: 'Inter, sans-serif',
                fontSize: 13,
                fontWeight: 500,
                cursor: 'pointer',
                backdropFilter: 'blur(12px)',
                WebkitBackdropFilter: 'blur(12px)',
              }}
            >
              Inquiry
            </button>
          )}
        </div>

        {/* Floating end button — top right */}
        {!sessionClosed && <button
          type="button"
          onClick={handleEndSessionClick}
          disabled={ending || showClosingPrompt}
          style={{
            position: 'fixed',
            top: 16,
            right: 16,
            zIndex: 50,
            height: 36,
            padding: '0 16px',
            borderRadius: 20,
            border: '1px solid rgba(239,68,68,0.35)',
            background: 'rgba(8,8,15,0.85)',
            color: '#f87171',
            fontSize: 13,
            fontFamily: 'Inter, sans-serif',
            fontWeight: 500,
            cursor: ending || showClosingPrompt ? 'default' : 'pointer',
            opacity: ending || showClosingPrompt ? 0.6 : 1,
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
          }}
        >
          {ending ? '· · ·' : 'End'}
        </button>}

        {sessionClosed && (
          <div style={{ position: 'fixed', top: 16, right: 16, zIndex: 50 }}>
            <ExtractionReviewPanel sessionId={session.id} ideaId={session.idea_id} />
          </div>
        )}

        {/* Closing prompt — slides up from top */}
        {showClosingPrompt && (
          <div
            data-closing-prompt
            data-closing-source={closingSource ?? 'user'}
            style={{
            position: 'fixed',
            top: 64,
            left: 16,
            right: 16,
            zIndex: 50,
            padding: '16px',
            borderRadius: 14,
            background: 'rgba(8,8,15,0.95)',
            border: '1px solid rgba(139,92,246,0.2)',
            backdropFilter: 'blur(16px)',
            WebkitBackdropFilter: 'blur(16px)',
          }}>
            <p style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 14,
              color: '#f0f0f8',
              lineHeight: 1.55,
              margin: '0 0 12px',
            }}>
              Where did this session take you?
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button
                type="button"
                disabled={ending}
                onClick={() => void completeEndSession('yes')}
                style={{
                  padding: '10px 16px',
                  borderRadius: 10,
                  border: '1px solid rgba(139,92,246,0.3)',
                  background: 'rgba(139,92,246,0.12)',
                  color: '#a78bfa',
                  fontSize: 13,
                  fontFamily: 'Inter, sans-serif',
                  cursor: ending ? 'default' : 'pointer',
                  textAlign: 'left',
                }}
              >
                Somewhere new — I think differently now
              </button>
              <button
                type="button"
                disabled={ending}
                onClick={() => void completeEndSession('no')}
                style={{
                  padding: '10px 16px',
                  borderRadius: 10,
                  border: '1px solid rgba(255,255,255,0.08)',
                  background: 'rgba(255,255,255,0.03)',
                  color: '#64748b',
                  fontSize: 13,
                  fontFamily: 'Inter, sans-serif',
                  cursor: ending ? 'default' : 'pointer',
                  textAlign: 'left',
                }}
              >
                Back where I started
              </button>
              <button
                type="button"
                onClick={() => void completeEndSession(null)}
                disabled={ending}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: '6px 0',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  color: '#334155',
                  cursor: ending ? 'default' : 'pointer',
                  textAlign: 'left',
                }}
              >
                Skip
              </button>
              {closingSource === 'idle' && (
                <button
                  type="button"
                  data-idle-keep-going
                  onClick={dismissIdleProposal}
                  disabled={ending}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: '6px 0',
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 12,
                    color: '#a78bfa',
                    cursor: ending ? 'default' : 'pointer',
                    textAlign: 'left',
                  }}
                >
                  Keep going
                </button>
              )}
            </div>
          </div>
        )}
      </>
    )
  }

  return (
    <>
      <motion.header
        initial={variants.fadeUp.initial}
        animate={variants.fadeUp.animate}
        transition={variants.fadeUp.transition}
        data-session-idle
        data-idle-propose-ms={SESSION_IDLE_PROPOSE_MS}
        data-idle-abandon-ms={SESSION_IDLE_ABANDON_MS}
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: 16,
          flexShrink: 0,
          minHeight: 56,
          padding: '14px 20px',
          ...glass.explorationSessionBar,
        }}
      >
        <Link
          href="/dashboard"
          style={{
            flexShrink: 0,
            marginTop: 4,
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            fontWeight: 500,
            color: 'rgba(232, 232, 242, 0.48)',
            textDecoration: 'none',
            padding: '6px 12px',
            borderRadius: radii.full,
            background: 'rgba(255, 255, 255, 0.03)',
            border: '1px solid rgba(255, 255, 255, 0.05)',
            transition: 'color 0.25s ease, background 0.25s ease, border-color 0.25s ease',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.color = colors.foregroundMuted
            e.currentTarget.style.background = 'rgba(255,255,255,0.06)'
            e.currentTarget.style.borderColor = 'rgba(255,255,255,0.08)'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.color = 'rgba(232, 232, 242, 0.48)'
            e.currentTarget.style.background = 'rgba(255, 255, 255, 0.03)'
            e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.05)'
          }}
        >
          Dashboard
        </Link>

        <motion.div
          initial={variants.fade.initial}
          animate={variants.fade.animate}
          transition={{ ...variants.fade.transition, delay: 0.06 }}
          style={{
            minWidth: 0,
            flex: 1,
            textAlign: 'left',
            padding: '0 8px 0 0',
          }}
        >
          <p
            style={{
              margin: '0 0 6px',
              fontFamily: 'Inter, sans-serif',
              fontSize: 10,
              fontWeight: 600,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              color: `rgba(${colors.accentRgb}, 0.42)`,
            }}
          >
            {sessionKind}
          </p>
          {showIdeaLine && (
            <p
              style={{
                margin: '0 0 6px',
                fontFamily: 'Inter, sans-serif',
                fontSize: 13,
                fontWeight: 500,
                color: colors.foregroundMuted,
                lineHeight: 1.35,
                display: '-webkit-box',
                WebkitLineClamp: 1,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
              }}
            >
              {ideaText}
            </p>
          )}
          <p
            style={{
              margin: 0,
              fontFamily: 'Inter, sans-serif',
              fontSize: 'clamp(14px, 3.5vw, 17px)',
              fontWeight: 600,
              color: colors.foreground,
              lineHeight: 1.45,
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}
          >
            {entryAngle}
          </p>
          <p
            style={{
              margin: '8px 0 0',
              fontFamily: 'Inter, sans-serif',
              fontSize: 11,
              color: 'rgba(232, 232, 242, 0.44)',
              lineHeight: 1.5,
            }}
          >
            {[startedLabel, exchangeLabel].filter(Boolean).join(' · ')}
          </p>
        </motion.div>

        {sessionClosed && (
          <div style={{ flexShrink: 0, marginTop: 2 }}>
            <ExtractionReviewPanel sessionId={session.id} ideaId={session.idea_id} />
          </div>
        )}

        {!sessionClosed && <button
          type="button"
          onClick={handleEndSessionClick}
          disabled={ending || showClosingPrompt}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '8px 18px',
            borderRadius: radii.full,
            border: `1px solid rgba(239, 68, 68, 0.3)`,
            background: 'rgba(239, 68, 68, 0.08)',
            color: '#f87171',
            fontSize: 12,
            fontFamily: 'Inter, sans-serif',
            fontWeight: 500,
            cursor: ending || showClosingPrompt ? 'default' : 'pointer',
            opacity: ending || showClosingPrompt ? 0.6 : 1,
            transition: 'all 0.25s ease',
            flexShrink: 0,
            marginTop: 2,
          }}
          onMouseEnter={(e) => {
            if (!ending && !showClosingPrompt) {
              e.currentTarget.style.background = 'rgba(239,68,68,0.15)'
              e.currentTarget.style.borderColor = 'rgba(239,68,68,0.5)'
              e.currentTarget.style.boxShadow = '0 0 12px rgba(239,68,68,0.15)'
            }
          }}
          onMouseLeave={(e) => {
            if (!ending && !showClosingPrompt) {
              e.currentTarget.style.background = 'rgba(239,68,68,0.08)'
              e.currentTarget.style.borderColor = 'rgba(239,68,68,0.3)'
              e.currentTarget.style.boxShadow = 'none'
            }
          }}
        >
          {ending ? '· · ·' : 'End Session'}
        </button>}
      </motion.header>

      {showClosingPrompt && (
        <div
          data-closing-prompt
          data-closing-source={closingSource ?? 'user'}
          style={{
            flexShrink: 0,
            margin: '0 20px 12px',
            padding: '16px 20px',
            borderRadius: radii.md,
            borderLeft: `3px solid rgba(${colors.accentRgb}, 0.5)`,
            ...glass.banner,
          }}
        >
          <p
            style={{
              fontFamily: 'JetBrains Mono, monospace',
              fontSize: 10,
              color: colors.accentRgb,
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              margin: '0 0 10px',
            }}
          >
            Before you go
          </p>
          <p
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 15,
              color: colors.foreground,
              lineHeight: 1.6,
              margin: '0 0 14px',
            }}
          >
            Where did this session take you?
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              style={{ ...pillViolet, padding: '8px 18px', fontSize: 13 }}
              disabled={ending}
              onClick={() => void completeEndSession('yes')}
              onMouseEnter={(e) => applyPillVioletHover(e.currentTarget)}
              onMouseLeave={(e) => resetPillVioletHover(e.currentTarget)}
            >
              Somewhere new — I think differently about this now
            </button>
            <button
              type="button"
              style={{ ...pillMuted, padding: '8px 18px', fontSize: 13 }}
              disabled={ending}
              onClick={() => void completeEndSession('no')}
              onMouseEnter={(e) => applyPillMutedHover(e.currentTarget)}
              onMouseLeave={(e) => resetPillMutedHover(e.currentTarget)}
            >
              Back where I started — the thinking didn&apos;t shift
            </button>
          </div>
          <button
            type="button"
            onClick={() => void completeEndSession(null)}
            disabled={ending}
            style={{
              marginTop: 12,
              fontFamily: 'Inter, sans-serif',
              fontSize: 12,
              color: colors.foregroundSubtle,
              cursor: ending ? 'default' : 'pointer',
              background: 'none',
              border: 'none',
              padding: 0,
            }}
          >
            Skip
          </button>
          {closingSource === 'idle' && (
            <button
              type="button"
              data-idle-keep-going
              onClick={dismissIdleProposal}
              disabled={ending}
              style={{
                marginTop: 12,
                marginLeft: 16,
                fontFamily: 'Inter, sans-serif',
                fontSize: 12,
                color: colors.accentLight,
                cursor: ending ? 'default' : 'pointer',
                background: 'none',
                border: 'none',
                padding: 0,
              }}
            >
              Keep going
            </button>
          )}
        </div>
      )}
    </>
  )
}
