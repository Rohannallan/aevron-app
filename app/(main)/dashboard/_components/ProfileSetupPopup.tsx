'use client'

import { useEffect, useState, useTransition } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { updateUserPreferences } from '@/app/actions/profile'
import { animations } from '@/lib/animations'
import { colors, glass } from '@/lib/design-tokens'

type Prefs = {
  persona: string[]
  primary_domain: string | null
  output_type: string[]
  thinking_phase: string[]
  depth_preference: string[]
  evidence_preference: string[]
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

function MultiQuestionBlock({
  label,
  options,
  values,
  onChange,
}: {
  label: string
  options: { label: string; value: string }[]
  values: string[]
  onChange: (v: string[]) => void
}) {
  function toggle(value: string) {
    onChange(
      values.includes(value) ? values.filter((v) => v !== value) : [...values, value]
    )
  }

  return (
    <div>
      <p
        style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 13,
          fontWeight: 600,
          color: '#94a3b8',
          letterSpacing: '0.05em',
          marginBottom: 10,
          marginTop: 0,
          textTransform: 'uppercase',
        }}
      >
        {label}
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {options.map((opt) => {
          const selected = values.includes(opt.value)
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => toggle(opt.value)}
              style={selected ? PILL_ACTIVE : PILL_INACTIVE}
              onMouseEnter={(e) => {
                if (!selected) {
                  e.currentTarget.style.borderColor = 'rgba(139,92,246,0.2)'
                  e.currentTarget.style.color = '#94a3b8'
                }
              }}
              onMouseLeave={(e) => {
                if (!selected) {
                  e.currentTarget.style.borderColor = 'rgba(255,255,255,0.08)'
                  e.currentTarget.style.color = '#64748b'
                }
              }}
            >
              {opt.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export default function ProfileSetupPopup() {
  const [visible, setVisible] = useState(true)
  const [isPending, startTransition] = useTransition()
  const [prefs, setPrefs] = useState<Prefs>({
    persona: [],
    primary_domain: null,
    output_type: [],
    thinking_phase: [],
    depth_preference: [],
    evidence_preference: [],
  })

  function dismiss() {
    startTransition(async () => {
      await updateUserPreferences({ onboarding_completed: true })
      setVisible(false)
    })
  }

  function save() {
    startTransition(async () => {
      await updateUserPreferences({
        persona: prefs.persona,
        output_type: prefs.output_type,
        thinking_phase: prefs.thinking_phase,
        depth_preference: prefs.depth_preference,
        evidence_preference: prefs.evidence_preference,
        onboarding_completed: true,
      })
      setVisible(false)
    })
  }

  useEffect(() => {
    if (!visible) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') dismiss()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [visible])

  return (
    <AnimatePresence>
      {visible && (
        <>
          <motion.div
            key="profile-setup-backdrop"
            onClick={dismiss}
            {...animations.backdrop}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 200,
              ...glass.overlay,
            }}
          />

          <div
            style={{
              position: 'fixed',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              zIndex: 201,
            }}
          >
            <motion.div
              key="profile-setup-modal"
              {...animations.modal}
              style={{
                transformOrigin: 'center',
                width: 480,
                borderRadius: 16,
                padding: 32,
                boxSizing: 'border-box',
                ...glass.modal,
                boxShadow: '0 24px 60px rgba(0,0,0,0.5)',
                border: `1px solid rgba(${colors.accentRgb}, 0.2)`,
              }}
            >
              <button
                type="button"
                onClick={dismiss}
                disabled={isPending}
                style={{
                  position: 'absolute',
                  top: 16,
                  right: 16,
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: '#64748b',
                  display: 'flex',
                  alignItems: 'center',
                  padding: 4,
                  transition: 'color 150ms',
                }}
                onMouseEnter={(e) => (e.currentTarget.style.color = '#94a3b8')}
                onMouseLeave={(e) => (e.currentTarget.style.color = '#64748b')}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>

              <h2
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 20,
                  fontWeight: 700,
                  color: '#f1f5f9',
                  margin: 0,
                }}
              >
                Personalise your Aevron
              </h2>
              <p
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 14,
                  color: '#64748b',
                  marginTop: 6,
                  marginBottom: 0,
                }}
              >
                Takes 60 seconds. Makes every developed idea feel like yours.
              </p>

              <div style={{ marginTop: 24, display: 'flex', flexDirection: 'column', gap: 20 }}>
                <MultiQuestionBlock
                  label="What do you do?"
                  values={prefs.persona}
                  onChange={(persona) => setPrefs((p) => ({ ...p, persona }))}
                  options={[
                    { label: 'Founder', value: 'founder' },
                    { label: 'Researcher', value: 'researcher' },
                    { label: 'Marketer', value: 'marketer' },
                    { label: 'Student', value: 'student' },
                    { label: 'Designer', value: 'designer' },
                    { label: 'Strategist', value: 'strategist' },
                    { label: 'Engineer', value: 'engineer' },
                    { label: 'Educator', value: 'educator' },
                    { label: 'Other', value: 'other' },
                  ]}
                />

                <MultiQuestionBlock
                  label="What are you working toward?"
                  values={prefs.output_type}
                  onChange={(output_type) => setPrefs((p) => ({ ...p, output_type }))}
                  options={[
                    { label: 'Decisions', value: 'decisions' },
                    { label: 'Written pieces', value: 'written_pieces' },
                    { label: 'Strategies', value: 'strategies' },
                    { label: 'Research', value: 'research' },
                    { label: 'Plans', value: 'plans' },
                    { label: 'Knowledge', value: 'knowledge' },
                  ]}
                />

                <MultiQuestionBlock
                  label="Where's your head at right now?"
                  values={prefs.thinking_phase}
                  onChange={(thinking_phase) => setPrefs((p) => ({ ...p, thinking_phase }))}
                  options={[
                    { label: 'Exploring', value: 'exploring' },
                    { label: 'Stress testing', value: 'stress_testing' },
                    { label: 'Executing', value: 'executing' },
                    { label: 'Reflecting', value: 'reflecting' },
                  ]}
                />

                <MultiQuestionBlock
                  label="How do you like to go into things?"
                  values={prefs.depth_preference}
                  onChange={(depth_preference) => setPrefs((p) => ({ ...p, depth_preference }))}
                  options={[
                    { label: 'Fast and focused', value: 'surface' },
                    { label: 'Balanced', value: 'medium' },
                    { label: 'Go deep', value: 'deep' },
                  ]}
                />

                <MultiQuestionBlock
                  label="What kind of thinking resonates with you?"
                  values={prefs.evidence_preference}
                  onChange={(evidence_preference) =>
                    setPrefs((p) => ({ ...p, evidence_preference }))
                  }
                  options={[
                    { label: 'Data and evidence', value: 'data' },
                    { label: 'Stories and examples', value: 'stories' },
                    { label: 'Frameworks and structure', value: 'frameworks' },
                    { label: 'Concrete examples', value: 'examples' },
                    { label: 'Mix of everything', value: 'mixed' },
                  ]}
                />
              </div>

              <button
                type="button"
                onClick={save}
                disabled={isPending}
                style={{
                  marginTop: 24,
                  width: '100%',
                  height: 44,
                  background: '#8b5cf6',
                  border: 'none',
                  borderRadius: 10,
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 14,
                  fontWeight: 600,
                  color: '#ffffff',
                  cursor: isPending ? 'not-allowed' : 'pointer',
                  opacity: isPending ? 0.6 : 1,
                  transition: 'opacity 150ms',
                }}
              >
                {isPending ? 'Saving…' : 'Save preferences'}
              </button>

              <div style={{ marginTop: 12, textAlign: 'center' }}>
                <button
                  type="button"
                  onClick={dismiss}
                  disabled={isPending}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 13,
                    color: '#475569',
                    transition: 'color 150ms',
                  }}
                >
                  I&apos;ll do this later
                </button>
              </div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  )
}
