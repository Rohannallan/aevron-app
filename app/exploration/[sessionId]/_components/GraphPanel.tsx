'use client'

import { colors, mind } from '@/lib/design-tokens'

import { useEffect, useMemo, useState } from 'react'
// `initial` fires only on mount, and the feed's AnimatePresence has
// initial={false}, so entry animation needs no previous-id bookkeeping.
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion'
import { createClient } from '@/lib/supabase/client'
import type { ExplorationClientSession as ExplorationSession } from '@/lib/data/fetch-exploration-session'
import { springs, variants } from '@/lib/animation-config'
import type { CognitiveSignal } from '@/lib/exploration/cognitive-signals'
import { buildMemoryTimelineLines } from '@/lib/exploration/memory-time'
import { explorerCopy } from '@/lib/exploration/explorer-vocabulary'
import { getSignalHierarchy, hierarchySortWeight } from '@/lib/exploration/signal-hierarchy'
import { fetchIdeasWithContradictionEdges } from '@/lib/exploration/idea-retrieval-stats'
import {
  enrichSignalsWithSurprises,
  surpriseAccent,
  surpriseGlow,
  type SignalSurprise,
} from '@/lib/exploration/signal-surprise'
import type { RetrievedIdeaRef } from '@/lib/exploration/retrieved-ideas'
import InquiryLedgerPanel from './InquiryLedgerPanel'

const EMPTY_CHALLENGED_IDS = new Set<string>()

interface GraphPanelProps {
  session: ExplorationSession
  ideas: RetrievedIdeaRef[]
  signals: CognitiveSignal[]
  hoverMode?: boolean
  confidence?: number
  currentTurn?: number
  isStreamingTurn?: boolean
  isSending?: boolean
  /** Live prep status from Explorer (finance search, pack, write). */
  prepStatus?: string | null
  pollEnabled?: boolean
  className?: string
  onReferencedIdsChange?: (ids: string[]) => void
  onIdeaClick?: (ideaId: string) => void
  highlightedIdeaId?: string | null
  /** Idea ids that have a transcript anchor. Others are not buttons. */
  anchoredIdeaIds?: ReadonlySet<string>
  onOpenTurn?: (turn: number) => void
}

const cardTransition = {
  layout: springs.iosQuick,
  opacity: { duration: 0.42, ease: [0.25, 0.1, 0.25, 1] },
  y: springs.iosQuick,
  scale: springs.iosQuick,
} as const

const cardEnter = { opacity: 0, y: 12, scale: 0.99 }
const cardExit = { opacity: 0, y: -6, scale: 0.995, transition: springs.iosQuick }

function RelevanceStars({ count }: { count: number }) {
  return (
    <span
      aria-label={`${count} of 5 relevance`}
      style={{
        fontSize: 8,
        letterSpacing: 0.5,
        lineHeight: 1,
        color: mind.glow(0.45),
      }}
    >
      {'★'.repeat(count)}
      <span style={{ color: 'rgba(255,255,255,0.12)' }}>{'☆'.repeat(5 - count)}</span>
    </span>
  )
}

function SignalTierIcon({ tier }: { tier: 'primary' | 'pattern' | 'tension' }) {
  const color =
    tier === 'tension'
      ? 'rgba(251, 113, 133, 0.85)'
      : tier === 'primary'
        ? mind.glow(0.75)
        : 'rgba(196, 181, 253, 0.7)'

  if (tier === 'tension') {
    return (
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" aria-hidden>
        <path d="M12 3v18M5 8l14 8M19 8L5 16" strokeLinecap="round" />
      </svg>
    )
  }

  if (tier === 'pattern') {
    return (
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" aria-hidden>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )
  }

  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" aria-hidden>
      <path d="M12 2l2.4 7.4H22l-6 4.6 2.3 7L12 16.8 5.7 21l2.3-7-6-4.6h7.6L12 2z" strokeLinejoin="round" />
    </svg>
  )
}

function SignalSurpriseBanner({ surprise }: { surprise: SignalSurprise }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          marginBottom: surprise.detail ? 4 : 0,
        }}
      >
        <motion.span
          aria-hidden
          animate={{ opacity: [0.4, 1, 0.4], scale: [0.9, 1.05, 0.9] }}
          transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
          style={{
            width: 7,
            height: 7,
            borderRadius: '50%',
            background: surpriseAccent(surprise.tone),
            boxShadow: `0 0 10px ${surpriseGlow(surprise.tone, 0.4)}`,
            flexShrink: 0,
          }}
        />
        <p
          style={{
            ...mind.label,
            margin: 0,
            fontSize: 9,
            color: surpriseAccent(surprise.tone),
            letterSpacing: '0.1em',
          }}
        >
          {surprise.headline}
        </p>
      </div>
      {surprise.detail && (
        <p
          style={{
            margin: 0,
            fontSize: 11,
            color: mind.greyMuted,
            lineHeight: 1.5,
            paddingLeft: 15,
          }}
        >
          {surprise.detail}
        </p>
      )}
    </div>
  )
}

function SignalCardHeader({ signal }: { signal: CognitiveSignal }) {
  const hierarchy = getSignalHierarchy(signal)

  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 5 }}>
        <SignalTierIcon tier={hierarchy.tier} />
        <p
          style={{
            ...mind.label,
            margin: 0,
            fontSize: 8,
            color: hierarchy.accent,
            letterSpacing: '0.08em',
          }}
        >
          {hierarchy.tierLabel}
        </p>
        {hierarchy.stars != null && <RelevanceStars count={hierarchy.stars} />}
      </div>
      <p style={{ ...mind.label, margin: 0, fontSize: 9, color: mind.greyMuted }}>
        {hierarchy.kindLabel}
      </p>
    </div>
  )
}

function DotSignalBar({ percent }: { percent: number }) {
  const filled = Math.round((percent / 100) * 12)
  return (
    <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
      {Array.from({ length: 12 }).map((_, i) => {
        const active = i < filled
        return (
          <motion.div
            key={i}
            animate={{
              scale: active ? 1 : 0.82,
              opacity: active ? 1 : 0.35,
              background: active
                ? mind.glow(0.28 + (i / 12) * 0.22)
                : 'rgba(255,255,255,0.08)',
            }}
            transition={springs.iosQuick}
            style={{
              width: 5,
              height: 5,
              borderRadius: '50%',
              boxShadow: active ? `0 0 2px ${mind.glow(0.12)}` : 'none',
            }}
          />
        )
      })}
    </div>
  )
}

function MemoryPersonality({
  createdAt,
  retrievalCount,
  lastRetrievedAt,
  currentTurn,
  signalTurn,
}: {
  createdAt?: string | null
  retrievalCount?: number
  lastRetrievedAt?: string | null
  currentTurn: number
  signalTurn?: number
}) {
  const lines = buildMemoryTimelineLines({
    createdAt,
    retrievalCount,
    lastRetrievedAt,
    currentTurn,
    signalTurn,
  })

  if (!lines.length) return null

  return (
    <div style={{ margin: '0 0 10px' }}>
      {lines.map((line, index) => (
        <p
          key={`${line}-${index}`}
          style={{
            margin: index < lines.length - 1 ? '0 0 5px' : 0,
            fontFamily: 'Inter, sans-serif',
            fontSize: index === 0 ? 13 : 11,
            fontWeight: index === 0 ? 500 : 400,
            color: index === 0 ? colors.foreground : mind.greyMuted,
            lineHeight: 1.45,
          }}
        >
          {line}
        </p>
      ))}
    </div>
  )
}

function SignalMeta({
  signal,
  currentTurn,
}: {
  signal: CognitiveSignal
  currentTurn: number
}) {
  if (
    signal.kind !== 'memory_surfaced' &&
    signal.kind !== 'connection_found' &&
    signal.kind !== 'recurring_belief'
  ) {
    return null
  }

  return (
    <MemoryPersonality
      createdAt={signal.createdAt}
      retrievalCount={signal.retrievalCount}
      lastRetrievedAt={signal.lastRetrievedAt}
      currentTurn={currentTurn}
      signalTurn={signal.turnNumber}
    />
  )
}

export default function GraphPanel({
  session,
  ideas,
  signals,
  hoverMode = false,
  confidence = 0,
  currentTurn = 0,
  isStreamingTurn = false,
  isSending = false,
  prepStatus = null,
  pollEnabled = false,
  className,
  onReferencedIdsChange,
  onIdeaClick,
  highlightedIdeaId = null,
  anchoredIdeaIds,
  onOpenTurn,
}: GraphPanelProps) {
  const [isMobile, setIsMobile] = useState(false)
  const [fetchedChallengedIds, setFetchedChallengedIds] = useState<Set<string>>(EMPTY_CHALLENGED_IDS)
  const signalIdeaIds = useMemo(
    () => [...new Set(signals.map((signal) => signal.ideaId).filter(Boolean))] as string[],
    [signals]
  )
  const challengedIdeaIds = signalIdeaIds.length ? fetchedChallengedIds : EMPTY_CHALLENGED_IDS

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768)
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [])

  useEffect(() => {
    if (session.status !== 'active' || !pollEnabled) return

    let cancelled = false

    const poll = async () => {
      const supabase = createClient()

      const { data: latest } = await supabase
        .from('session_messages')
        .select('retrieved_idea_ids')
        .eq('session_id', session.id)
        .eq('role', 'user')
        .order('turn_number', { ascending: false })
        .limit(1)
        .maybeSingle()

      if (cancelled || !latest?.retrieved_idea_ids?.length) return

      const ideaIds = latest.retrieved_idea_ids as string[]
      onReferencedIdsChange?.(ideaIds)
    }

    void poll()
    const interval = setInterval(poll, 5000)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [session.id, session.status, pollEnabled, onReferencedIdsChange])

  useEffect(() => {
    if (!signalIdeaIds.length) return

    let cancelled = false
    void (async () => {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user || cancelled) return
      const challenged = await fetchIdeasWithContradictionEdges(supabase, user.id, signalIdeaIds)
      if (!cancelled) setFetchedChallengedIds(challenged)
    })()

    return () => {
      cancelled = true
    }
  }, [signalIdeaIds])

  const displaySignals = useMemo(() => {
    if (hoverMode) return []
    const base = isStreamingTurn
      ? signals
      : [...signals].sort((a, b) => hierarchySortWeight(b) - hierarchySortWeight(a))
    return enrichSignalsWithSurprises(base, challengedIdeaIds)
  }, [hoverMode, isStreamingTurn, signals, challengedIdeaIds])
  const renderedFeed = hoverMode ? ideas : displaySignals

  if (isMobile) return null

  const activeCount = renderedFeed.length
  const statusLabel =
    isSending || isStreamingTurn
      ? prepStatus?.trim() || 'Working…'
      : activeCount > 0
        ? explorerCopy.panelActive(activeCount)
        : ''

  return (
    <motion.aside
      className={`exploration-graph-panel ${className ?? ''}`}
      initial={{ opacity: 0, x: 16 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ ...variants.card.transition, delay: 0.12 }}
      style={{
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        width: 'min(300px, 34vw)',
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        overflow: 'hidden',
        pointerEvents: 'none',
        zIndex: 2,
        userSelect: 'none',
        WebkitUserSelect: 'none',
        ...mind.mistPanel,
        paddingLeft: 24,
        boxShadow: 'inset 1px 0 0 rgba(255,255,255,0.025)',
      }}
    >
      <div
        style={{
          pointerEvents: 'auto',
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
          minHeight: 0,
          overflow: 'hidden',
          padding: '18px 16px 24px 8px',
        }}
      >
        <div style={{ margin: '0 0 12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
            <p style={{ ...mind.label, margin: 0, color: mind.feedChrome.color }}>
              {explorerCopy.panelTitle}
            </p>
            <AnimatePresence>
              {activeCount > 0 && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.6 }}
                  animate={{ opacity: [0.35, 1, 0.35], scale: 1 }}
                  exit={{ opacity: 0, scale: 0.6 }}
                  transition={{
                    opacity: { duration: 2, repeat: Infinity, ease: 'easeInOut' },
                    scale: springs.fluid,
                  }}
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: mind.glow(0.45),
                    boxShadow: `0 0 3px ${mind.glow(0.18)}`,
                    flexShrink: 0,
                  }}
                />
              )}
            </AnimatePresence>
          </div>
          {statusLabel ? (
            <AnimatePresence mode="wait">
              <motion.p
                key={statusLabel}
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -5 }}
                transition={springs.iosQuick}
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 11,
                  color: mind.feedChrome.color,
                  margin: '0 0 10px',
                  lineHeight: 1.6,
                }}
              >
                {statusLabel}
              </motion.p>
            </AnimatePresence>
          ) : null}
          <AnimatePresence>
            {(activeCount > 0 || isStreamingTurn || isSending) && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={springs.iosQuick}
                style={{ display: 'flex', alignItems: 'center', gap: 10, overflow: 'hidden' }}
              >
                <DotSignalBar percent={confidence} />
                <motion.span
                  key={Math.round(confidence)}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={springs.iosQuick}
                  style={{ ...mind.label, fontSize: 9, color: mind.blueGlow(0.42) }}
                >
                  Context appearing
                </motion.span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <div
          className="exploration-scroll purple-scroll graph-panel-feed"
          onWheel={(e) => e.stopPropagation()}
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            overflowX: 'hidden',
            overscrollBehavior: 'contain',
            WebkitOverflowScrolling: 'touch',
            paddingRight: 4,
          }}
        >
          <InquiryLedgerPanel key={session.id} sessionId={session.id} initialSnapshot={session.inquiry}
            isSending={isSending} currentTurn={currentTurn} onOpenTurn={onOpenTurn} />
          <LayoutGroup>
            <AnimatePresence initial={false}>
              {renderedFeed.length === 0 ? (
                <motion.div
                  key="empty"
                  layout
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
                  style={{ padding: '24px 8px' }}
                >
                  <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 11, color: mind.greyMuted, margin: 0, lineHeight: 1.75 }}>
                    {explorerCopy.panelEmpty}
                  </p>
                </motion.div>
              ) : hoverMode ? (
                ideas.map((idea) => {
                  const isHighlighted = highlightedIdeaId === idea.id
                  const canScroll = Boolean(anchoredIdeaIds?.has(idea.id) && onIdeaClick)

                  return (
                    <motion.button
                      key={idea.id}
                      type="button"
                      layout
                      layoutId={`graph-signal-${idea.id}`}
                      disabled={!canScroll}
                      onClick={canScroll ? () => onIdeaClick?.(idea.id) : undefined}
                      initial={cardEnter}
                      animate={{
                        opacity: 1,
                        y: 0,
                        scale: isHighlighted ? 1.008 : 1,
                        borderColor: isHighlighted
                          ? 'rgba(139, 92, 246, 0.55)'
                          : 'rgba(139, 92, 246, 0.22)',
                      }}
                      exit={cardExit}
                      whileHover={{ y: -1, transition: springs.iosQuick }}
                      transition={cardTransition}
                      style={{
                        ...mind.floatGlass,
                        display: 'block',
                        width: '100%',
                        textAlign: 'left',
                        marginBottom: 12,
                        cursor: canScroll ? 'pointer' : 'default',
                        padding: '12px 14px',
                        border: '1px solid rgba(139, 92, 246, 0.22)',
                      }}
                    >
                      <p style={{ margin: '0 0 8px', ...mind.label, fontSize: 9, color: mind.pinkGlow(0.65) }}>
                        {explorerCopy.panelHoverLabel}
                      </p>
                      <MemoryPersonality
                        createdAt={idea.createdAt}
                        retrievalCount={idea.retrievalCount}
                        lastRetrievedAt={idea.lastRetrievedAt}
                        currentTurn={currentTurn}
                      />
                      <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: colors.foreground, lineHeight: 1.7, margin: 0 }}>
                        &ldquo;{idea.content.slice(0, 90)}{idea.content.length > 90 ? '...' : ''}&rdquo;
                      </p>
                      {idea.insight && (
                        <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 11, color: colors.accentLight, marginTop: 8, lineHeight: 1.55, borderLeft: `2px solid ${mind.pinkGlow(0.45)}`, paddingLeft: 8, marginBottom: 0 }}>
                          {idea.insight}
                        </p>
                      )}
                    </motion.button>
                  )
                })
              ) : (
                displaySignals.map((signal) => {
                  const canOpenSource = Boolean(signal.ideaId && anchoredIdeaIds?.has(signal.ideaId) && onIdeaClick)
                  const SignalCard = canOpenSource ? motion.button : motion.div
                  const isHighlighted = signal.ideaId != null && highlightedIdeaId === signal.ideaId
                  const hierarchy = getSignalHierarchy(signal)
                  const surprise = signal.surprise
                  const pulseGlow = surprise
                    ? surpriseGlow(surprise.tone, 0.12)
                    : undefined
                  const pulseBorder = surprise
                    ? surpriseGlow(surprise.tone, 0.28)
                    : hierarchy.borderColor

                  return (
                    <SignalCard
                      key={signal.id}
                      type={canOpenSource ? 'button' : undefined}
                      layout={!isStreamingTurn}
                      layoutId={isStreamingTurn ? undefined : `graph-feed-${signal.id}`}
                      onClick={canOpenSource ? () => signal.ideaId && onIdeaClick?.(signal.ideaId) : undefined}
                      title={canOpenSource ? 'Show where this came up in the chat' : undefined}
                      initial={cardEnter}
                      animate={{
                        opacity: 1,
                        y: 0,
                        scale: isHighlighted ? 1.008 : hierarchy.tier === 'primary' ? 1.002 : 1,
                        borderColor: isHighlighted
                          ? 'rgba(139, 92, 246, 0.55)'
                          : pulseBorder,
                      }}
                      exit={cardExit}
                      whileHover={{ y: -1, transition: springs.iosQuick }}
                      transition={cardTransition}
                      style={{
                        ...mind.floatGlass,
                        display: 'block',
                        width: '100%',
                        textAlign: 'left',
                        marginBottom: hierarchy.tier === 'primary' ? 14 : 10,
                        cursor: canOpenSource ? 'pointer' : 'default',
                        padding: hierarchy.padding,
                        border: `1px solid ${hierarchy.borderColor}`,
                        borderLeft: `${hierarchy.borderLeftWidth}px solid ${hierarchy.accent}`,
                        background: hierarchy.background,
                        boxShadow: pulseGlow ? `0 0 24px ${pulseGlow}` : undefined,
                      }}
                    >
                      {surprise ? (
                        <SignalSurpriseBanner surprise={surprise} />
                      ) : (
                        <SignalCardHeader signal={signal} />
                      )}
                      {(signal.kind === 'memory_surfaced' ||
                        signal.kind === 'connection_found' ||
                        signal.kind === 'recurring_belief') && (
                        <SignalMeta signal={signal} currentTurn={currentTurn} />
                      )}
                      <p
                        style={{
                          fontFamily: 'Inter, sans-serif',
                          fontSize: hierarchy.contentSize,
                          color: colors.foreground,
                          lineHeight: 1.7,
                          margin: 0,
                          opacity: hierarchy.tier === 'pattern' ? 0.88 : 1,
                        }}
                      >
                        {signal.kind === 'memory_surfaced' ||
                        signal.kind === 'connection_found' ||
                        signal.kind === 'recurring_belief'
                          ? `“${signal.content.slice(0, 90)}${signal.content.length > 90 ? '...' : ''}”`
                          : signal.content}
                      </p>
                      {signal.insight && (
                        <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 11, color: colors.accentLight, marginTop: 8, lineHeight: 1.55, borderLeft: `2px solid ${mind.blueGlow(0.45)}`, paddingLeft: 8, marginBottom: 0 }}>
                          {signal.insight}
                        </p>
                      )}
                      {!canOpenSource && <p style={{ fontSize: 10, color: colors.foregroundMuted, marginBottom: 0 }}>Context note · no source to open</p>}
                    </SignalCard>
                  )
                })
              )}
            </AnimatePresence>
          </LayoutGroup>
        </div>
      </div>
    </motion.aside>
  )
}
