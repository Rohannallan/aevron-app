'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import ImportSection from '@/app/(main)/settings/_components/ImportSection'
import { setProfileSetupStep } from '@/app/actions/profile'

const sharedPage: React.CSSProperties = {
  minHeight: '100vh',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '32px 16px',
  background: `
    radial-gradient(ellipse at 20% 80%, rgba(70,40,160,0.22) 0%, transparent 50%),
    radial-gradient(ellipse at 80% 20%, rgba(90,50,180,0.16) 0%, transparent 50%),
    #080810
  `,
}

const sharedCard: React.CSSProperties = {
  width: '100%',
  maxWidth: 560,
  padding: '44px 48px',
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
}

export default function OnboardingImportPage() {
  const router = useRouter()
  const [showImport, setShowImport] = useState(false)

  function handleSkip() {
    void setProfileSetupStep('complete').then(() => {
      router.push('/onboarding/complete')
    })
  }

  if (showImport) {
    return (
      <div style={sharedPage}>
        <div style={sharedCard}>
          <ImportSection embedded defaultExpanded onComplete={handleSkip} />
          <button
            type="button"
            onClick={handleSkip}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              color: '#475569',
              width: '100%',
              textAlign: 'center',
              padding: '16px 0 0',
            }}
          >
            Skip for now →
          </button>
        </div>
      </div>
    )
  }

  return (
    <div style={sharedPage}>
      <div style={sharedCard}>
        <div style={{ display: 'flex', gap: 6, marginBottom: 32 }}>
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              style={{
                height: 3,
                flex: 1,
                borderRadius: 2,
                background: i <= 2 ? '#8b5cf6' : 'rgba(139,92,246,0.2)',
              }}
            />
          ))}
        </div>

        <h1
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 24,
            fontWeight: 700,
            color: '#f1f5f9',
            margin: 0,
            letterSpacing: '-0.3px',
          }}
        >
          Have you been thinking with other AI tools?
        </h1>
        <p
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 14,
            color: '#64748b',
            lineHeight: 1.6,
            marginTop: 10,
            marginBottom: 0,
          }}
        >
          If you&apos;ve used ChatGPT, Claude, or any AI assistant, your thinking is already there —
          just not on the map. Import it. Aevron will type how it sits, or stay quiet.
        </p>

        <div style={{ marginTop: 28, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <button
            type="button"
            onClick={() => setShowImport(true)}
            style={{
              width: '100%',
              height: 48,
              background: '#8b5cf6',
              borderRadius: 12,
              border: 'none',
              fontFamily: 'Inter, sans-serif',
              fontSize: 15,
              fontWeight: 600,
              color: '#ffffff',
              cursor: 'pointer',
            }}
          >
            Import my thinking →
          </button>

          <button
            type="button"
            onClick={handleSkip}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              color: '#475569',
              width: '100%',
              textAlign: 'center',
              padding: '4px 0',
            }}
          >
            Skip for now →
          </button>
        </div>
      </div>
    </div>
  )
}
