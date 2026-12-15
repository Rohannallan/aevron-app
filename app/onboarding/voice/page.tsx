'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import OnboardingWordmark from '@/app/components/onboarding/OnboardingWordmark'
import NeuralBackground from '@/components/NeuralBackground'
import {
  addOnboardingThought,
  getOnboardingThoughtCount,
} from '@/lib/onboarding/live-graph'

type PromptIndex = 0 | 1 | 'done'

const PROMPTS = [
  {
    label: 'This helps Aevron understand how your thinking evolves.',
    question: "What's something you recently changed your mind about?",
    helper: 'Press Enter to continue.',
    thoughtIndex: 1,
  },
  {
    label: 'This is where Aevron gets interesting.',
    question:
      "What's a connection between two things that most people wouldn't link?",
    helper: 'Press Enter to save your graph.',
    thoughtIndex: 2,
  },
] as const

export default function VoicePage() {
  const router = useRouter()
  const [currentPrompt, setCurrentPrompt] = useState<PromptIndex>(0)
  const [thought1, setThought1] = useState('')
  const [thought2, setThought2] = useState('')
  const [isProcessing, setIsProcessing] = useState(false)
  const [isCompleting, setIsCompleting] = useState(false)
  const [graphVersion, setGraphVersion] = useState(0)
  const [textareaFocused, setTextareaFocused] = useState(false)

  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const focusedRef = useRef(false)

  useEffect(() => {
    const firstThought = sessionStorage.getItem('ob_first_thought')
    if (!firstThought?.trim()) {
      router.replace('/onboarding/welcome')
      return
    }
    setGraphVersion(getOnboardingThoughtCount())
  }, [router])

  useEffect(() => {
    const timer = window.setTimeout(() => textareaRef.current?.focus(), 300)
    return () => window.clearTimeout(timer)
  }, [currentPrompt])

  const prompt = currentPrompt === 0 || currentPrompt === 1 ? PROMPTS[currentPrompt] : null
  const thoughtValue = currentPrompt === 0 ? thought1 : thought2
  const setThoughtValue = currentPrompt === 0 ? setThought1 : setThought2

  useEffect(() => {
    focusedRef.current = thoughtValue.length > 0
  }, [thoughtValue])

  const handleComplete = useCallback(() => {
    setIsCompleting(true)
    setCurrentPrompt('done')
    sessionStorage.setItem('ob_pending_onboarding', 'true')
    router.push('/signup?next=/onboarding/finish')
  }, [router])

  const handleSubmit = useCallback(
    async (promptIdx: 0 | 1) => {
      const promptConfig = PROMPTS[promptIdx]
      const trimmed = (promptIdx === 0 ? thought1 : thought2).trim()

      if (!trimmed) {
        if (promptIdx === 0) setCurrentPrompt(1)
        else handleComplete()
        return
      }

      if (isProcessing || isCompleting) return
      setIsProcessing(true)

      try {
        await addOnboardingThought(trimmed, promptConfig.thoughtIndex, {
          simulateAgentMs: 1600,
        })
        setGraphVersion(v => v + 1)
        await new Promise(r => window.setTimeout(r, 700))

        if (promptIdx === 0) {
          setCurrentPrompt(1)
        } else {
          handleComplete()
        }
      } finally {
        setIsProcessing(false)
      }
    },
    [thought1, thought2, isProcessing, isCompleting, handleComplete]
  )

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>, promptIdx: 0 | 1) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void handleSubmit(promptIdx)
    }
  }

  const canSubmit =
    thoughtValue.trim().length > 0 && !isProcessing && !isCompleting

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: '#080810',
        overflow: 'hidden',
      }}
    >
      <NeuralBackground variant="onboarding" focusedRef={focusedRef} />

      <div
        style={{
          position: 'fixed',
          top: 'clamp(24px, 3.5vh, 40px)',
          left: 'clamp(28px, 4vw, 52px)',
          zIndex: 10,
        }}
      >
        <OnboardingWordmark idPrefix="ob-voice" />
      </div>

      {prompt ? (
        <main
          style={{
            position: 'relative',
            zIndex: 2,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            width: '100%',
            maxWidth: 800,
            margin: '0 auto',
            padding: '0 24px',
            justifyContent: 'center',
            minHeight: '100vh',
            boxSizing: 'border-box',
          }}
        >
          <p
            style={{
              margin: '0 0 20px',
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              fontWeight: 600,
              color: '#64748b',
            }}
          >
            {prompt.label}
          </p>

          <h1
            className="welcome-fade-up"
            style={{
              margin: '0 0 48px',
              fontFamily: 'Inter, sans-serif',
              fontSize: 42,
              fontWeight: 700,
              color: '#e2e8f0',
              lineHeight: 1.35,
              letterSpacing: '-0.3px',
            }}
          >
            {prompt.question}
          </h1>

          <div
            style={{
              position: 'relative',
              width: '100%',
            }}
          >
            <textarea
              ref={textareaRef}
              className="welcome-fade-up welcome-textarea"
              value={thoughtValue}
              onChange={e => setThoughtValue(e.target.value)}
              onKeyDown={e => handleKeyDown(e, currentPrompt as 0 | 1)}
              onFocus={() => setTextareaFocused(true)}
              onBlur={() => setTextareaFocused(false)}
              disabled={isProcessing || isCompleting}
              rows={3}
              placeholder="Type your thought here"
              aria-label="Your thought"
              style={{
                width: '100%',
                background: 'transparent',
                border: 'none',
                borderBottom: `1px solid ${
                  textareaFocused ? 'rgba(139, 92, 246, 0.6)' : 'rgba(139, 92, 246, 0.5)'
                }`,
                borderRadius: 0,
                fontFamily: 'Inter, sans-serif',
                fontSize: 17,
                color: '#e2e8f0',
                lineHeight: 1.7,
                padding: '0 48px 16px 0',
                resize: 'none',
                outline: 'none',
                caretColor: '#8b5cf6',
                boxSizing: 'border-box',
              }}
            />

            {canSubmit ? (
              <button
                type="button"
                className="welcome-submit-btn"
                onClick={() => void handleSubmit(currentPrompt as 0 | 1)}
                aria-label="Continue"
                style={{
                  position: 'absolute',
                  bottom: 16,
                  right: 0,
                  width: 20,
                  height: 20,
                  background: 'none',
                  border: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  padding: 0,
                }}
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden
                >
                  <path
                    d="M3 8h10M9 4l4 4-4 4"
                    stroke="rgba(139, 92, 246, 0.6)"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            ) : null}
          </div>

          <p
            className="welcome-fade-up welcome-helper"
            style={{
              margin: '16px 0 0',
              fontFamily: 'Inter, sans-serif',
              fontSize: 12,
              color: '#334155',
            }}
          >
            {prompt.helper}
          </p>
        </main>
      ) : null}

      <style>{`
        @keyframes fadeUp {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .welcome-fade-up {
          animation: fadeUp 0.5s ease forwards;
        }
        .welcome-textarea {
          animation: fadeUp 0.5s ease 0.15s both;
        }
        .welcome-helper {
          animation: fadeUp 0.5s ease 0.3s both;
        }
        .welcome-textarea::placeholder {
          color: #334155;
        }
        .welcome-submit-btn:hover svg path {
          stroke: rgba(139, 92, 246, 1);
        }
      `}</style>
    </div>
  )
}
