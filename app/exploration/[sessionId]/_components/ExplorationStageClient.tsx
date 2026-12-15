'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ExplorationClientSession as ExplorationSession } from '@/lib/data/fetch-exploration-session'
import type { ExplorationSessionMessage } from '@/lib/data/fetch-exploration-session'
import {
  ideasToSignals,
  mergeSignals,
  type CognitiveSignal,
} from '@/lib/exploration/cognitive-signals'
import {
  collectSessionRetrievedIdeas,
  mergeRetrievedIdeas,
  type RetrievedIdeaRef,
} from '@/lib/exploration/retrieved-ideas'
import { sortSignalsForRitual } from '@/lib/exploration/ritual-signals'
import type { SemanticTopicChain } from '@/lib/exploration/semantic-chains'
import { buildTopicChainFromSignals } from '@/lib/exploration/semantic-chains'
import { confidenceFromRevealedSignals } from '@/lib/exploration/signal-confidence'
import {
  buildStreamLinkEdges,
  extractStreamConceptLinks,
} from '@/lib/exploration/stream-concept-links'
import type { TurnStreamMeta } from '@/lib/exploration/turn-stream'
import { useAppStore } from '@/lib/stores/app-store'
import SessionChat from './SessionChat'
import GraphPanel from './GraphPanel'
import InquirySheet from './InquirySheet'
import SessionHeader from './SessionHeader'
import ExplorationGraphBackground from './ExplorationGraphBackground'
import { isExplorerMobileInquiryEnabled } from '@/lib/exploration/explorer-flags'
import { explorerCopy } from '@/lib/exploration/explorer-vocabulary'
import { useMindWorkspace } from '@/lib/mind-workspace-context'
import { isClosedSessionStatus } from '@/app/agents/explorer-types'
import { fetchSessionExtraction } from '@/lib/exploration/extraction-review'

type Props = {
  session: ExplorationSession
  idea: { id: string; raw_content: string; themes: string[] | null } | null
  initialMessages: ExplorationSessionMessage[]
  olderCursor?: number | null
  /** Capture Path B: start the first turn from entry_angle in the real session UI. */
  autoStartCaptureEntry?: boolean
}

function buildInitialSignals(messages: ExplorationSessionMessage[]): CognitiveSignal[] {
  let turn = 0
  let signals: CognitiveSignal[] = []
  for (const message of messages) {
    if (message.role === 'user') {
      turn += 1
      continue
    }
    if (message.retrievedIdeas?.length) {
      signals = mergeSignals(signals, ideasToSignals(message.retrievedIdeas, turn))
    }
  }
  return signals
}

export default function ExplorationStageClient({
  session,
  idea,
  initialMessages,
  olderCursor,
  autoStartCaptureEntry = false,
}: Props) {
  const [messageCount, setMessageCount] = useState(initialMessages.length)
  const [exchangeCount, setExchangeCount] = useState(
    initialMessages.filter((message) => message.role === 'user').length
  )
  const [currentTurn, setCurrentTurn] = useState(session.turn_count)
  const [pulsingNodeIds, setPulsingNodeIds] = useState<string[]>([])
  const [semanticLinkIds, setSemanticLinkIds] = useState<string[]>([])
  const [topicChains, setTopicChains] = useState<SemanticTopicChain[]>([])
  const [growthEdges, setGrowthEdges] = useState<
    Array<{ source: string; target: string; expiresAt: number }>
  >([])
  const [sessionIdeas, setSessionIdeas] = useState<RetrievedIdeaRef[]>(() =>
    collectSessionRetrievedIdeas(initialMessages)
  )
  const [sessionSignals, setSessionSignals] = useState<CognitiveSignal[]>(() =>
    buildInitialSignals(initialMessages)
  )
  const [revealedSignals, setRevealedSignals] = useState<CognitiveSignal[]>(() =>
    buildInitialSignals(initialMessages)
  )
  const [hoverIdeas, setHoverIdeas] = useState<RetrievedIdeaRef[] | null>(null)
  const [highlightedIdeaId, setHighlightedIdeaId] = useState<string | null>(null)
  const [confidence, setConfidence] = useState(() =>
    buildInitialSignals(initialMessages).length > 0 ? 100 : 0
  )
  const [isStreamingTurn, setIsStreamingTurn] = useState(false)
  const [isSending, setIsSending] = useState(false)
  const [prepStatus, setPrepStatus] = useState<string | null>(null)
  const [ritualGateOpen, setRitualGateOpen] = useState(true)
  /** null until measured — keeps GraphPanel from mounting on mobile at all. */
  const [isMobile, setIsMobile] = useState<boolean | null>(null)
  const [inquiryOpen, setInquiryOpen] = useState(false)
  const [sessionClosed, setSessionClosed] = useState(() =>
    session.status === 'ending' || session.status === 'completed' || session.status === 'abandoned'
  )
  const scrollToIdeaRef = useRef<(ideaId: string) => void>(() => {})
  const scrollToTurnRef = useRef<(turn: number) => void>(() => {})
  const [anchoredIdeaIds, setAnchoredIdeaIds] = useState<string[]>([])
  const anchoredIdeaIdSet = useMemo(() => new Set(anchoredIdeaIds), [anchoredIdeaIds])
  const revealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const streamLinkedIdsRef = useRef<string[]>([])
  const streamLinkedSetRef = useRef<Set<string>>(new Set())
  const sessionIdeaId = idea?.id ?? session.idea_id ?? null
  const { thoughtLight, glowOriginY } = useMindWorkspace()

  const graphWakeActive = isSending || !ritualGateOpen

  useEffect(() => {
    const initialSignals = buildInitialSignals(initialMessages)
    setSessionIdeas(collectSessionRetrievedIdeas(initialMessages))
    setSessionSignals(initialSignals)
    setRevealedSignals(initialSignals)
    setHoverIdeas(null)
    setHighlightedIdeaId(null)
    setTopicChains([])
    setGrowthEdges([])
    setIsSending(false)
    setIsStreamingTurn(false)
    setPrepStatus(null)
    setRitualGateOpen(true)
    setConfidence(initialSignals.length > 0 ? 100 : 0)
    setExchangeCount(initialMessages.filter((message) => message.role === 'user').length)
    setCurrentTurn(session.turn_count)
    streamLinkedIdsRef.current = []
    streamLinkedSetRef.current = new Set()
  }, [session.id, initialMessages, session.turn_count])

  useEffect(() => () => {
    if (revealTimerRef.current) clearTimeout(revealTimerRef.current)
  }, [])

  useEffect(() => {
    const check = () => {
      const mobile = window.innerWidth < 768
      setIsMobile(mobile)
      if (!mobile) setInquiryOpen(false)
    }
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [])

  const openInquiry = useCallback(() => setInquiryOpen(true), [])
  const closeInquiry = useCallback(() => setInquiryOpen(false), [])
  const handleSessionClosed = useCallback(() => setSessionClosed(true), [])

  useEffect(() => {
    setSessionClosed(isClosedSessionStatus(session.status))
  }, [session.id, session.status])

  useEffect(() => {
    if (sessionClosed) return
    const sync = () => {
      if (document.visibilityState !== 'visible') return
      void fetchSessionExtraction(session.id).then((data) => {
        if (isClosedSessionStatus(data.session_status)) setSessionClosed(true)
      })
    }
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('focus', sync)
    return () => {
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('focus', sync)
    }
  }, [session.id, sessionClosed])

  const panelIdeas = useMemo(
    () => hoverIdeas ?? sessionIdeas,
    [hoverIdeas, sessionIdeas]
  )

  const openRitualGate = useCallback(() => {
    setRitualGateOpen(true)
    setIsStreamingTurn(false)
  }, [])

  const clearSignalReveal = useCallback(() => {
    if (revealTimerRef.current) clearTimeout(revealTimerRef.current)
    revealTimerRef.current = null
    setIsStreamingTurn(false)
    openRitualGate()
  }, [openRitualGate])

  const queueSignalReveal = useCallback((signals: CognitiveSignal[]) => {
    const sorted = sortSignalsForRitual(signals)

    if (!sorted.length) {
      setConfidence(100)
      openRitualGate()
      return
    }

    if (revealTimerRef.current) clearTimeout(revealTimerRef.current)

    setRevealedSignals((prev) => prev.filter((s) => !sorted.some((n) => n.id === s.id)))
    setConfidence(0)
    setIsStreamingTurn(true)

    let index = 0
    const revealNext = () => {
      const signal = sorted[index]
      if (!signal) {
        setConfidence(confidenceFromRevealedSignals(sorted, sorted.length))
        openRitualGate()
        return
      }

      const revealedSlice = sorted.slice(0, index + 1)

      setRevealedSignals((prev) => {
        if (prev.some((item) => item.id === signal.id)) return prev
        return [...prev, signal]
      })

      const chain = buildTopicChainFromSignals(revealedSlice)
      if (chain) {
        setTopicChains((prev) => [...prev.filter((item) => item.expiresAt > Date.now()), chain])
      }

      if (signal.ideaId) {
        setPulsingNodeIds([signal.ideaId])
        setSemanticLinkIds((prev) => [...new Set([...prev, signal.ideaId!])])
        window.setTimeout(() => {
          setSemanticLinkIds((prev) => prev.filter((id) => id !== signal.ideaId))
        }, 2200)
      }

      if (
        signal.kind === 'connection_found' &&
        signal.ideaId &&
        sessionIdeaId &&
        signal.ideaId !== sessionIdeaId
      ) {
        const expiresAt = Date.now() + 5000
        setGrowthEdges((prev) => [
          ...prev.filter((edge) => edge.expiresAt > Date.now()),
          { source: sessionIdeaId, target: signal.ideaId!, expiresAt },
        ])
      }

      setConfidence(confidenceFromRevealedSignals(sorted, index + 1))
      index += 1
      revealTimerRef.current = setTimeout(revealNext, 280)
    }

    revealNext()
  }, [openRitualGate, sessionIdeaId])

  const handleTurnStreamMeta = useCallback((meta: TurnStreamMeta) => {
    setCurrentTurn(meta.turnNumber)
    setSessionIdeas((prev) => mergeRetrievedIdeas(prev, meta.ideas))
    setSessionSignals((prev) => mergeSignals(prev, meta.signals))
    streamLinkedIdsRef.current = []
    streamLinkedSetRef.current = new Set()

    if (!meta.signals.length) {
      setConfidence(100)
      openRitualGate()
      return
    }

    setRitualGateOpen(false)
    queueSignalReveal(meta.signals)
  }, [openRitualGate, queueSignalReveal])

  const handleTurnStreamError = useCallback(() => {
    clearSignalReveal()
    setConfidence((prev) => (revealedSignals.length > 0 ? 100 : prev))
  }, [clearSignalReveal, revealedSignals.length])

  const handleStreamProgress = useCallback((text: string) => {
    if (!text.trim()) return

    const ideas = useAppStore.getState().activeIdeas
    if (!ideas.length) return

    const newIds = extractStreamConceptLinks(
      text,
      ideas.map((i) => ({ id: i.id, raw_content: i.raw_content, themes: i.themes })),
      streamLinkedSetRef.current
    )

    if (!newIds.length) return

    for (const id of newIds) streamLinkedSetRef.current.add(id)

    const prevCount = streamLinkedIdsRef.current.length
    streamLinkedIdsRef.current = [...streamLinkedIdsRef.current, ...newIds]

    setSemanticLinkIds((prev) => [...new Set([...prev, ...newIds])])
    setPulsingNodeIds(newIds)

    const linkEdges = buildStreamLinkEdges(streamLinkedIdsRef.current, prevCount)
    if (linkEdges.length) {
      const expiresAt = Date.now() + 4500
      setGrowthEdges((prev) => [
        ...prev.filter((edge) => edge.expiresAt > Date.now()),
        ...linkEdges.map((edge) => ({ ...edge, expiresAt })),
      ])
    }
  }, [])

  const handleRetrievedIdeasUpdate = useCallback((ideas: RetrievedIdeaRef[]) => {
    if (!ideas.length) return
    setSessionIdeas((prev) => mergeRetrievedIdeas(prev, ideas))
    const signals = ideasToSignals(ideas, currentTurn)
    setSessionSignals((prev) => mergeSignals(prev, signals))
    setRevealedSignals((prev) => mergeSignals(prev, signals))
    setPulsingNodeIds(ideas.map((idea) => idea.id))
    setConfidence(100)
    setIsStreamingTurn(false)
    openRitualGate()
  }, [currentTurn, openRitualGate])

  const handleIdeasHover = useCallback((ideas: RetrievedIdeaRef[] | null, activeIdeaId?: string | null) => {
    setHoverIdeas(ideas)
    setHighlightedIdeaId(activeIdeaId ?? null)
  }, [])

  const handleIdeaClick = useCallback((ideaId: string) => {
    setHighlightedIdeaId(ideaId)
    scrollToIdeaRef.current(ideaId)
  }, [])

  const handleSendingChange = useCallback((sending: boolean) => {
    setIsSending(sending)
    if (sending) {
      setRitualGateOpen(false)
      streamLinkedIdsRef.current = []
      streamLinkedSetRef.current = new Set()
    } else {
      setPrepStatus(null)
    }
  }, [])

  const handleStreamStatus = useCallback((label: string | null) => {
    setPrepStatus(label)
  }, [])

  const displaySignals = hoverIdeas ? [] : revealedSignals
  const mobileInquiryEnabled = isExplorerMobileInquiryEnabled()

  const emergingThemes = useMemo(
    () =>
      isStreamingTurn || !ritualGateOpen
        ? revealedSignals
            .filter((signal) => signal.kind === 'theme_emerging' && signal.sublabel)
            .map((signal) => signal.sublabel!)
            .slice(-3)
        : [],
    [isStreamingTurn, ritualGateOpen, revealedSignals]
  )

  return (
    <>
      <SessionHeader
        session={session}
        idea={idea}
        exchangeCount={exchangeCount}
        onOpenInquiry={mobileInquiryEnabled ? openInquiry : undefined}
        inquiryOpen={inquiryOpen}
        sessionClosed={sessionClosed}
        onSessionClosed={handleSessionClosed}
        pauseIdle={isSending}
      />
      <div
        className="exploration-stage"
        style={{
          position: 'relative',
          flex: 1,
          minHeight: 0,
          overflow: 'hidden',
        }}
      >
        <div style={{ position: 'absolute', inset: 0, zIndex: 0, pointerEvents: 'none' }}>
          <div style={{ width: '100%', height: '100%', position: 'relative' }}>
            <ExplorationGraphBackground
              pulsingNodeIds={pulsingNodeIds}
              semanticLinkIds={semanticLinkIds}
              topicChains={topicChains}
              growthEdges={growthEdges}
              thoughtLight={thoughtLight}
              glowOriginY={glowOriginY}
              wakeActive={graphWakeActive}
            />
          </div>
        </div>
        <SessionChat
          session={session}
          initialMessages={initialMessages}
          olderCursor={olderCursor}
          autoStartCaptureEntry={autoStartCaptureEntry}
          onMessageCountChange={setMessageCount}
          onExchangeCountChange={setExchangeCount}
          onTurnStreamMeta={handleTurnStreamMeta}
          onSendingChange={handleSendingChange}
          onTurnStreamError={handleTurnStreamError}
          onRetrievedIdeasUpdate={handleRetrievedIdeasUpdate}
          onIdeasHover={handleIdeasHover}
          onStreamProgress={handleStreamProgress}
          onStreamStatus={handleStreamStatus}
          scrollToIdeaRef={scrollToIdeaRef}
          scrollToTurnRef={scrollToTurnRef}
          onAnchoredIdeaIdsChange={setAnchoredIdeaIds}
          sessionClosed={sessionClosed}
          onSessionClosed={handleSessionClosed}
          responseLabel={explorerCopy.reasoningPath}
          emergingThemes={emergingThemes}
          holdStreamReveal={false}
          ritualActive={!ritualGateOpen && isSending}
        />
        {/* Desktop only — mounting on mobile would run polls behind a hidden panel. */}
        {isMobile === false && (
          <GraphPanel
            session={session}
            ideas={panelIdeas}
            signals={displaySignals}
            hoverMode={Boolean(hoverIdeas)}
            confidence={confidence}
            currentTurn={currentTurn}
            isStreamingTurn={isStreamingTurn || !ritualGateOpen}
            isSending={isSending}
            prepStatus={prepStatus}
            pollEnabled={messageCount > 0}
            onReferencedIdsChange={setPulsingNodeIds}
            onIdeaClick={handleIdeaClick}
            highlightedIdeaId={highlightedIdeaId}
            anchoredIdeaIds={anchoredIdeaIdSet}
            onOpenTurn={(turn) => scrollToTurnRef.current(turn)}
          />
        )}
      </div>
      {isMobile === true && mobileInquiryEnabled && (
        <InquirySheet
          open={inquiryOpen}
          onClose={closeInquiry}
          sessionId={session.id}
          snapshot={session.inquiry}
          isSending={isSending}
          currentTurn={currentTurn}
        />
      )}
    </>
  )
}
