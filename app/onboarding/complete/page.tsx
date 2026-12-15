'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { finalizeUserOnboardingProfile, updateUserPreferences, submitExpressionSamples } from '@/app/actions/profile'

const SESSION_KEYS = [
  'ob_persona',
  'ob_primary_domain',
  'ob_output_type',
  'ob_thinking_phase',
  'ob_depth_preference',
  'ob_evidence_preference',
  'ob_founder_stage',
  'ob_founder_primary_goal',
  'ob_founder_constraint',
  'ob_expression_samples',
] as const

function parseStored(val: string | null): string[] | null {
  if (!val) return null
  try {
    const parsed = JSON.parse(val)
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null
  } catch {
    return val ? [val] : null
  }
}

export default function CompletePage() {
  const router = useRouter()
  const [status, setStatus] = useState<'saving' | 'done' | 'error'>('saving')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [saveAttempt, setSaveAttempt] = useState(0)

  const saveOnboarding = useCallback(async () => {
    setStatus('saving')
    setErrorMsg(null)

    try {
      const persona = sessionStorage.getItem('ob_persona')
      const primary_domain = sessionStorage.getItem('ob_primary_domain')
      const output_type = sessionStorage.getItem('ob_output_type')
      const thinking_phase = sessionStorage.getItem('ob_thinking_phase')
      const depth_preference = sessionStorage.getItem('ob_depth_preference')
      const evidence_preference = sessionStorage.getItem('ob_evidence_preference')
      const founder_stage = sessionStorage.getItem('ob_founder_stage')
      const founder_primary_goal = sessionStorage.getItem('ob_founder_primary_goal')
      const founder_constraint = sessionStorage.getItem('ob_founder_constraint')
      const writingSamplesRaw = sessionStorage.getItem('ob_expression_samples')
      const writingSamples: string[] = writingSamplesRaw ? JSON.parse(writingSamplesRaw) : []

      console.log('[complete] persona raw:', sessionStorage.getItem('ob_persona'))
      console.log('[complete] output_type raw:', sessionStorage.getItem('ob_output_type'))
      console.log('[complete] thinking_phase raw:', sessionStorage.getItem('ob_thinking_phase'))
      console.log('[complete] depth_preference raw:', sessionStorage.getItem('ob_depth_preference'))
      console.log('[complete] evidence_preference raw:', sessionStorage.getItem('ob_evidence_preference'))

      const payload: Parameters<typeof updateUserPreferences>[0] = {
        onboarding_completed: true,
      }
      const personaVal = parseStored(persona)
      const outputVal = parseStored(output_type)
      const thinkingVal = parseStored(thinking_phase)
      const depthVal = parseStored(depth_preference)
      const evidenceVal = parseStored(evidence_preference)

      if (personaVal) payload.persona = personaVal
      if (primary_domain) payload.primary_domain = primary_domain
      if (outputVal) payload.output_type = outputVal
      if (thinkingVal) payload.thinking_phase = thinkingVal
      if (depthVal) payload.depth_preference = depthVal
      if (evidenceVal) payload.evidence_preference = evidenceVal
      if (founder_stage) payload.founder_stage = founder_stage
      if (founder_primary_goal) payload.founder_primary_goal = founder_primary_goal
      if (founder_constraint) payload.founder_constraint = founder_constraint

      const result = await updateUserPreferences(payload)

      console.log('[complete] save result:', JSON.stringify(result))

      if (result.error) {
        setErrorMsg(result.error)
        setStatus('error')
        return
      }

      const finalizeResult = await finalizeUserOnboardingProfile()
      if (finalizeResult.error) {
        setErrorMsg(finalizeResult.error)
        setStatus('error')
        return
      }

      if (writingSamples.length > 0) {
        void submitExpressionSamples(writingSamples)
      }

      SESSION_KEYS.forEach((k) => sessionStorage.removeItem(k))

      setStatus('done')
      setTimeout(() => router.push('/dashboard'), 1200)
    } catch (err) {
      console.error('[onboarding/complete]', err)
      setErrorMsg('Something went wrong. Your progress is safe — try again.')
      setStatus('error')
    }
  }, [router])

  useEffect(() => {
    void saveOnboarding()
  }, [saveOnboarding, saveAttempt])

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '0 16px',
        background: `
          radial-gradient(ellipse at 20% 80%, rgba(70,40,160,0.22) 0%, transparent 50%),
          radial-gradient(ellipse at 80% 20%, rgba(90,50,180,0.16) 0%, transparent 50%),
          #080810
        `,
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 480,
          padding: '64px 48px',
          boxSizing: 'border-box',
          background: 'rgba(8,6,28,0.55)',
          backdropFilter: 'blur(28px) saturate(160%)',
          WebkitBackdropFilter: 'blur(28px) saturate(160%)',
          border: '1px solid rgba(160,130,255,0.35)',
          borderRadius: 18,
          boxShadow: [
            '0 0 0 1px rgba(120,90,255,0.1)',
            '0 40px 80px rgba(0,0,0,0.6)',
            'inset 0 1px 0 rgba(210,190,255,0.15)',
          ].join(', '),
          textAlign: 'center',
        }}
      >
        {status === 'saving' && (
          <>
            <div
              style={{
                width: 48,
                height: 48,
                margin: '0 auto 24px',
                border: '2px solid rgba(139,92,246,0.2)',
                borderTop: '2px solid #8b5cf6',
                borderRadius: '50%',
                animation: 'spin 0.8s linear infinite',
              }}
            />
            <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
            <p
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 16,
                color: '#94a3b8',
                margin: 0,
              }}
            >
              Setting up your Aevron...
            </p>
          </>
        )}

        {status === 'done' && (
          <>
            <div
              style={{
                width: 48,
                height: 48,
                margin: '0 auto 24px',
                background: 'rgba(139,92,246,0.15)',
                border: '1px solid rgba(139,92,246,0.4)',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                <path
                  d="M4 10l4 4 8-8"
                  stroke="#8b5cf6"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <h1
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 22,
                fontWeight: 700,
                color: '#f1f5f9',
                margin: '0 0 8px',
              }}
            >
              Aevron is ready.
            </h1>
            <p
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 14,
                color: '#64748b',
                margin: 0,
              }}
            >
              Taking you to your dashboard...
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
              onClick={() => setSaveAttempt((n) => n + 1)}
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
    </div>
  )
}
