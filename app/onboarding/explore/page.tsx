'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import OnboardingWordmark from '@/app/components/onboarding/OnboardingWordmark'
import MessageBubble from '@/app/exploration/[sessionId]/_components/MessageBubble'
import ExplorationGraphBackground from '@/app/exploration/[sessionId]/_components/ExplorationGraphBackground'
import ExplorationPageShell from '@/components/ExplorationPageShell'
import NeuralPulse from '@/components/exploration/NeuralPulse'
import { colors, glass, mind, radii } from '@/lib/design-tokens'
import { explorerCopy } from '@/lib/exploration/explorer-vocabulary'
import { useMindWorkspace } from '@/lib/mind-workspace-context'
import {
  pillViolet,
  applyPillVioletHover,
  resetPillVioletHover,
} from '@/lib/ui/pill-button'

type PageState = 'loading' | 'ready' | 'typing' | 'thinking' | 'gate'

type ExplorerThought = {
  question: string
  answer: string
  classification: string
  reframe: string
}

type ExplorerMessage = {
  role: 'user' | 'assistant'
  content: string
}

const Q1_QUESTION =
  "What's a problem you keep returning to that you haven't resolved yet?"

const FALLBACK_RESPONSE =
  "The pattern across your three answers points to something you haven't named directly yet. What would change if you did?"

function OnboardingExploreContent() {
  const router = useRouter()
  const { thoughtLight, glowOriginY, setGlow } = useMindWorkspace()
  const [pageState, setPageState] = useState<PageState>('loading')
  const [messages, setMessages] = useState<ExplorerMessage[]>([])
  const [input, setInput] = useState('')
  const [turnNumber, setTurnNumber] = useState(1)
  const [thoughts, setThoughts] = useState<ExplorerThought[]>([])
  const [isFocused, setIsFocused] = useState(false)
  const [isMobile, setIsMobile] = useState(false)

  const inputRef = useRef<HTMLTextAreaElement>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const insightRef = useRef('')

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768)
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [])

  useEffect(() => {
    const q1 = sessionStorage.getItem('ob_first_thought')
    const q1c = sessionStorage.getItem('ob_classification') ?? 'surface'
    const q1r = sessionStorage.getItem('ob_reframe') ?? ''

    const q2 = sessionStorage.getItem('ob_second_thought') ?? ''
    const q2q = sessionStorage.getItem('ob_second_question') ?? ''
    const q2c = sessionStorage.getItem('ob_second_classification') ?? 'surface'
    const q2r = sessionStorage.getItem('ob_second_reframe') ?? ''

    const q3 = sessionStorage.getItem('ob_third_thought') ?? ''
    const q3q = sessionStorage.getItem('ob_third_question') ?? ''
    const q3c = sessionStorage.getItem('ob_third_classification') ?? 'surface'
    const q3r = sessionStorage.getItem('ob_third_reframe') ?? ''
    const insight = sessionStorage.getItem('ob_insight') ?? ''

    if (!q1?.trim()) {
      router.push('/onboarding/welcome')
      return
    }

    const builtArray: ExplorerThought[] = [
      {
        question: Q1_QUESTION,
        answer: q1,
        classification: q1c,
        reframe: q1r,
      },
    ]

    if (q2.trim()) {
      builtArray.push({
        question: q2q,
        answer: q2,
        classification: q2c,
        reframe: q2r,
      })
    }

    if (q3.trim()) {
      builtArray.push({
        question: q3q,
        answer: q3,
        classification: q3c,
        reframe: q3r,
      })
    }

    setThoughts(builtArray)
    sessionStorage.setItem('ob_explorer_thoughts', JSON.stringify(builtArray))
    insightRef.current = insight

    async function loadOpening() {
      try {
        const res = await fetch('/api/onboarding/explore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            thoughts: builtArray,
            messages: [],
            turnNumber: 1,
            synthesis: insight,
          }),
        })
        const data = (await res.json()) as { response?: string }
        setMessages([
          { role: 'assistant', content: data.response?.trim() || FALLBACK_RESPONSE },
        ])
        setPageState('ready')
        setTurnNumber(1)
      } catch {
        setMessages([{ role: 'assistant', content: FALLBACK_RESPONSE }])
        setPageState('ready')
        setTurnNumber(1)
      }
    }

    void loadOpening()
  }, [router])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, pageState])

  useEffect(() => {
    setGlow({
      thoughtLight: input.length > 0 ? 0.45 : pageState === 'thinking' ? 0.3 : 0.12,
      glowOriginY: 0,
    })
  }, [input.length, pageState, setGlow])

  async function handleSend() {
    const trimmed = input.trim()
    if (!trimmed || pageState !== 'ready') return

    const userMessage: ExplorerMessage = { role: 'user', content: trimmed }
    const updatedMessages = [...messages, userMessage]

    setMessages(updatedMessages)
    setInput('')
    setPageState('thinking')

    const apiTurnNumber = Math.min(turnNumber + 1, 2) as 1 | 2

    try {
      const res = await fetch('/api/onboarding/explore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          thoughts,
          messages: updatedMessages,
          turnNumber: apiTurnNumber,
          synthesis: insightRef.current,
        }),
      })
      if (res.status === 429) {
        setPageState('gate')
        return
      }
      const data = (await res.json()) as { response?: string }
      const assistantMessage: ExplorerMessage = {
        role: 'assistant',
        content: data.response?.trim() || FALLBACK_RESPONSE,
      }
      const finalMessages = [...updatedMessages, assistantMessage]
      setMessages(finalMessages)
      sessionStorage.setItem('ob_explorer_session', JSON.stringify(finalMessages))

      if (turnNumber >= 2) {
        setPageState('gate')
      } else {
        setTurnNumber(prev => prev + 1)
        setPageState('ready')
        window.setTimeout(() => inputRef.current?.focus(), 100)
      }
    } catch {
      const assistantMessage: ExplorerMessage = {
        role: 'assistant',
        content: FALLBACK_RESPONSE,
      }
      const finalMessages = [...updatedMessages, assistantMessage]
      setMessages(finalMessages)
      sessionStorage.setItem('ob_explorer_session', JSON.stringify(finalMessages))

      if (turnNumber >= 2) {
        setPageState('gate')
      } else {
        setTurnNumber(prev => prev + 1)
        setPageState('ready')
        window.setTimeout(() => inputRef.current?.focus(), 100)
      }
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void handleSend()
    }
  }

  const sendDisabled = pageState !== 'ready' || !input.trim()
  const isThinking = pageState === 'thinking'
  const inputGlowStrength = input.length > 0 ? 0.35 : 0.08

  return (
    <>
      {/* Top chrome — same role as SessionHeader: fixed height bar across stage */}
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          flexShrink: 0,
          minHeight: 56,
          padding: '14px 20px',
          ...glass.explorationSessionBar,
        }}
      >
        <OnboardingWordmark idPrefix="ob-explore" />
        <button
          type="button"
          onClick={() => router.push('/signup?next=/onboarding/finish')}
          style={{
            background: 'none',
            border: 'none',
            padding: 0,
            fontFamily: 'Inter, sans-serif',
            fontSize: 13,
            fontWeight: 500,
            color: mind.greyMuted,
            cursor: 'pointer',
          }}
        >
          Skip to signup
        </button>
      </header>

      {/* Stage — identical structure to ExplorationStageClient */}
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
              pulsingNodeIds={[]}
              thoughtLight={thoughtLight}
              glowOriginY={glowOriginY}
              wakeActive={isThinking || pageState === 'loading'}
            />
          </div>
        </div>

        {/* Chat layer — mirrors SessionChat absolute inset layout */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            zIndex: 1,
          }}
        >
          {pageState === 'loading' ? (
            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                minHeight: 0,
                gap: 20,
                padding: isMobile ? '0 16px' : '0 32px',
              }}
            >
              <NeuralPulse
                size={64}
                label="Aevron is reading your thinking..."
                sublabel="Preparing your Explorer session"
              />
            </div>
          ) : (
            <>
              <div
                className="exploration-scroll purple-scroll"
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflowY: 'auto',
                  paddingLeft: isMobile ? 16 : 32,
                  paddingRight: isMobile ? 16 : 32,
                  paddingTop: isMobile ? 24 : 40,
                  paddingBottom: 16,
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
                  {messages.map((message, index) => (
                    <div
                      key={`msg-${index}`}
                      className={
                        message.role === 'assistant'
                          ? 'onboarding-explore-message'
                          : undefined
                      }
                      style={{
                        flexShrink: 0,
                        width: '100%',
                        display: 'flex',
                        flexDirection: 'column',
                      }}
                    >
                      <MessageBubble
                        role={message.role}
                        content={message.content}
                        messageIndex={index}
                        showInlineIdeaTooltip={false}
                      />
                    </div>
                  ))}

                  {isThinking ? (
                    <div style={{ width: '100%', flexShrink: 0 }}>
                      <div
                        style={{
                          maxWidth: '85%',
                          padding: '16px 18px',
                          ...mind.responseFloat,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 10,
                        }}
                      >
                        <p style={{ ...mind.label, margin: 0 }}>
                          {explorerCopy.contextRitualTitle}
                        </p>
                        <NeuralPulse compact size={40} />
                      </div>
                    </div>
                  ) : null}

                  <div ref={messagesEndRef} style={{ height: 1, flexShrink: 0 }} />
                </div>
              </div>

              {/* Input bar — SessionChat geometry */}
              <div
                className="session-input-bar"
                style={{
                  flexShrink: 0,
                  position: 'relative',
                  zIndex: 5,
                  padding: isMobile
                    ? '10px 12px 20px'
                    : '16px 24px max(28px, env(safe-area-inset-bottom, 28px))',
                  background:
                    'linear-gradient(to top, rgba(10,9,20,0.98) 0%, rgba(10,9,20,0.9) 40%, transparent 100%)',
                  pointerEvents: 'none',
                }}
              >
                <div
                  aria-hidden
                  style={{
                    position: 'absolute',
                    left: '8%',
                    right: '8%',
                    bottom: 8,
                    height: 100,
                    background: `radial-gradient(ellipse at 50% 85%, ${mind.glow(0.1)} 0%, transparent 72%)`,
                    pointerEvents: 'none',
                    zIndex: 0,
                    opacity: inputGlowStrength,
                  }}
                />

                <div style={{ pointerEvents: 'auto', position: 'relative', zIndex: 1 }}>
                  {pageState === 'gate' ? (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 20,
                        width: '100%',
                        marginBottom: 12,
                        padding: '16px 20px',
                        boxSizing: 'border-box',
                        ...mind.responseFloat,
                        background: 'rgba(14, 12, 26, 0.42)',
                        border: '0.5px solid rgba(139,92,246,0.28)',
                        borderRadius: radii.sheet,
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                        <p
                          style={{
                            margin: '0 0 4px',
                            fontFamily: 'Inter, sans-serif',
                            fontSize: 15,
                            fontWeight: 600,
                            color: '#e2e8f0',
                          }}
                        >
                          Enjoying this?
                        </p>
                        <p
                          style={{
                            margin: 0,
                            fontFamily: 'Inter, sans-serif',
                            fontSize: 13,
                            color: '#64748b',
                            lineHeight: 1.5,
                          }}
                        >
                          Sign up to keep going — your thinking and this conversation are saved.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => router.push('/signup?next=/onboarding/finish')}
                        style={{
                          ...pillViolet,
                          padding: '8px 18px',
                          fontSize: 13,
                          flexShrink: 0,
                        }}
                        onMouseEnter={e => applyPillVioletHover(e.currentTarget)}
                        onMouseLeave={e => resetPillVioletHover(e.currentTarget)}
                      >
                        Continue with Aevron
                      </button>
                    </div>
                  ) : null}

                  <div
                    style={{
                      position: 'relative',
                      display: 'flex',
                      flexDirection: 'column',
                      borderRadius: radii.sheet,
                      background: isFocused
                        ? 'rgba(16, 12, 32, 0.78)'
                        : 'rgba(14, 10, 28, 0.72)',
                      border: `1px solid ${
                        isFocused
                          ? `rgba(${colors.accentRgb}, 0.32)`
                          : 'rgba(255,255,255,0.08)'
                      }`,
                      backdropFilter: 'blur(40px) saturate(160%) brightness(0.92)',
                      WebkitBackdropFilter: 'blur(40px) saturate(160%) brightness(0.92)',
                      boxShadow: isFocused
                        ? `0 0 24px ${mind.glow(0.08)}, 0 16px 48px rgba(0,0,0,0.65), inset 0 1px 0 rgba(255,255,255,0.08)`
                        : `0 4px 28px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.05)`,
                      overflow: 'hidden',
                      opacity: pageState === 'gate' ? 0.55 : 1,
                    }}
                  >
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        borderRadius: radii.sheet,
                        background: `radial-gradient(ellipse at 40% 0%, rgba(${colors.accentRgb}, 0.03) 0%, transparent 65%),
                          linear-gradient(to bottom, rgba(255,255,255,0.02) 0%, transparent 40%)`,
                        pointerEvents: 'none',
                        zIndex: 0,
                      }}
                    />
                    <textarea
                      ref={inputRef}
                      value={input}
                      onChange={e => setInput(e.target.value)}
                      onKeyDown={handleKeyDown}
                      onFocus={() => setIsFocused(true)}
                      onBlur={() => setIsFocused(false)}
                      disabled={pageState !== 'ready'}
                      rows={2}
                      placeholder={
                        pageState === 'gate'
                          ? 'Sign up to continue exploring'
                          : 'Think out loud, make a claim, ask a question...'
                      }
                      aria-label="Reply"
                      style={{
                        width: '100%',
                        minHeight: 'clamp(44px, 6vh, 64px)',
                        maxHeight: 'clamp(80px, 18vh, 160px)',
                        resize: 'none',
                        background: 'transparent',
                        border: 'none',
                        outline: 'none',
                        padding: '12px 18px 10px',
                        color: colors.foreground,
                        fontSize: 'clamp(13px, 3.5vw, 15px)',
                        lineHeight: 1.7,
                        fontFamily: 'Inter, sans-serif',
                        boxSizing: 'border-box',
                        display: 'block',
                        position: 'relative',
                        zIndex: 1,
                        overflowY: 'auto',
                      }}
                    />

                    <div
                      style={{
                        flexShrink: 0,
                        position: 'relative',
                        zIndex: 1,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'flex-end',
                        padding: '8px 12px 10px',
                        borderTop: '0.5px solid rgba(255,255,255,0.06)',
                        background: 'rgba(14, 10, 28, 0.72)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => void handleSend()}
                        disabled={sendDisabled}
                        aria-label="Send"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: 34,
                          height: 34,
                          borderRadius: '50%',
                          border: `1px solid rgba(${colors.accentRgb}, ${sendDisabled ? '0.12' : '0.35'})`,
                          background: sendDisabled
                            ? 'rgba(255,255,255,0.03)'
                            : `rgba(${colors.accentRgb}, 0.14)`,
                          color: sendDisabled
                            ? 'rgba(255,255,255,0.2)'
                            : colors.accentLight,
                          cursor: sendDisabled ? 'default' : 'pointer',
                          opacity: sendDisabled ? 0.35 : 1,
                        }}
                      >
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden
                        >
                          <line x1="5" y1="12" x2="19" y2="12" />
                          <polyline points="12 5 19 12 12 19" />
                        </svg>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <style>{`
        .onboarding-explore-message > div > div:first-of-type > span {
          display: none;
        }
      `}</style>
    </>
  )
}

export default function OnboardingExplorePage() {
  return (
    <ExplorationPageShell variant="session" className="exploration-session-root">
      <OnboardingExploreContent />
    </ExplorationPageShell>
  )
}
