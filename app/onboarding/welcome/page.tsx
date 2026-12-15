'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import OnboardingWordmark from '@/app/components/onboarding/OnboardingWordmark'
import NeuralBackground from '@/components/NeuralBackground'
import { addOnboardingThought } from '@/lib/onboarding/live-graph'
import { colors } from '@/lib/design-tokens'

export default function WelcomePage() {
  const router = useRouter()
  const [thought, setThought] = useState('')
  const [isProcessing, setIsProcessing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [revealStep, setRevealStep] = useState(0)
  const [hintIndex, setHintIndex] = useState(0)
  const [hintVisible, setHintVisible] = useState(true)
  const [graphVersion, setGraphVersion] = useState(0)
  const [textareaFocused, setTextareaFocused] = useState(false)

  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const focusedRef = useRef(false)

  useEffect(() => {
    textareaRef.current?.focus()
  }, [])

  useEffect(() => {
    focusedRef.current = thought.length > 0
  }, [thought])

  const handleSubmit = useCallback(async () => {
    const trimmed = thought.trim()
    if (!trimmed || isProcessing) return
    setIsProcessing(true)
    setError(null)

    try {
      sessionStorage.setItem('ob_first_thought', trimmed)

      try {
        const res = await fetch('/api/onboarding/classify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ thought: trimmed }),
        })
        const data = await res.json()
        sessionStorage.setItem('ob_classification', data.classification ?? 'surface')
        sessionStorage.setItem('ob_reframe', data.response ?? '')
      } catch {
        sessionStorage.setItem('ob_classification', 'surface')
        sessionStorage.setItem('ob_reframe', '')
      }

      await addOnboardingThought(trimmed, 0, { simulateAgentMs: 1600 })
      setGraphVersion(v => v + 1)
      await new Promise(r => window.setTimeout(r, 900))
      router.push('/onboarding/q2')
    } catch {
      setError('Something went wrong. Try again.')
      setIsProcessing(false)
    }
  }, [thought, isProcessing, router])

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void handleSubmit()
    }
  }

  const canSubmit = thought.trim().length > 0 && !isProcessing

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
        <OnboardingWordmark idPrefix="ob-welcome" />
      </div>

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
        <h1
          className="welcome-fade-up"
          style={{
            margin: '0 0 48px',
            fontFamily: 'Inter, sans-serif',
            fontSize: 38,
            fontWeight: 700,
            color: '#e2e8f0',
            lineHeight: 1.35,
            letterSpacing: '-0.3px',
          }}
        >
          Your thinking starts here.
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
            value={thought}
            onChange={e => setThought(e.target.value)}
            onKeyDown={handleKeyDown}
            onFocus={() => setTextareaFocused(true)}
            onBlur={() => setTextareaFocused(false)}
            disabled={isProcessing}
            rows={3}
            placeholder="What's on your mind right now?"
            aria-label="Your first thought"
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
              onClick={() => void handleSubmit()}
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

        <div className="welcome-fade-up welcome-helper">
          <p
            style={{
              margin: '16px 0 0',
              fontFamily: 'Inter, sans-serif',
              fontSize: 12,
              color: '#475569',
            }}
          >
            Aevron will say what follows, or stay quiet.
          </p>
          <p
            style={{
              margin: '4px 0 0',
              fontFamily: 'Inter, sans-serif',
              fontSize: 11,
              color: '#334155',
            }}
          >
            Press Enter to continue.
          </p>
        </div>

        {error ? (
          <p style={{ margin: '16px 0 0', fontSize: 13, color: colors.danger }}>{error}</p>
        ) : null}
      </main>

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
