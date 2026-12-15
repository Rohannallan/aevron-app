'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { submitExpressionSamples, setProfileSetupStep, updateUserPreferences } from '@/app/actions/profile'

type Prefs = {
  research_depth: string | null
  evidence_type: string | null
  piece_length: string | null
  audience: string | null
}

const PILL_INACTIVE: React.CSSProperties = {
  height: 36,
  padding: '0 16px',
  borderRadius: 20,
  fontFamily: 'Inter, sans-serif',
  fontSize: 13,
  background: 'rgba(255,255,255,0.04)',
  border: '1px solid rgba(255,255,255,0.08)',
  color: '#64748b',
  cursor: 'pointer',
  transition: 'border-color 150ms, color 150ms, background 150ms',
  whiteSpace: 'nowrap',
}

const PILL_ACTIVE: React.CSSProperties = {
  ...PILL_INACTIVE,
  background: 'rgba(139,92,246,0.15)',
  border: '1px solid rgba(139,92,246,0.4)',
  color: '#a78bfa',
}

function QuestionBlock({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: { label: string; value: string }[]
  value: string | null
  onChange: (v: string) => void
}) {
  return (
    <div>
      <p
        style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 13,
          fontWeight: 600,
          color: '#94a3b8',
          letterSpacing: '0.05em',
          marginBottom: 12,
          marginTop: 0,
          textTransform: 'uppercase',
        }}
      >
        {label}
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {options.map((opt) => (
          <button
            key={opt.value}
            onClick={() => onChange(opt.value)}
            style={value === opt.value ? PILL_ACTIVE : PILL_INACTIVE}
            onMouseEnter={(e) => {
              if (value !== opt.value) {
                e.currentTarget.style.borderColor = 'rgba(139,92,246,0.2)'
                e.currentTarget.style.color = '#94a3b8'
              }
            }}
            onMouseLeave={(e) => {
              if (value !== opt.value) {
                e.currentTarget.style.borderColor = 'rgba(255,255,255,0.08)'
                e.currentTarget.style.color = '#64748b'
              }
            }}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export default function PreferencesPage() {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [prefs, setPrefs] = useState<Prefs>({
    research_depth: null,
    evidence_type: null,
    piece_length: null,
    audience: null,
  })

  function set(key: keyof Prefs) {
    return (value: string) => setPrefs((p) => ({ ...p, [key]: value }))
  }

  function handleFinish() {
    startTransition(async () => {
      const result = await updateUserPreferences({
        ...(prefs.research_depth ? { research_depth: prefs.research_depth } : {}),
        ...(prefs.evidence_type ? { evidence_type: prefs.evidence_type } : {}),
        ...(prefs.piece_length ? { piece_length: prefs.piece_length } : {}),
        ...(prefs.audience ? { audience: prefs.audience } : {}),
      })
      if (result.error) return

      const raw = sessionStorage.getItem('ob_expression_samples')
      if (raw) {
        const texts = JSON.parse(raw) as string[]
        if (texts.length > 0) {
          void submitExpressionSamples(texts)
        }
      }

      sessionStorage.removeItem('ob_expression_samples')
      await setProfileSetupStep('import')
      router.push('/onboarding/import')
    })
  }

  function handleSkip() {
    startTransition(async () => {
      sessionStorage.removeItem('ob_expression_samples')
      await setProfileSetupStep('import')
      router.push('/onboarding/import')
    })
  }

  return (
    <div
      style={{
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
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 480,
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
        }}
      >
        {/* Progress dots */}
        <div style={{ display: 'flex', gap: 6, marginBottom: 32 }}>
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              style={{
                height: 3,
                flex: 1,
                borderRadius: 2,
                background: i <= 1 ? '#8b5cf6' : 'rgba(139,92,246,0.2)',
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
          How do you like to think?
        </h1>
        <p
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 14,
            color: '#64748b',
            marginTop: 10,
            marginBottom: 0,
          }}
        >
          This shapes how the brain develops your ideas.
        </p>

        <div style={{ marginTop: 28, display: 'flex', flexDirection: 'column', gap: 28 }}>
          <QuestionBlock
            label="How deep should the research go?"
            value={prefs.research_depth}
            onChange={set('research_depth')}
            options={[
              { label: 'Short and high-impact', value: 'high_impact' },
              { label: 'Deep and comprehensive', value: 'comprehensive' },
            ]}
          />

          <QuestionBlock
            label="What drives your arguments?"
            value={prefs.evidence_type}
            onChange={set('evidence_type')}
            options={[
              { label: 'Data and statistics', value: 'data_statistics' },
              { label: 'Stories and examples', value: 'stories' },
              { label: 'Multiple perspectives', value: 'perspectives' },
              { label: 'Philosophical frameworks', value: 'philosophical' },
            ]}
          />

          <QuestionBlock
            label="How developed should outputs typically be?"
            value={prefs.piece_length}
            onChange={set('piece_length')}
            options={[
              { label: 'Short and high-signal', value: 'short' },
              { label: 'Medium depth', value: 'medium' },
              { label: 'Thorough and detailed', value: 'long' },
            ]}
          />

          <QuestionBlock
            label="Who needs to understand or act on your thinking?"
            value={prefs.audience}
            onChange={set('audience')}
            options={[
              { label: 'General audience', value: 'general' },
              { label: 'Industry professionals', value: 'professional' },
              { label: 'Academics', value: 'academic' },
              { label: 'Mixed', value: 'mixed' },
            ]}
          />
        </div>

        <div style={{ marginTop: 32, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <button
            onClick={handleFinish}
            disabled={isPending}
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
              cursor: isPending ? 'not-allowed' : 'pointer',
              opacity: isPending ? 0.6 : 1,
              transition: 'opacity 150ms',
            }}
          >
            {isPending ? 'Saving…' : 'Next →'}
          </button>

          <button
            onClick={handleSkip}
            disabled={isPending}
            style={{
              background: 'none',
              border: 'none',
              cursor: isPending ? 'not-allowed' : 'pointer',
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              color: '#475569',
              width: '100%',
              textAlign: 'center',
              padding: '4px 0',
              transition: 'color 150ms',
            }}
          >
            Skip this step
          </button>
        </div>
      </div>
    </div>
  )
}
