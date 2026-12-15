'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import OnboardingWordmark from '@/app/components/onboarding/OnboardingWordmark'
import NeuralBackground from '@/components/NeuralBackground'

type PageState = 'loading' | 'ready' | 'submitting'

const FALLBACK_QUESTION = 'One more — something that feels unrelated.'

export default function OnboardingQ3Page() {
  const router = useRouter()
  const [pageState, setPageState] = useState<PageState>('loading')
  const [generatedQuestion, setGeneratedQuestion] = useState('')
  const [thought, setThought] = useState('')
  const [textareaFocused, setTextareaFocused] = useState(false)

  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const focusedRef = useRef(false)

  useEffect(() => {
    focusedRef.current = thought.length > 0
  }, [thought])

  useEffect(() => {
    const q1Thought = sessionStorage.getItem('ob_first_thought')
    const q1Classification = sessionStorage.getItem('ob_classification')
    const q1Reframe = sessionStorage.getItem('ob_reframe')
    const q2Thought = sessionStorage.getItem('ob_second_thought')
    const q2Classification = sessionStorage.getItem('ob_second_classification')
    const q2Reframe = sessionStorage.getItem('ob_second_reframe')

    if (!q1Thought?.trim()) {
      router.push('/onboarding/welcome')
      return
    }

    const q2Skipped = !q2Thought?.trim()

    async function loadQuestion() {
      try {
        const res = await fetch('/api/onboarding/generate-question', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            q2Skipped
              ? {
                  answers: [
                    {
                      thought: q1Thought,
                      classification: q1Classification,
                      reframe: q1Reframe,
                    },
                  ],
                  questionNumber: 2,
                }
              : {
                  answers: [
                    {
                      thought: q1Thought,
                      classification: q1Classification,
                      reframe: q1Reframe,
                    },
                    {
                      thought: q2Thought,
                      classification: q2Classification,
                      reframe: q2Reframe,
                    },
                  ],
                  questionNumber: 3,
                }
          ),
        })
        const data = (await res.json()) as { question?: string }
        setGeneratedQuestion(data.question?.trim() || FALLBACK_QUESTION)
      } catch {
        setGeneratedQuestion(FALLBACK_QUESTION)
      }
      setPageState('ready')
    }

    void loadQuestion()
  }, [router])

  useEffect(() => {
    if (pageState !== 'ready') return
    textareaRef.current?.focus()
  }, [pageState])

  async function handleSubmit() {
    const trimmed = thought.trim()
    if (!trimmed || pageState !== 'ready') return
    setPageState('submitting')

    sessionStorage.setItem('ob_third_thought', trimmed)
    sessionStorage.setItem('ob_third_question', generatedQuestion)

    try {
      const res = await fetch('/api/onboarding/classify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ thought: trimmed }),
      })
      const data = await res.json()
      sessionStorage.setItem(
        'ob_third_classification',
        data.classification ?? 'surface'
      )
      sessionStorage.setItem('ob_third_reframe', data.response ?? '')
    } catch {
      sessionStorage.setItem('ob_third_classification', 'surface')
      sessionStorage.setItem('ob_third_reframe', '')
    }

    router.push('/onboarding/insight')
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void handleSubmit()
    }
  }

  function handleSkip() {
    sessionStorage.setItem('ob_third_thought', '')
    sessionStorage.setItem('ob_third_question', generatedQuestion)
    sessionStorage.setItem('ob_third_classification', 'surface')
    sessionStorage.setItem('ob_third_reframe', '')
    router.push('/onboarding/insight')
  }

  const canSubmit = thought.trim().length > 0 && pageState === 'ready'
  const showContent = pageState === 'ready' || pageState === 'submitting'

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
        <OnboardingWordmark idPrefix="ob-q3" />
      </div>

      {pageState === 'loading' ? (
        <div
          style={{
            position: 'relative',
            zIndex: 2,
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div className="q3-spinner" />
        </div>
      ) : null}

      {showContent ? (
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
            className="q3-fade-up q3-question"
            style={{
              margin: '0 0 40px',
              fontFamily: 'Inter, sans-serif',
              fontSize: 28,
              fontWeight: 600,
              color: '#e2e8f0',
              lineHeight: 1.4,
            }}
          >
            {generatedQuestion}
          </h1>

          <div style={{ position: 'relative', width: '100%' }}>
            <textarea
              ref={textareaRef}
              className="q3-fade-up q3-textarea"
              value={thought}
              onChange={e => setThought(e.target.value)}
              onKeyDown={handleKeyDown}
              onFocus={() => setTextareaFocused(true)}
              onBlur={() => setTextareaFocused(false)}
              disabled={pageState === 'submitting'}
              rows={3}
              placeholder="One more thought."
              aria-label="Your answer"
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
                className="q3-submit-btn"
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

          {pageState === 'submitting' ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                marginTop: 16,
              }}
            >
              <div
                style={{
                  width: 16,
                  height: 16,
                  border: '1.5px solid rgba(139,92,246,0.2)',
                  borderTop: '1.5px solid #8b5cf6',
                  borderRadius: '50%',
                  animation: 'spin 0.8s linear infinite',
                }}
              />
              <span style={{ fontSize: 12, color: '#475569' }}>
                Aevron is reading your answer...
              </span>
            </div>
          ) : (
            <div className="q3-fade-up q3-helper">
              <p
                style={{
                  margin: '16px 0 0',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  color: '#475569',
                }}
              >
                Three thoughts is enough to start finding connections.
              </p>
              <p
                style={{
                  margin: '4px 0 0',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 11,
                  color: '#334155',
                }}
              >
                Press Enter to continue — or{' '}
                <button
                  type="button"
                  onClick={handleSkip}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 11,
                    color: '#475569',
                    cursor: 'pointer',
                  }}
                >
                  skip this question
                </button>
              </p>
            </div>
          )}
        </main>
      ) : null}

      {showContent ? (
        <div
          style={{
            position: 'fixed',
            bottom: 32,
            left: '50%',
            transform: 'translateX(-50%)',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            zIndex: 10,
          }}
        >
          <div
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: 'rgba(139,92,246,0.2)',
            }}
          />
          <div
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: 'rgba(139,92,246,0.2)',
            }}
          />
          <div
            style={{
              width: 20,
              height: 6,
              borderRadius: 3,
              background: '#8b5cf6',
            }}
          />
        </div>
      ) : null}

      <style>{`
        @keyframes fadeUp {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
        .q3-spinner {
          width: 32px;
          height: 32px;
          border: 2px solid rgba(139,92,246,0.2);
          border-top: 2px solid #8b5cf6;
          border-radius: 50%;
          animation: spin 0.8s linear infinite;
        }
        .q3-fade-up {
          animation: fadeUp 0.5s ease forwards;
        }
        .q3-question {
          animation: fadeUp 0.5s ease 0.1s both;
        }
        .q3-textarea {
          animation: fadeUp 0.5s ease 0.15s both;
        }
        .q3-helper {
          animation: fadeUp 0.5s ease 0.3s both;
        }
        .q3-textarea::placeholder {
          color: #334155;
        }
        .q3-submit-btn:hover svg path {
          stroke: rgba(139, 92, 246, 1);
        }
      `}</style>
    </div>
  )
}
