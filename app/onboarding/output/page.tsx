'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { setProfileSetupStep, updateUserPreferences } from '@/app/actions/profile'

const OUTPUT_TYPES = [
  { value: 'decisions', label: 'Decisions' },
  { value: 'written_pieces', label: 'Written pieces' },
  { value: 'strategies', label: 'Strategies' },
  { value: 'research', label: 'Research' },
  { value: 'designs', label: 'Designs' },
  { value: 'plans', label: 'Plans' },
  { value: 'knowledge', label: 'Knowledge' },
  { value: 'other', label: 'Other' },
]

const THINKING_PHASES = [
  { value: 'exploring', label: 'Exploring', description: 'Still figuring it out' },
  { value: 'stress_testing', label: 'Stress testing', description: 'Finding the flaws' },
  { value: 'executing', label: 'Executing', description: 'Ready to act' },
  { value: 'reflecting', label: 'Reflecting', description: 'Looking back to move forward' },
]

const DEPTH_OPTIONS = [
  { value: 'surface', label: 'Fast and focused', description: 'High signal, no padding' },
  { value: 'medium', label: 'Balanced', description: 'Depth without exhaustiveness' },
  { value: 'deep', label: 'Go deep', description: 'Thorough, multiple angles' },
]

const EVIDENCE_OPTIONS = [
  { value: 'data', label: 'Data and evidence' },
  { value: 'stories', label: 'Stories and examples' },
  { value: 'frameworks', label: 'Frameworks and structure' },
  { value: 'examples', label: 'Concrete examples' },
  { value: 'mixed', label: 'Mix of everything' },
]

const FOUNDER_STAGES = [
  { value: 'idea', label: 'Idea stage' },
  { value: 'pre-seed', label: 'Pre-seed' },
  { value: 'seed', label: 'Seed' },
  { value: 'series-a', label: 'Series A' },
  { value: 'growth', label: 'Growth' },
]

const FOUNDER_GOALS = [
  { value: 'validation', label: 'Validate the idea' },
  { value: 'product-market-fit', label: 'Find product-market fit' },
  { value: 'fundraising', label: 'Raise funding' },
  { value: 'growth', label: 'Grow the business' },
  { value: 'profitability', label: 'Reach profitability' },
]

const FOUNDER_CONSTRAINTS = [
  { value: 'capital', label: 'Capital' },
  { value: 'talent', label: 'Talent' },
  { value: 'time', label: 'Time' },
  { value: 'market', label: 'Market' },
  { value: 'product', label: 'Product' },
]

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
  maxWidth: 520,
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

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        fontFamily: 'Inter, sans-serif',
        fontSize: 11,
        fontWeight: 600,
        color: '#64748b',
        letterSpacing: '0.8px',
        textTransform: 'uppercase' as const,
        marginBottom: 10,
      }}
    >
      {children}
    </div>
  )
}

function MultiPill({
  options,
  selected,
  onToggle,
}: {
  options: { value: string; label: string; description?: string }[]
  selected: string[]
  onToggle: (v: string) => void
}) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {options.map((opt) => {
        const isSelected = selected.includes(opt.value)
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onToggle(opt.value)}
            style={{
              padding: opt.description ? '8px 14px' : '7px 14px',
              borderRadius: 20,
              border: isSelected
                ? '1px solid rgba(139,92,246,0.8)'
                : '1px solid rgba(255,255,255,0.08)',
              background: isSelected ? 'rgba(139,92,246,0.15)' : 'rgba(255,255,255,0.03)',
              cursor: 'pointer',
              textAlign: 'left',
              transition: 'all 150ms',
            }}
          >
            <div
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 13,
                fontWeight: isSelected ? 600 : 400,
                color: isSelected ? '#c4b5fd' : '#94a3b8',
              }}
            >
              {opt.label}
            </div>
            {opt.description && (
              <div
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 11,
                  color: '#475569',
                  marginTop: 2,
                }}
              >
                {opt.description}
              </div>
            )}
          </button>
        )
      })}
    </div>
  )
}

function SinglePill({
  options,
  selected,
  onSelect,
}: {
  options: { value: string; label: string }[]
  selected: string | null
  onSelect: (v: string) => void
}) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {options.map((opt) => {
        const isSelected = selected === opt.value
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onSelect(opt.value)}
            style={{
              padding: '7px 14px',
              borderRadius: 20,
              border: isSelected
                ? '1px solid rgba(139,92,246,0.8)'
                : '1px solid rgba(255,255,255,0.08)',
              background: isSelected ? 'rgba(139,92,246,0.15)' : 'rgba(255,255,255,0.03)',
              cursor: 'pointer',
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              fontWeight: isSelected ? 600 : 400,
              color: isSelected ? '#c4b5fd' : '#94a3b8',
              transition: 'all 150ms',
            }}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

export default function OutputPage() {
  const router = useRouter()
  const [personas, setPersonas] = useState<string[]>([])
  const [outputTypes, setOutputTypes] = useState<string[]>([])
  const [thinkingPhases, setThinkingPhases] = useState<string[]>([])
  const [depths, setDepths] = useState<string[]>([])
  const [evidences, setEvidences] = useState<string[]>([])
  const [founderStage, setFounderStage] = useState<string | null>(null)
  const [founderGoal, setFounderGoal] = useState<string | null>(null)
  const [founderConstraint, setFounderConstraint] = useState<string | null>(null)

  useEffect(() => {
    const saved = sessionStorage.getItem('ob_persona')
    if (saved) {
      try {
        setPersonas(JSON.parse(saved))
      } catch {
        /* ignore */
      }
    }
  }, [])

  const isFounder = personas.includes('founder')

  function toggle(setter: React.Dispatch<React.SetStateAction<string[]>>) {
    return (value: string) =>
      setter((prev) =>
        prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value]
      )
  }

  function handleNext() {
    if (outputTypes.length) sessionStorage.setItem('ob_output_type', JSON.stringify(outputTypes))
    if (thinkingPhases.length) {
      sessionStorage.setItem('ob_thinking_phase', JSON.stringify(thinkingPhases))
    }
    if (depths.length) sessionStorage.setItem('ob_depth_preference', JSON.stringify(depths))
    if (evidences.length) {
      sessionStorage.setItem('ob_evidence_preference', JSON.stringify(evidences))
    }
    if (founderStage) sessionStorage.setItem('ob_founder_stage', founderStage)
    if (founderGoal) sessionStorage.setItem('ob_founder_primary_goal', founderGoal)
    if (founderConstraint) sessionStorage.setItem('ob_founder_constraint', founderConstraint)

    void (async () => {
      await updateUserPreferences({
        ...(outputTypes.length ? { output_type: outputTypes } : {}),
        ...(thinkingPhases.length ? { thinking_phase: thinkingPhases } : {}),
        ...(depths.length ? { depth_preference: depths } : {}),
        ...(evidences.length ? { evidence_preference: evidences } : {}),
        ...(founderStage ? { founder_stage: founderStage } : {}),
        ...(founderGoal ? { founder_primary_goal: founderGoal } : {}),
        ...(founderConstraint ? { founder_constraint: founderConstraint } : {}),
      })
      await setProfileSetupStep('preferences')
      router.push('/onboarding/preferences')
    })()
  }

  function handleSkip() {
    void setProfileSetupStep('preferences').then(() => {
      router.push('/onboarding/preferences')
    })
  }

  return (
    <div style={sharedPage}>
      <div style={sharedCard}>
        <div style={{ display: 'flex', gap: 6, marginBottom: 36 }}>
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              style={{
                height: 3,
                flex: 1,
                borderRadius: 2,
                background: i === 0 ? '#8b5cf6' : 'rgba(139,92,246,0.2)',
              }}
            />
          ))}
        </div>

        <h1
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 22,
            fontWeight: 700,
            color: '#f1f5f9',
            margin: 0,
            letterSpacing: '-0.3px',
          }}
        >
          How do you work?
        </h1>
        <p
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 14,
            color: '#64748b',
            lineHeight: 1.6,
            marginTop: 8,
            marginBottom: 0,
          }}
        >
          Pick everything that feels right — you can always update this later.
        </p>

        <div style={{ marginTop: 28 }}>
          <SectionLabel>What are you working toward?</SectionLabel>
          <MultiPill
            options={OUTPUT_TYPES}
            selected={outputTypes}
            onToggle={toggle(setOutputTypes)}
          />
        </div>

        <div style={{ marginTop: 24 }}>
          <SectionLabel>Where&apos;s your head at right now?</SectionLabel>
          <MultiPill
            options={THINKING_PHASES}
            selected={thinkingPhases}
            onToggle={toggle(setThinkingPhases)}
          />
        </div>

        <div style={{ marginTop: 24 }}>
          <SectionLabel>How do you like to go into things?</SectionLabel>
          <MultiPill options={DEPTH_OPTIONS} selected={depths} onToggle={toggle(setDepths)} />
        </div>

        <div style={{ marginTop: 24 }}>
          <SectionLabel>What kind of thinking resonates with you?</SectionLabel>
          <MultiPill
            options={EVIDENCE_OPTIONS}
            selected={evidences}
            onToggle={toggle(setEvidences)}
          />
        </div>

        {isFounder && (
          <div
            style={{
              marginTop: 28,
              paddingTop: 24,
              borderTop: '1px solid rgba(255,255,255,0.06)',
            }}
          >
            <div
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 11,
                color: '#8b5cf6',
                letterSpacing: '1px',
                textTransform: 'uppercase',
                fontWeight: 600,
                marginBottom: 20,
              }}
            >
              A bit more about your startup
            </div>

            <div style={{ marginBottom: 20 }}>
              <SectionLabel>Stage</SectionLabel>
              <SinglePill
                options={FOUNDER_STAGES}
                selected={founderStage}
                onSelect={setFounderStage}
              />
            </div>

            <div style={{ marginBottom: 20 }}>
              <SectionLabel>Primary goal right now</SectionLabel>
              <SinglePill
                options={FOUNDER_GOALS}
                selected={founderGoal}
                onSelect={setFounderGoal}
              />
            </div>

            <div>
              <SectionLabel>Biggest constraint</SectionLabel>
              <SinglePill
                options={FOUNDER_CONSTRAINTS}
                selected={founderConstraint}
                onSelect={setFounderConstraint}
              />
            </div>
          </div>
        )}

        <div style={{ marginTop: 32, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <button
            type="button"
            onClick={handleNext}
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
              transition: 'all 150ms',
            }}
          >
            Next →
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
            Skip this step
          </button>
        </div>
      </div>
    </div>
  )
}
