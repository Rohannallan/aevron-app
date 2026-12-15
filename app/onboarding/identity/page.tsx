'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import OnboardingCaptureLayout from '@/app/components/onboarding/OnboardingCaptureLayout'
import {
  addOnboardingThought,
  getOnboardingThoughtCount,
} from '@/lib/onboarding/live-graph'

type PageState = 'classifying' | 'reframe' | 'signup' | 'error'

const inputStyle: React.CSSProperties = {
  width: '100%',
  height: 44,
  background: 'rgba(255,255,255,0.04)',
  border: '1px solid rgba(255,255,255,0.1)',
  borderRadius: 10,
  fontFamily: 'Inter, sans-serif',
  fontSize: 14,
  fontWeight: 600,
  color: '#e2e8f0',
  padding: '0 14px',
  outline: 'none',
  boxSizing: 'border-box',
}

function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
      <path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        fill="#4285F4"
      />
      <path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        fill="#34A853"
      />
      <path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
        fill="#FBBC05"
      />
      <path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        fill="#EA4335"
      />
    </svg>
  )
}

export default function IdentityPage() {
  const router = useRouter()
  const [pageState, setPageState] = useState<PageState>('classifying')
  const [thought, setThought] = useState('')
  const [reframeText, setReframeText] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [isSigningUp, setIsSigningUp] = useState(false)
  const [signupError, setSignupError] = useState<string | null>(null)
  const [graphVersion, setGraphVersion] = useState(0)

  useEffect(() => {
    const stored = sessionStorage.getItem('ob_first_thought')
    if (!stored?.trim()) {
      router.replace('/onboarding/welcome')
      return
    }

    setThought(stored)

    async function ensureGraphNode() {
      if (getOnboardingThoughtCount() === 0) {
        await addOnboardingThought(stored!.trim(), 0, { simulateAgentMs: 0 })
      }
      setGraphVersion(getOnboardingThoughtCount())
    }

    void ensureGraphNode()

    async function classify() {
      try {
        const res = await fetch('/api/onboarding/classify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ thought: stored }),
        })

        if (!res.ok) {
          setPageState('error')
          return
        }

        const data = (await res.json()) as {
          classification?: string
          response?: string
        }

        if (!data.classification || !data.response) {
          setPageState('error')
          return
        }

        sessionStorage.setItem('ob_classification', data.classification)
        sessionStorage.setItem('ob_reframe', data.response)
        setReframeText(data.response)
        setPageState('reframe')
      } catch {
        setPageState('error')
      }
    }

    void classify()
  }, [router])

  async function handleEmailSignup() {
    if (!email.trim() || !password || isSigningUp) return

    setIsSigningUp(true)
    setSignupError(null)

    const supabase = createClient()
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/dashboard`,
      },
    })

    if (error) {
      setSignupError(error.message)
      setIsSigningUp(false)
      return
    }

    sessionStorage.setItem(
      'ob_pending_capture',
      sessionStorage.getItem('ob_first_thought') ?? ''
    )

    router.push('/onboarding/voice')
  }

  async function handleGoogleSignup() {
    setSignupError(null)

    const supabase = createClient()
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/onboarding/voice`,
      },
    })

    if (error) {
      setSignupError(error.message)
    }
  }

  function handleSkip() {
    router.push('/login')
  }

  const canSubmitSignup = email.trim().length > 0 && password.length > 0 && !isSigningUp

  return (
    <OnboardingCaptureLayout graphVersion={graphVersion}>
      <div
        style={{
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {pageState === 'classifying' && (
          <>
            <p
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 15,
                fontWeight: 600,
                color: '#475569',
                lineHeight: 1.7,
                fontStyle: 'italic',
                margin: '0 0 32px 0',
              }}
            >
              {thought}
            </p>

            <div style={{ display: 'flex', gap: 6 }}>
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="classify-dot"
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: 'rgba(139, 92, 246, 0.6)',
                    animationDelay: `${i * 0.2}s`,
                  }}
                />
              ))}
            </div>

            <p
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 11,
                fontWeight: 600,
                color: '#334155',
                marginTop: 12,
                marginBottom: 0,
              }}
            >
              Aevron is reading your thought
            </p>
          </>
        )}

        {pageState === 'reframe' && (
          <>
            <p
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 14,
                fontWeight: 600,
                color: '#475569',
                lineHeight: 1.7,
                fontStyle: 'italic',
                margin: '0 0 24px 0',
              }}
            >
              {thought}
            </p>

            <p
              className="reframe-fade-in"
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 20,
                fontWeight: 600,
                color: '#e2e8f0',
                lineHeight: 1.5,
                letterSpacing: '-0.2px',
                margin: '0 0 40px 0',
              }}
            >
              {reframeText}
            </p>

            <div
              style={{
                height: 1,
                background: 'rgba(139, 92, 246, 0.15)',
                marginBottom: 24,
              }}
            />

            <button
              type="button"
              onClick={() => setPageState('signup')}
              style={{
                background: '#8b5cf6',
                color: '#ffffff',
                fontFamily: 'Inter, sans-serif',
                fontSize: 14,
                fontWeight: 600,
                padding: '12px 28px',
                borderRadius: 10,
                border: 'none',
                cursor: 'pointer',
                width: 'fit-content',
              }}
            >
              Create your graph to continue
            </button>

            <button
              type="button"
              onClick={handleSkip}
              style={{
                marginTop: 16,
                background: 'none',
                border: 'none',
                fontFamily: 'Inter, sans-serif',
                fontSize: 12,
                fontWeight: 600,
                color: '#334155',
                cursor: 'pointer',
                padding: 0,
                textAlign: 'left',
              }}
            >
              Skip — take me to the dashboard
            </button>
          </>
        )}

        {pageState === 'signup' && (
          <>
            <p
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 14,
                fontWeight: 600,
                color: '#64748b',
                fontStyle: 'italic',
                lineHeight: 1.6,
                margin: '0 0 28px 0',
              }}
            >
              {reframeText}
            </p>

            <h2
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 18,
                fontWeight: 600,
                color: '#e2e8f0',
                margin: '0 0 20px 0',
              }}
            >
              Create your graph
            </h2>

            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="your@email.com"
              autoComplete="email"
              style={{ ...inputStyle, marginBottom: 12 }}
              onFocus={(e) => {
                e.currentTarget.style.borderColor = 'rgba(139,92,246,0.5)'
              }}
              onBlur={(e) => {
                e.currentTarget.style.borderColor = 'rgba(255,255,255,0.1)'
              }}
            />

            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Create a password"
              autoComplete="new-password"
              style={{ ...inputStyle, marginBottom: 20 }}
              onFocus={(e) => {
                e.currentTarget.style.borderColor = 'rgba(139,92,246,0.5)'
              }}
              onBlur={(e) => {
                e.currentTarget.style.borderColor = 'rgba(255,255,255,0.1)'
              }}
            />

            <button
              type="button"
              onClick={handleEmailSignup}
              disabled={!canSubmitSignup}
              style={{
                width: '100%',
                height: 48,
                background: canSubmitSignup
                  ? '#8b5cf6'
                  : 'rgba(139,92,246,0.3)',
                borderRadius: 12,
                border: 'none',
                fontFamily: 'Inter, sans-serif',
                fontSize: 15,
                fontWeight: 600,
                color: '#ffffff',
                cursor: canSubmitSignup ? 'pointer' : 'not-allowed',
              }}
            >
              Build my graph
            </button>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                margin: '16px 0',
              }}
            >
              <div
                style={{
                  flex: 1,
                  height: 1,
                  background: 'rgba(255,255,255,0.06)',
                }}
              />
              <span
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  fontWeight: 600,
                  color: '#334155',
                }}
              >
                or
              </span>
              <div
                style={{
                  flex: 1,
                  height: 1,
                  background: 'rgba(255,255,255,0.06)',
                }}
              />
            </div>

            <button
              type="button"
              onClick={handleGoogleSignup}
              style={{
                width: '100%',
                height: 44,
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.08)',
                borderRadius: 10,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                fontFamily: 'Inter, sans-serif',
                fontSize: 14,
                fontWeight: 600,
                color: '#e2e8f0',
                cursor: 'pointer',
              }}
            >
              <GoogleLogo />
              Continue with Google
            </button>

            {signupError && (
              <p
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  fontWeight: 600,
                  color: '#ef4444',
                  marginTop: 12,
                  marginBottom: 0,
                }}
              >
                {signupError}
              </p>
            )}
          </>
        )}

        {pageState === 'error' && (
          <>
            <p
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 14,
                fontWeight: 600,
                color: '#64748b',
                margin: '0 0 20px 0',
              }}
            >
              Something went wrong reading your thought.
            </p>

            <button
              type="button"
              onClick={() => router.push('/onboarding/welcome')}
              style={{
                background: 'rgba(139,92,246,0.15)',
                border: '1px solid rgba(139,92,246,0.3)',
                color: '#a78bfa',
                fontFamily: 'Inter, sans-serif',
                fontSize: 14,
                fontWeight: 600,
                padding: '10px 20px',
                borderRadius: 8,
                cursor: 'pointer',
              }}
            >
              Try again
            </button>
          </>
        )}
      </div>

      <style>{`
        @keyframes dotPulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.2; }
        }
        .classify-dot {
          animation: dotPulse 1.2s ease-in-out infinite;
        }
        @keyframes reframeFadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        .reframe-fade-in {
          animation: reframeFadeIn 0.8s ease forwards;
        }
      `}</style>
    </OnboardingCaptureLayout>
  )
}
