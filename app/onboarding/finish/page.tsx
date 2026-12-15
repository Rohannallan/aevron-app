'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { captureIdea } from '@/app/actions/ideas'
import { completeOnboarding } from '@/app/actions/onboarding'
import { claimPendingOnboardingThoughts, clearPendingOnboardingThoughts } from '@/app/actions/pending-onboarding'
import { setProfileSetupStep } from '@/app/actions/profile'
import { collectGuestOnboardingThoughts } from '@/lib/onboarding/guest-thoughts'
import { clearOnboardingLiveGraph } from '@/lib/onboarding/live-graph'

const SESSION_KEYS = [
  'ob_first_thought',
  'ob_second_thought',
  'ob_third_thought',
  'ob_classification',
  'ob_reframe',
  'ob_pending_capture',
  'ob_pending_onboarding',
] as const

async function captureThought(content: string): Promise<{ error?: string }> {
  const fd = new FormData()
  fd.set('raw_content', content)
  const result = await captureIdea(null, fd)
  if (result && typeof result === 'object' && 'error' in result && result.error) {
    return { error: String(result.error) }
  }
  return {}
}

export default function OnboardingFinishPage() {
  const router = useRouter()
  const [status, setStatus] = useState<'saving' | 'done' | 'error'>('saving')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [saveAttempt, setSaveAttempt] = useState(0)

  const enterDashboard = useCallback(async () => {
    const result = await completeOnboarding()
    if (result.error) {
      setErrorMsg(result.error)
      setStatus('error')
      return false
    }

    SESSION_KEYS.forEach(key => sessionStorage.removeItem(key))
    clearOnboardingLiveGraph()

    await setProfileSetupStep('complete')
    setStatus('done')
    window.setTimeout(() => router.replace('/dashboard'), 1200)
    return true
  }, [router])

  const saveThoughts = useCallback(async () => {
    setStatus('saving')
    setErrorMsg(null)

    try {
      const localThoughts = collectGuestOnboardingThoughts()
      const claimed = await claimPendingOnboardingThoughts()
      if (claimed.error) {
        console.error('[onboarding/finish] claim pending:', claimed.error)
      }

      const toCapture: string[] = []
      for (const thought of [...claimed.thoughts, ...localThoughts]) {
        const trimmed = thought.trim()
        if (trimmed && !toCapture.includes(trimmed)) toCapture.push(trimmed)
      }

      for (const content of toCapture) {
        const captured = await captureThought(content)
        if (captured.error) {
          setErrorMsg(captured.error)
          setStatus('error')
          return
        }
      }

      if (toCapture.length > 0) {
        const cleared = await clearPendingOnboardingThoughts()
        if (cleared.error) {
          console.error('[onboarding/finish] clear pending:', cleared.error)
        }
      }

      await enterDashboard()
    } catch {
      setErrorMsg('Something went wrong saving your thoughts. Try again.')
      setStatus('error')
    }
  }, [enterDashboard])

  useEffect(() => {
    // Persist-and-redirect on mount (and retry). Status is the page's only UI.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mount persist, not derived render state
    void saveThoughts()
  }, [saveThoughts, saveAttempt])

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '0 16px',
        background: '#080810',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 480,
          padding: '64px 48px',
          boxSizing: 'border-box',
          textAlign: 'center',
        }}
      >
        {status === 'saving' && (
          <>
            <div
              className="finish-spinner"
              style={{
                width: 48,
                height: 48,
                margin: '0 auto 24px',
                border: '2px solid rgba(139,92,246,0.2)',
                borderTop: '2px solid #8b5cf6',
                borderRadius: '50%',
              }}
            />
            <p
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 16,
                color: '#94a3b8',
                margin: 0,
              }}
            >
              Building your graph...
            </p>
          </>
        )}

        {status === 'done' && (
          <>
            <h1
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 22,
                fontWeight: 700,
                color: '#f1f5f9',
                margin: '0 0 8px',
              }}
            >
              Your graph is ready.
            </h1>
            <p
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 14,
                color: '#64748b',
                margin: 0,
              }}
            >
              Taking you in...
            </p>
          </>
        )}

        {status === 'error' && (
          <>
            <p
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 14,
                color: '#f87171',
                marginBottom: 20,
              }}
            >
              {errorMsg}
            </p>
            <button
              type="button"
              onClick={() => setSaveAttempt(n => n + 1)}
              style={{
                padding: '10px 24px',
                background: '#8b5cf6',
                border: 'none',
                borderRadius: 10,
                cursor: 'pointer',
                fontFamily: 'Inter, sans-serif',
                fontSize: 14,
                fontWeight: 600,
                color: '#ffffff',
              }}
            >
              Try again
            </button>
          </>
        )}
      </div>

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        .finish-spinner { animation: spin 0.8s linear infinite; }
      `}</style>
    </div>
  )
}
