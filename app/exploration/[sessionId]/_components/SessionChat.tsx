'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, memo } from 'react'
import { motion } from 'framer-motion'
import type { ExplorationClientSession as ExplorationSession } from '@/lib/data/fetch-exploration-session'
import NeuralPulse from '@/components/exploration/NeuralPulse'
import { springs, variants } from '@/lib/animation-config'
import { colors, mind } from '@/lib/design-tokens'
import { useMindWorkspace } from '@/lib/mind-workspace-context'
import MessageBubble from './MessageBubble'
import {
  SilenceProposalChip,
  useSilenceProposal,
} from './SilenceProposalChip'
import {
  ActionItemProposalChip,
  useActionItemProposal,
} from './ActionItemProposalChip'
import ExplorerComposer, {
  type ExplorerComposerHandle,
  type ComposerSendExtras,
} from './ExplorerComposer'
import PinnedMessagesStrip from './PinnedMessagesStrip'
import ExplorerSelectionLayer from '@/lib/exploration/explorer-selection-layer'
import type { ChatMessage, MessageFeedback, QuotedSelection, SendMessageOptions } from '@/lib/exploration/session-chat-types'
import {
  clearComposerDraft,
  loadLastReadIndex,
  loadMessageFeedback,
  loadPinnedIndices,
  saveLastReadIndex,
  saveMessageFeedback,
  savePinnedIndices,
  takeHomeTurnExtras,
} from '@/lib/exploration/session-chat-storage'
import { buildMessageWithQuote } from '@/lib/exploration/quoted-reply'
import {
  ATTACHED_SOURCE_WORKING_LINE,
  attachmentsHaveText,
  mergeUserAttachmentReceipts,
  parseSessionAttachments,
  toAttachmentReceipts,
} from '@/lib/exploration/session-attachments'
import type { RetrievedIdeaRef } from '@/lib/exploration/retrieved-ideas'
import { pulseElement, scrollElementIntoContainer } from '@/lib/smooth-scroll'
import {
  TurnStreamDecoder,
  sanitizeTurnStreamText,
} from '@/lib/exploration/turn-stream'
import {
  buildReformatPrompt,
  collectLiveConvertSource,
  type ReformatPlatform,
} from '@/lib/exploration/content-platforms'
import { findRecoverableResponse, type ResponseAttempt } from '@/lib/exploration/response-recovery'
import { explorerCopy } from '@/lib/exploration/explorer-vocabulary'
import {
  startVoiceRecording,
  transcribeRecording,
  type VoiceRecorderHandle,
} from '@/lib/speech/browser-record'

const EMPTY_THEMES: string[] = []
const SESSION_ENDED_COPY =
  'This session has already ended. Your draft is still here — start a new session to continue.'

interface SessionChatProps {
  session: ExplorationSession
  /** SSR payload — avoids a client round-trip before chat renders. */
  initialMessages?: ChatMessage[]
  olderCursor?: number | null
  /**
   * Capture Path B: empty idea-tethered session should send entry_angle as
   * the first real turn (same as free-session auto-start).
   */
  autoStartCaptureEntry?: boolean
  onMessageCountChange?: (count: number) => void
  onRetrievedIdeasUpdate?: (ideas: RetrievedIdeaRef[]) => void
  onIdeasHover?: (ideas: RetrievedIdeaRef[] | null, activeIdeaId?: string | null) => void
  onTurnStreamMeta?: (meta: import('@/lib/exploration/turn-stream').TurnStreamMeta) => void
  onSendingChange?: (sending: boolean) => void
  onTurnStreamError?: () => void
  onExchangeCountChange?: (count: number) => void
  onStreamProgress?: (text: string) => void
  onStreamStatus?: (label: string | null) => void
  scrollToIdeaRef?: React.MutableRefObject<(ideaId: string) => void>
  scrollToTurnRef?: React.MutableRefObject<(turn: number) => void>
  onAnchoredIdeaIdsChange?: (ids: string[]) => void
  responseLabel?: string
  emergingThemes?: string[]
  holdStreamReveal?: boolean
  ritualActive?: boolean
  sessionClosed?: boolean
  onSessionClosed?: () => void
  className?: string
}

function PendingResponseStatus({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite" style={{ padding: '16px 18px', color: mind.greyMuted }}>
      {label}
    </div>
  )
}

type SessionMessageListProps = {
  messages: ChatMessage[]
  liveAssistant: ChatMessage | null
  pinnedIndices: number[]
  messageFeedback: Record<number, MessageFeedback>
  sinceLastVisitFrom: number | null
  showContextRitual: boolean
  prepStatus: string
  responseLabel: string
  emergingThemes: string[]
  sessionId: string
  silenceProposal: import('./SilenceProposalChip').SilenceProposalSummary | null
  onSilenceResolved: () => void
  actionItemProposal: import('./ActionItemProposalChip').ActionItemProposalSummary | null
  onActionItemResolved: () => void
  onIdeasHover?: (ideas: RetrievedIdeaRef[] | null, activeIdeaId?: string | null) => void
  onRegisterIdeaAnchor?: (ideaId: string, anchorId: string) => void
  onPin: (index: number) => void
  onFeedback: (index: number, value: MessageFeedback) => void
  onEditUser: (index: number) => void
  onRegenerate: () => void
  onContinue: () => void
  onSaveToGraph: (content: string) => void
  onReformat: (platform: ReformatPlatform) => void
  onJump: (index: number) => void
  messagesEndRef: React.RefObject<HTMLDivElement | null>
}

/** Write-ahead assistant rows start empty with stream_status=streaming.
 *  A locally painted reply with no terminal status is still uncommitted. */
function assistantNeedsServerHydration(message: ChatMessage | undefined): boolean {
  if (!message || message.role !== 'assistant') return false
  if (message.streamStatus === 'complete' || message.streamStatus === 'partial') return false
  if (message.streamStatus === 'streaming') return true
  if (!message.content.trim()) return true
  return false
}

/** Buffered validator / rewrite turns often exceed the old ~24s recovery window. */
const STREAM_RECOVERY_ATTEMPTS = 60
const STREAM_RECOVERY_INTERVAL_MS = 3_000
const AWAITING_ASSISTANT_POLL_MS = 2_500
const AWAITING_ASSISTANT_MAX_MS = 4 * 60 * 1000

async function fetchTurnWithPersistLock(
  sessionId: string,
  payload: Record<string, unknown>,
  signal: AbortSignal,
  onWait: (label: string) => void
): Promise<Response> {
  let lastError = 'Failed to send message'
  for (let attempt = 0; attempt < 8; attempt++) {
    const response = await fetch(`/api/exploration/sessions/${sessionId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    })
    if (response.ok) return response
    const failure = (await response.json().catch(() => null)) as {
      error?: unknown
      code?: unknown
    } | null
    if (failure?.code === 'session_not_active' || failure?.error === 'Session is not active') {
      throw new Error(SESSION_ENDED_COPY)
    }
    lastError = typeof failure?.error === 'string' ? failure.error : 'Failed to send message'
    const waitingOnPriorTurn =
      response.status === 409 &&
      /still in progress|conversation changed or a response is still/i.test(lastError)
    if (!waitingOnPriorTurn || attempt === 7) {
      throw new Error(lastError)
    }
    onWait('Waiting for the previous response to finish…')
    await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)))
  }
  throw new Error(lastError)
}

/** Isolated from composer quote state so Reply does not remount message DOM / clear selection. */
const SessionMessageList = memo(function SessionMessageList({
  messages,
  liveAssistant,
  pinnedIndices,
  messageFeedback,
  sinceLastVisitFrom,
  showContextRitual,
  prepStatus,
  responseLabel,
  emergingThemes,
  sessionId,
  silenceProposal,
  onSilenceResolved,
  actionItemProposal,
  onActionItemResolved,
  onIdeasHover,
  onRegisterIdeaAnchor,
  onPin,
  onFeedback,
  onEditUser,
  onRegenerate,
  onContinue,
  onSaveToGraph,
  onReformat,
  onJump,
  messagesEndRef,
}: SessionMessageListProps) {
  // Hide the empty write-ahead shell so Pin/Regenerate never appear on a blank body.
  const persistedMessages =
    messages.length > 0 &&
    messages[messages.length - 1]?.role === 'assistant' &&
    !messages[messages.length - 1]!.content.trim()
      ? messages.slice(0, -1)
      : messages
  const visibleMessages = liveAssistant
    ? [...persistedMessages, liveAssistant]
    : persistedMessages
  const lastUserIndex = persistedMessages.reduce(
    (acc, message, index) => (message.role === 'user' ? index : acc),
    -1
  )
  const lastAssistantIndex = persistedMessages.reduce(
    (acc, message, index) => (message.role === 'assistant' ? index : acc),
    -1
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
      <PinnedMessagesStrip
        messages={persistedMessages}
        pinnedIndices={pinnedIndices}
        onJump={onJump}
        onUnpin={onPin}
      />
      {visibleMessages.map((m, i) => {
        const isLiveAssistant = liveAssistant !== null && i === visibleMessages.length - 1
        return (
          <div
            key={`msg-${i}`}
            data-turn-number={m.turnNumber ?? undefined}
            data-message-role={m.role}
            style={{
              flexShrink: 0,
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <MessageBubble
              role={m.role}
              content={m.content}
              isStreaming={isLiveAssistant}
              retrievedIdeas={m.retrievedIdeas}
              messageIndex={i}
              onMessageIdeasHover={m.role === 'assistant' ? onIdeasHover : undefined}
              onRegisterIdeaAnchor={m.role === 'assistant' ? onRegisterIdeaAnchor : undefined}
              showInlineIdeaTooltip={false}
              responseLabel={responseLabel}
              emergingThemes={isLiveAssistant ? emergingThemes : undefined}
              createdAt={'createdAt' in m ? m.createdAt : undefined}
              pinned={pinnedIndices.includes(i)}
              feedback={messageFeedback[i] ?? null}
              isNewSinceVisit={sinceLastVisitFrom != null && i > sinceLastVisitFrom}
              isLastUser={i === lastUserIndex && !isLiveAssistant}
              isLastAssistant={
                i === lastAssistantIndex && !isLiveAssistant && m.role === 'assistant'
              }
              onPin={() => onPin(i)}
              onFeedback={(value) => onFeedback(i, value)}
              onEdit={m.role === 'user' ? () => onEditUser(i) : undefined}
              onRegenerate={m.role === 'assistant' ? onRegenerate : undefined}
              onContinue={m.role === 'assistant' ? onContinue : undefined}
              onSaveToGraph={() => onSaveToGraph(m.content)}
              onReformat={m.role === 'assistant' ? onReformat : undefined}
              sessionId={
                m.role === 'assistant' && !isLiveAssistant && m.id ? sessionId : undefined
              }
              messageId={m.role === 'assistant' && !isLiveAssistant ? m.id : undefined}
              attachments={m.role === 'user' ? m.attachments : undefined}
            />
            {m.role === 'assistant' &&
              !isLiveAssistant &&
              silenceProposal &&
              (typeof m.turnNumber === 'number'
                ? silenceProposal.proposed_at_turn === m.turnNumber
                : i === lastAssistantIndex) && (
                <SilenceProposalChip
                  sessionId={sessionId}
                  proposal={silenceProposal}
                  onResolved={onSilenceResolved}
                />
              )}
            {m.role === 'assistant' &&
              !isLiveAssistant &&
              actionItemProposal &&
              (typeof m.turnNumber === 'number'
                ? actionItemProposal.proposed_at_turn === m.turnNumber
                : i === lastAssistantIndex) && (
                <ActionItemProposalChip
                  sessionId={sessionId}
                  proposal={actionItemProposal}
                  onResolved={onActionItemResolved}
                />
              )}
          </div>
        )
      })}
      {showContextRitual && (
        <div style={{ width: '100%', flexShrink: 0 }}>
          <PendingResponseStatus label={prepStatus} />
        </div>
      )}
      <div ref={messagesEndRef} style={{ height: 1, flexShrink: 0 }} />
    </div>
  )
})

export default function SessionChat(props: SessionChatProps) {
  return <SessionChatContent key={props.session.id} {...props} />
}

function SessionChatContent({
  session,
  initialMessages = [],
  olderCursor = null,
  autoStartCaptureEntry = false,
  onMessageCountChange,
  onRetrievedIdeasUpdate,
  onIdeasHover,
  onTurnStreamMeta,
  onSendingChange,
  onTurnStreamError,
  onExchangeCountChange,
  onStreamProgress,
  onStreamStatus,
  scrollToIdeaRef,
  scrollToTurnRef,
  onAnchoredIdeaIdsChange,
  responseLabel = explorerCopy.reasoningPath,
  emergingThemes = EMPTY_THEMES,
  holdStreamReveal = false,
  ritualActive = false,
  sessionClosed = false,
  onSessionClosed,
  className,
}: SessionChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages)
  const [nextOlderCursor, setNextOlderCursor] = useState(olderCursor)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [olderError, setOlderError] = useState(false)
  const prependAnchor = useRef<{ height: number; top: number } | null>(null)
  const [sending, setSending] = useState(false)
  const [hydrationTimedOut, setHydrationTimedOut] = useState(false)
  const [responseError, setResponseError] = useState<string | null>(null)
  const [prepStatus, setPrepStatus] = useState('Preparing your response…')
  const [showJumpToLatest, setShowJumpToLatest] = useState(false)
  const [streamingContent, setStreamingContent] = useState<string | null>(null)
  const [quotedSelection, setQuotedSelection] = useState<QuotedSelection | null>(null)
  const [pinnedIndices, setPinnedIndices] = useState<number[]>(() => loadPinnedIndices(session.id))
  const [messageFeedback, setMessageFeedback] = useState<Record<number, MessageFeedback>>(() =>
    loadMessageFeedback(session.id)
  )
  const [sinceLastVisitFrom] = useState<number | null>(() =>
    loadLastReadIndex(session.id)
  )
  const [editFromTurn, setEditFromTurn] = useState<number | null>(null)
  const [hasStreamStarted, setHasStreamStarted] = useState(false)
  const [silenceRefreshKey, setSilenceRefreshKey] = useState(0)
  const { proposal: silenceProposal, setProposal: setSilenceProposal } =
    useSilenceProposal(session.id, silenceRefreshKey)
  const [actionItemRefreshKey, setActionItemRefreshKey] = useState(0)
  const { proposal: actionItemProposal, setProposal: setActionItemProposal } =
    useActionItemProposal(session.id, actionItemRefreshKey)
  const abortRef = useRef<AbortController | null>(null)
  const composerHandleRef = useRef<ExplorerComposerHandle | null>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const stickToBottomRef = useRef(true)
  const ideaAnchorsRef = useRef<Map<string, string>>(new Map())
  const autoStartedRef = useRef(false)
  const [isMobile, setIsMobile] = useState(false)
  const [isRecording, setIsRecording] = useState(false)
  const [isTranscribing, setIsTranscribing] = useState(false)
  const [voiceError, setVoiceError] = useState<string | null>(null)
  const { thoughtLight, glowOriginY, setGlow } = useMindWorkspace()
  const voiceRecorderRef = useRef<VoiceRecorderHandle | null>(null)
  const currentRetrievedIdeasRef = useRef<RetrievedIdeaRef[]>([])
  const [currentRetrievedIdeas, setCurrentRetrievedIdeas] = useState<RetrievedIdeaRef[]>([])
  const pendingStreamRef = useRef('')
  const holdStreamRevealRef = useRef(holdStreamReveal)

  useEffect(() => {
    holdStreamRevealRef.current = holdStreamReveal
    const pending = pendingStreamRef.current
    if (!holdStreamReveal && pending) {
      onStreamProgress?.(pending)
      setStreamingContent(pending)
    }
  }, [holdStreamReveal, onStreamProgress])

  const handleRegisterIdeaAnchor = useCallback((ideaId: string, anchorId: string) => {
    if (ideaAnchorsRef.current.has(ideaId)) return
    ideaAnchorsRef.current.set(ideaId, anchorId)
    onAnchoredIdeaIdsChange?.([...ideaAnchorsRef.current.keys()])
  }, [onAnchoredIdeaIdsChange])

  useEffect(() => {
    ideaAnchorsRef.current.clear()
    onAnchoredIdeaIdsChange?.([])
  }, [session.id, onAnchoredIdeaIdsChange])

  useEffect(() => {
    if (!scrollToIdeaRef) return
    scrollToIdeaRef.current = (ideaId: string) => {
      const anchorId = ideaAnchorsRef.current.get(ideaId)
      const container = scrollContainerRef.current
      if (!anchorId || !container) return
      const el = container.querySelector(`#${CSS.escape(anchorId)}`)
      if (!el) return
      scrollElementIntoContainer(container, el, 920)
      if (el instanceof HTMLElement) {
        pulseElement(el)
      }
    }
  }, [scrollToIdeaRef, session.id])

  useEffect(() => {
    if (!scrollToTurnRef) return
    scrollToTurnRef.current = (turn: number) => {
      const container = scrollContainerRef.current
      if (!container) return
      const matches = [...container.querySelectorAll(`[data-turn-number="${turn}"]`)]
      const el = matches.find((node) => node.getAttribute('data-message-role') === 'user') ?? matches[0]
      if (el) scrollElementIntoContainer(container, el, 920)
    }
  }, [scrollToTurnRef, session.id])

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768)
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [])

  useEffect(() => {
    return () => {
      voiceRecorderRef.current?.stop()
      voiceRecorderRef.current = null
    }
  }, [])

  useEffect(() => {
    return () => {
      saveLastReadIndex(session.id, Math.max(0, messages.length - 1))
    }
  }, [session.id, messages.length])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        composerHandleRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    onMessageCountChange?.(messages.length)
    onExchangeCountChange?.(messages.filter((message) => message.role === 'user').length)
  }, [messages, onMessageCountChange, onExchangeCountChange])

  useEffect(() => {
    const container = scrollContainerRef.current
    if (!container) return

    const onScroll = () => {
      const distanceFromBottom =
        container.scrollHeight - container.scrollTop - container.clientHeight
      stickToBottomRef.current = distanceFromBottom < 80
      setShowJumpToLatest(distanceFromBottom >= 80)
    }

    container.addEventListener('scroll', onScroll, { passive: true })
    return () => container.removeEventListener('scroll', onScroll)
  }, [session.id])

  useEffect(() => {
    if (!stickToBottomRef.current) return
    const container = scrollContainerRef.current
    if (container) container.scrollTop = container.scrollHeight
  }, [messages, streamingContent, sending])

  useLayoutEffect(() => {
    const anchor = prependAnchor.current
    const container = scrollContainerRef.current
    if (!anchor || !container) return
    container.scrollTop = anchor.top + container.scrollHeight - anchor.height
    prependAnchor.current = null
  }, [messages])

  const loadOlderMessages = async () => {
    if (!nextOlderCursor || loadingOlder) return
    setLoadingOlder(true)
    setOlderError(false)
    try {
      const response = await fetch(`/api/exploration/sessions/${session.id}/messages?beforeTurn=${nextOlderCursor}`, { cache: 'no-store' })
      if (!response.ok) throw new Error('Page unavailable')
      const data = await response.json() as { messages: ChatMessage[]; olderCursor: number | null }
      const container = scrollContainerRef.current
      if (container) prependAnchor.current = { height: container.scrollHeight, top: container.scrollTop }
      stickToBottomRef.current = false
      setMessages(previous => [...data.messages.filter(item => !previous.some(existing => existing.id === item.id)), ...previous])
      const added = data.messages.length
      setPinnedIndices(previous => previous.map(index => index + added))
      setNextOlderCursor(data.olderCursor)
    } catch { setOlderError(true) }
    finally { setLoadingOlder(false) }
  }

  const awaitingPersistedAssistant = useMemo(() => {
    if (sending || streamingContent !== null) return false
    return assistantNeedsServerHydration(messages[messages.length - 1])
  }, [messages, sending, streamingContent])

  const composerBusy = sending || (awaitingPersistedAssistant && !hydrationTimedOut)
  const composerBusyRef = useRef(composerBusy)
  composerBusyRef.current = composerBusy
  const sessionClosedRef = useRef(sessionClosed)
  sessionClosedRef.current = sessionClosed

  // The composer owns the idle/typing glow so keystrokes stay inside it.
  const glowOwnedByTurn = composerBusy || Boolean(streamingContent?.length)

  useEffect(() => {
    const streamLen = streamingContent?.length ?? 0

    if (streamLen > 0) {
      const progress = Math.min(streamLen / 1200, 1)
      setGlow({
        thoughtLight: 0.34 + progress * 0.16,
        glowOriginY: 0.22 + progress * 0.28,
      })
      return
    }

    if (composerBusy) {
      setGlow({ thoughtLight: 0.3, glowOriginY: 0.18 })
    }
  }, [composerBusy, streamingContent, setGlow])

  useEffect(() => () => setGlow({ thoughtLight: 0, glowOriginY: 0 }), [setGlow])

  const inputGlowStrength = thoughtLight * Math.max(0, 1 - glowOriginY * 0.9)

  useEffect(() => {
    onSendingChange?.(composerBusy)
  }, [composerBusy, onSendingChange])

  const syncAssistantFromServer = async (attempt: ResponseAttempt): Promise<string | null> => {
    try {
      const response = await fetch(`/api/exploration/sessions/${session.id}/messages`)
      if (!response.ok) return null
      const data = (await response.json()) as { messages?: ChatMessage[] }
      const serverMessages = data.messages ?? []
      return findRecoverableResponse(serverMessages, attempt)?.content ?? null
    } catch {
      return null
    }
  }

  const syncTranscriptFromServer = async (): Promise<ChatMessage[] | null> => {
    try {
      const response = await fetch(`/api/exploration/sessions/${session.id}/messages`)
      if (!response.ok) return null
      const data = (await response.json()) as { messages?: ChatMessage[]; olderCursor?: number | null }
      if (!data.messages) return null
      const firstTurn = Math.min(...data.messages.map(message => message.turnNumber ?? Infinity))
      return mergeUserAttachmentReceipts(messages, [
        ...messages.filter(message => (message.turnNumber ?? Infinity) < firstTurn),
        ...data.messages,
      ])
    } catch {
      return null
    }
  }

  const syncAssistantWithRetry = async (attempt: ResponseAttempt | null, signal: AbortSignal): Promise<string | null> => {
    if (!attempt) return null
    for (let retry = 0; retry < STREAM_RECOVERY_ATTEMPTS; retry++) {
      if (signal.aborted) return null
      const recovered = await syncAssistantFromServer(attempt)
      if (recovered) return recovered
      await new Promise((resolve) => setTimeout(resolve, STREAM_RECOVERY_INTERVAL_MS))
    }
    return null
  }

  // Path B / refresh mid-turn: write-ahead assistant is empty until finalize.
  // Poll GET until content lands so we never leave a blank Reasoning Path shell.
  useEffect(() => {
    if (!awaitingPersistedAssistant || hydrationTimedOut) return
    let cancelled = false
    const startedAt = Date.now()

    const poll = async () => {
      while (!cancelled && Date.now() - startedAt < AWAITING_ASSISTANT_MAX_MS) {
        const serverMessages = await syncTranscriptFromServer()
        if (cancelled) return
        if (serverMessages) {
          const last = serverMessages[serverMessages.length - 1]
          if (
            last?.role === 'assistant' &&
            !assistantNeedsServerHydration(last)
          ) {
            setMessages(serverMessages)
            const ideas = last.retrievedIdeas
            if (ideas?.length) onRetrievedIdeasUpdate?.(ideas)
            setSilenceRefreshKey((k) => k + 1)
            setActionItemRefreshKey((k) => k + 1)
            return
          }
        }
        await new Promise((resolve) => setTimeout(resolve, AWAITING_ASSISTANT_POLL_MS))
      }
      if (!cancelled) setHydrationTimedOut(true)
    }

    void poll()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- poll while trailing assistant incomplete
  }, [awaitingPersistedAssistant, hydrationTimedOut, session.id])

  const sendMessage = async (rawMessage: string, options: SendMessageOptions = {}) => {
    const userMessage = buildMessageWithQuote(rawMessage, options.quotedSelection ?? quotedSelection)
    const hasAttachments = attachmentsHaveText(options.attachments ?? [])
    if ((!userMessage && !hasAttachments && options.turnAction !== 'regenerate') || sending) return

    abortRef.current?.abort()
    const abortController = new AbortController()
    abortRef.current = abortController

    setSending(true)
    setResponseError(null)
    setPrepStatus('Preparing your response…')
    setHasStreamStarted(false)
    onStreamStatus?.(null)
    stickToBottomRef.current = true

    if (!options.skipOptimisticUser) {
      setMessages((prev) => {
        const nextTurn =
          Math.max(0, ...prev.map((m) => m.turnNumber ?? 0)) + 1 || session.turn_count + 1
        const next = [
          ...prev,
          {
            role: 'user' as const,
            content: userMessage || ATTACHED_SOURCE_WORKING_LINE,
            turnNumber: nextTurn,
            attachments: options.attachments?.length
              ? toAttachmentReceipts(options.attachments)
              : undefined,
          },
        ]
        requestAnimationFrame(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
        })
        return next
      })
    }

    setStreamingContent(null)
    pendingStreamRef.current = ''
    currentRetrievedIdeasRef.current = []
    setCurrentRetrievedIdeas([])
    setQuotedSelection(null)
    setEditFromTurn(null)
    clearComposerDraft(session.id)

    const payload: Record<string, unknown> = {
      content: userMessage || (hasAttachments ? ATTACHED_SOURCE_WORKING_LINE : rawMessage) || ' ',
    }
    if (options.attachments?.length) payload.attachments = parseSessionAttachments(options.attachments)
    if (options.mentions?.length) payload.mentions = options.mentions
    const selection = options.quotedSelection ?? quotedSelection
    if (selection) {
      payload.quoted_selection = {
        text: selection.text,
        message_index: selection.messageIndex,
        role: selection.role,
      }
    }
    if (options.turnAction && options.turnAction !== 'normal') {
      payload.turn_action = options.turnAction
    }
    if (options.replaceFromTurn != null) {
      payload.replace_from_turn = options.replaceFromTurn
    }

    let responseAttempt: ResponseAttempt | null = null
    let requestRejected = false
    try {
      let response: Response
      try {
        response = await fetchTurnWithPersistLock(
          session.id,
          payload,
          abortController.signal,
          (label) => {
            setPrepStatus(label)
            onStreamStatus?.(label)
          }
        )
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          requestRejected = true
          if (err instanceof Error && err.message === SESSION_ENDED_COPY) {
            onSessionClosed?.()
          }
        }
        throw err
      }
      if (!response.body) throw new Error('No response body')

      let persistCommitted = false
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let accumulated = ''
      const frames = new TurnStreamDecoder()

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        const frame = frames.push(decoder.decode(value, { stream: true }))
        for (const status of frame.statuses) {
          setPrepStatus(status.label)
          onStreamStatus?.(status.label)
          if (status.attempt) {
            responseAttempt = status.attempt
            setHydrationTimedOut(false)
          }
          if (status.step === 'committed') persistCommitted = true
        }
        for (const meta of frame.metas) {
          currentRetrievedIdeasRef.current = meta.ideas
          setCurrentRetrievedIdeas(meta.ideas)
          onTurnStreamMeta?.(meta)
        }
        if (frame.text) {
          accumulated += frame.text
          const visible = sanitizeTurnStreamText(accumulated)
          pendingStreamRef.current = visible
          onStreamProgress?.(visible)
          if (!holdStreamRevealRef.current) {
            setHasStreamStarted(true)
            setStreamingContent(visible)
          }
        }
      }
      accumulated += frames.push(decoder.decode()).text + frames.finish()

      accumulated = sanitizeTurnStreamText(accumulated).trim()

      if (!accumulated.trim()) {
        const recovered = await syncAssistantWithRetry(responseAttempt, abortController.signal)
        if (recovered) {
          accumulated = recovered
          pendingStreamRef.current = recovered
          persistCommitted = true
        }
      }

      if (!accumulated.trim()) {
        throw new Error('Empty explorer response')
      }

      if (!holdStreamRevealRef.current) {
        setStreamingContent(accumulated)
      }

      // The persisted row id lets per-response details resolve without a reload.
      const attemptMessageId = responseAttempt?.assistantMessageId
      setMessages((prev) => {
        const last = prev[prev.length - 1]
        const lastUserTurn = [...prev]
          .reverse()
          .find((m) => m.role === 'user')?.turnNumber
        if (last?.role === 'assistant') {
          if (last.content === accumulated && (last.id || !attemptMessageId)) return prev
          return [
            ...prev.slice(0, -1),
            {
              ...last,
              id: last.id ?? attemptMessageId,
              content: accumulated,
              turnNumber: last.turnNumber ?? lastUserTurn,
              retrievedIdeas: [...currentRetrievedIdeasRef.current],
              streamStatus: persistCommitted ? 'complete' : 'streaming',
            },
          ]
        }
        return [
          ...prev,
          {
            id: attemptMessageId,
            role: 'assistant',
            content: accumulated,
            turnNumber: lastUserTurn,
            retrievedIdeas: [...currentRetrievedIdeasRef.current],
            streamStatus: persistCommitted ? 'complete' : 'streaming',
          },
        ]
      })
      onRetrievedIdeasUpdate?.(currentRetrievedIdeasRef.current)
      currentRetrievedIdeasRef.current = []
      setCurrentRetrievedIdeas([])
      setStreamingContent(null)
      onStreamStatus?.(null)
      setSilenceRefreshKey((k) => k + 1)
      setActionItemRefreshKey((k) => k + 1)
      window.setTimeout(() => {
        setSilenceRefreshKey((k) => k + 1)
        setActionItemRefreshKey((k) => k + 1)
      }, 2500)
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStreamingContent(null)
        onStreamStatus?.(null)
        return
      }
      console.error('[SessionChat] send failed:', err)
      // Long buffered/verification turns can drop the HTTP stream after the
      // server already persisted the assistant reply — recover from GET before
      // showing a generic failure.
      const recovered = requestRejected ? null : await syncAssistantWithRetry(responseAttempt, abortController.signal)
      if (recovered) {
        pendingStreamRef.current = recovered
        const recoveredMessageId = responseAttempt?.assistantMessageId
        setMessages((prev) => {
          const lastUserTurn = [...prev]
            .reverse()
            .find((m) => m.role === 'user')?.turnNumber
          const last = prev[prev.length - 1]
          if (
            last?.role === 'assistant' &&
            last.content === recovered &&
            (last.id || !recoveredMessageId)
          ) {
            return prev
          }
          if (last?.role === 'assistant') {
            return [
              ...prev.slice(0, -1),
              {
                ...last,
                id: last.id ?? recoveredMessageId,
                content: recovered,
                turnNumber: last.turnNumber ?? lastUserTurn,
                streamStatus: 'complete',
              },
            ]
          }
          return [
            ...prev,
            { id: recoveredMessageId, role: 'assistant', content: recovered, turnNumber: lastUserTurn, streamStatus: 'complete' },
          ]
        })
        setStreamingContent(null)
        onStreamStatus?.(null)
        setSilenceRefreshKey((k) => k + 1)
        setActionItemRefreshKey((k) => k + 1)
        return
      }
      onTurnStreamError?.()
      const serverMessages = await syncTranscriptFromServer()
      if (serverMessages) setMessages(serverMessages)
      if (!options.skipOptimisticUser) {
        composerHandleRef.current?.setValue(rawMessage)
        setQuotedSelection(selection ?? null)
      }
      setResponseError(requestRejected && err instanceof Error
        ? err.message
        : 'The response could not be recovered. Your submitted message is preserved if it reached the server; you can retry.')
      setStreamingContent(null)
      onStreamStatus?.(null)
    } finally {
      setSending(false)
      setHasStreamStarted(false)
      onStreamStatus?.(null)
      abortRef.current = null
    }
  }

  const handleStop = () => {
    abortRef.current?.abort()
    setSending(false)
    setStreamingContent(null)
    onStreamStatus?.(null)
    setHasStreamStarted(false)
  }

  const handleSend = (text: string, extras?: ComposerSendExtras): boolean => {
    const userMessage = text.trim()
    if (!userMessage && !extras?.attachments?.length) return false
    if (sessionClosedRef.current) return false
    if (composerBusyRef.current) return false
    void sendMessage(userMessage, {
      replaceFromTurn: editFromTurn ?? undefined,
      attachments: extras?.attachments,
      mentions: extras?.mentions,
    })
    return true
  }

  const handleSelectionReply = useCallback((selection: QuotedSelection) => {
    // Bubble only — do not insert "> quote" into the composer, and do not
    // focus the textarea (focus would clear the native highlight immediately).
    setQuotedSelection(selection)
  }, [])

  const handleSelectionCopy = useCallback(async (selection: QuotedSelection) => {
    try {
      await navigator.clipboard.writeText(selection.text)
    } catch {
      // ignore
    }
  }, [])

  const saveTextToGraph = useCallback(async (text: string) => {
    try {
      await fetch('/api/capture/ideas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ideas: [text.trim()] }),
      })
    } catch (err) {
      console.error('[SessionChat] save to graph failed:', err)
    }
  }, [])

  const handleSelectionSave = useCallback(
    async (selection: QuotedSelection) => {
      await saveTextToGraph(selection.text)
    },
    [saveTextToGraph]
  )

  const sendMessageRef = useRef(sendMessage)
  useEffect(() => { sendMessageRef.current = sendMessage })

  const togglePin = useCallback((index: number) => {
    setPinnedIndices((prev) => {
      const next = prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index]
      savePinnedIndices(session.id, next)
      return next
    })
  }, [session.id])

  const setFeedback = useCallback((index: number, value: MessageFeedback) => {
    setMessageFeedback((prev) => {
      const next = { ...prev, [index]: value }
      saveMessageFeedback(session.id, next)
      return next
    })
  }, [session.id])

  const handleEditUserMessage = useCallback((index: number) => {
    setMessages((prev) => {
      const message = prev[index]
      if (!message || message.role !== 'user') return prev
      composerHandleRef.current?.setValue(message.content)
      setEditFromTurn(Math.floor(index / 2) + 1)
      queueMicrotask(() => composerHandleRef.current?.focus())
      return prev.slice(0, index)
    })
  }, [])

  const handleRegenerate = useCallback(async () => {
    setMessages((prev) => {
      if (prev[prev.length - 1]?.role === 'assistant') return prev.slice(0, -1)
      return prev
    })
    await sendMessageRef.current('', { turnAction: 'regenerate', skipOptimisticUser: true })
  }, [])

  const handleContinue = useCallback(async () => {
    await sendMessageRef.current('Continue from where you left off.', { turnAction: 'continue' })
  }, [])

  const handleReformat = useCallback(async (platform: ReformatPlatform) => {
    const source = collectLiveConvertSource(messages, session.entry_angle)
    await sendMessageRef.current(buildReformatPrompt(platform, source))
  }, [messages, session.entry_angle])

  const jumpToMessage = useCallback((index: number) => {
    const container = scrollContainerRef.current
    if (!container) return
    const el = container.querySelector(`[data-message-index="${index}"]`)
    if (el) scrollElementIntoContainer(container, el, 920)
  }, [])

  const handleSaveMessageToGraph = useCallback(
    (content: string) => {
      void saveTextToGraph(content)
    },
    [saveTextToGraph]
  )

  useEffect(() => {
    if (autoStartedRef.current) return
    if (initialMessages.length > 0) return
    if (session.turn_count > 0) return
    if (!session.entry_angle.trim()) return
    // Free sessions always open on entry_angle. Capture Path B (angle/question
    // with empty transcript) also needs the first turn to start in-session.
    if (session.entry_type !== 'free' && !autoStartCaptureEntry) return
    const timer = window.setTimeout(() => {
      autoStartedRef.current = true
      const extras = takeHomeTurnExtras(session.id)
      void sendMessageRef.current(session.entry_angle, extras ?? undefined)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [
    session.id,
    session.entry_type,
    session.entry_angle,
    session.turn_count,
    initialMessages.length,
    autoStartCaptureEntry,
  ])

  // Transcribed speech lands in the composer as text — the thinker still sends.
  const handleVoice = () => {
    if (isTranscribing) return
    if (isRecording) {
      voiceRecorderRef.current?.stop()
      return
    }
    setVoiceError(null)
    void (async () => {
      const handle = await startVoiceRecording({
        onRecorded: async (recording) => {
          voiceRecorderRef.current = null
          setIsRecording(false)
          setIsTranscribing(true)
          const result = await transcribeRecording(recording)
          setIsTranscribing(false)
          if (result.ok) composerHandleRef.current?.appendText(result.text)
          else setVoiceError(result.error)
        },
        onError: (message) => {
          voiceRecorderRef.current = null
          setIsRecording(false)
          setVoiceError(message)
        },
      })
      if (!handle) return
      voiceRecorderRef.current = handle
      setIsRecording(true)
    })()
  }

  // Stable identities so memo(ExplorerComposer) survives parent re-renders.
  const composerActionsRef = useRef({
    send: handleSend,
    stop: handleStop,
    voice: handleVoice,
  })
  useEffect(() => {
    composerActionsRef.current = { send: handleSend, stop: handleStop, voice: handleVoice }
  })

  const handleComposerSend = useCallback((text: string, extras: ComposerSendExtras) => {
    return composerActionsRef.current.send(text, extras)
  }, [])
  const handleComposerStop = useCallback(() => composerActionsRef.current.stop(), [])
  const handleComposerVoice = useCallback(() => composerActionsRef.current.voice(), [])
  const handleClearQuote = useCallback(() => setQuotedSelection(null), [])
  const handleSilenceResolved = useCallback(() => setSilenceProposal(null), [setSilenceProposal])
  const handleActionItemResolved = useCallback(
    () => setActionItemProposal(null),
    [setActionItemProposal]
  )

  const showEmptyState =
    messages.length === 0 &&
    streamingContent === null &&
    !sending &&
    !ritualActive &&
    !awaitingPersistedAssistant

  const showContextRitual =
    (sending && streamingContent === null && (ritualActive || holdStreamReveal)) ||
    (awaitingPersistedAssistant && !hydrationTimedOut)

  const liveAssistant =
    streamingContent !== null && streamingContent.length > 0
      ? {
          role: 'assistant' as const,
          content: streamingContent,
          retrievedIdeas: currentRetrievedIdeas,
        }
      : null

  return (
    <motion.div
      className={className}
      initial={variants.fade.initial}
      animate={variants.fade.animate}
      transition={variants.fade.transition}
      style={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        zIndex: 1,
      }}
    >
      <ExplorerSelectionLayer
        containerRef={scrollContainerRef}
        enabled={!sending}
        onReply={handleSelectionReply}
        onCopy={handleSelectionCopy}
        onSave={handleSelectionSave}
      />
      <div
        ref={scrollContainerRef}
        className="exploration-scroll purple-scroll"
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          paddingLeft: isMobile ? 16 : 32,
          paddingRight: isMobile ? 16 : 'max(16px, min(340px, 36vw))',
          paddingTop: isMobile ? 24 : 40,
          paddingBottom: 16,
        }}
      >
        {nextOlderCursor && <button type="button" disabled={loadingOlder} onClick={() => void loadOlderMessages()}
          style={{ display: 'block', margin: '0 auto 20px', color: colors.foregroundMuted, cursor: 'pointer' }}>
          {loadingOlder ? 'Loading earlier messages…' : 'Load earlier messages'}
        </button>}
        {olderError && <p role="status">Earlier messages could not load. Try again.</p>}
        {(responseError || (awaitingPersistedAssistant && hydrationTimedOut && !sending)) && (
          <div role="status" style={{ color: colors.foregroundMuted, fontSize: 14, lineHeight: 1.7, marginBottom: 20 }}>
            {responseError ?? 'This response is taking longer than expected. You can retry; a response still running on the server will not be interrupted.'}
            {awaitingPersistedAssistant && hydrationTimedOut && (
              <button type="button" disabled={sending} onClick={() => void handleRegenerate()}
                style={{ display: 'block', marginTop: 8, color: colors.hero, textDecoration: 'underline', cursor: 'pointer' }}>
                Retry response
              </button>
            )}
          </div>
        )}
        {showEmptyState ? (
          <motion.div
            initial={variants.fadeUp.initial}
            animate={variants.fadeUp.animate}
            transition={variants.fadeUp.transition}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: 'calc(100% - 80px)',
              gap: 20,
              textAlign: 'center',
              padding: '0 32px',
            }}
          >
            <NeuralPulse size={64} />
            <p
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 15,
                color: colors.foregroundMuted,
                lineHeight: 1.75,
                maxWidth: 380,
                margin: 0,
              }}
            >
              {session.entry_type === 'free' ? (
                <>
                  {explorerCopy.sessionWaking}
                  <motion.span
                    animate={{ opacity: [1, 0.3, 1] }}
                    transition={{ duration: 1.4, repeat: Infinity }}
                  >
                    ...
                  </motion.span>
                </>
              ) : (
                <>
                  {explorerCopy.sessionReady}
                  <br />
                  <span style={{ color: `rgba(${colors.accentRgb}, 0.6)`, fontSize: 13 }}>
                    {explorerCopy.sessionReadySub}
                  </span>
                </>
              )}
            </p>
          </motion.div>
        ) : (
          <SessionMessageList
            messages={messages}
            liveAssistant={liveAssistant}
            pinnedIndices={pinnedIndices}
            messageFeedback={messageFeedback}
            sinceLastVisitFrom={sinceLastVisitFrom}
            showContextRitual={showContextRitual}
            prepStatus={prepStatus}
            responseLabel={responseLabel}
            emergingThemes={emergingThemes}
            sessionId={session.id}
            silenceProposal={silenceProposal}
            onSilenceResolved={handleSilenceResolved}
            actionItemProposal={actionItemProposal}
            onActionItemResolved={handleActionItemResolved}
            onIdeasHover={onIdeasHover}
            onRegisterIdeaAnchor={handleRegisterIdeaAnchor}
            onPin={togglePin}
            onFeedback={setFeedback}
            onEditUser={handleEditUserMessage}
            onRegenerate={handleRegenerate}
            onContinue={handleContinue}
            onSaveToGraph={handleSaveMessageToGraph}
            onReformat={handleReformat}
            onJump={jumpToMessage}
            messagesEndRef={messagesEndRef}
          />
        )}
      </div>

      <div
        className="session-input-bar"
        style={{
          flexShrink: 0,
          position: 'relative',
          zIndex: 5,
          padding: isMobile ? '10px 12px 20px' : '16px 24px max(28px, env(safe-area-inset-bottom, 28px))',
          paddingRight: isMobile ? '12px' : 'max(24px, min(320px, 34vw))',
          background: 'linear-gradient(to top, rgba(10,9,20,0.98) 0%, rgba(10,9,20,0.9) 40%, transparent 100%)',
          pointerEvents: 'none',
        }}
      >
        {showJumpToLatest && (
          <button type="button" onClick={() => {
            stickToBottomRef.current = true
            const container = scrollContainerRef.current
            if (container) container.scrollTop = container.scrollHeight
            setShowJumpToLatest(false)
          }} style={{ pointerEvents: 'auto', display: 'block', margin: '0 auto 10px', padding: '8px 14px',
            borderRadius: 20, border: '1px solid rgba(167,139,250,0.5)', color: '#ede9fe', background: '#201635' }}>
            Jump to latest ↓
          </button>
        )}
        <motion.div
          aria-hidden
          animate={{ opacity: inputGlowStrength }}
          transition={{ duration: 0.85, ease: 'easeOut' }}
          style={{
            position: 'absolute',
            left: '8%',
            right: '8%',
            bottom: 8,
            height: 100,
            background: `radial-gradient(ellipse at 50% 85%, ${mind.glow(0.1)} 0%, transparent 72%)`,
            pointerEvents: 'none',
            zIndex: 0,
          }}
        />
        <motion.div
          style={{ pointerEvents: 'auto', position: 'relative', zIndex: 1 }}
          animate={{ opacity: composerBusy ? 0.88 : 1 }}
          transition={springs.gentle}
        >
          <ExplorerComposer
            sessionId={session.id}
            onSend={handleComposerSend}
            onStop={handleComposerStop}
            sending={composerBusy}
            sendError={responseError}
            sessionClosed={sessionClosed}
            isStreaming={hasStreamStarted}
            isMobile={isMobile}
            quotedSelection={quotedSelection}
            onClearQuote={handleClearQuote}
            onVoice={handleComposerVoice}
            isRecording={isRecording}
            isTranscribing={isTranscribing}
            voiceError={voiceError}
            handleRef={composerHandleRef}
            glowSuspended={glowOwnedByTurn}
          />
        </motion.div>
      </div>
    </motion.div>
  )
}
