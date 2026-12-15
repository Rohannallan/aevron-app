'use client'

import { glass } from '@/lib/design-tokens'

import { createClient } from '@/lib/supabase/client'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'

const ACCENT = '#8b5cf6'
const BODY_MUTED = '#a0a0b8'
const FONT =
  'var(--font-geist-sans, ui-sans-serif), system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'

type Props = {
  /** `user_profiles.id` (primary key), used for updates */
  profileRowId: string
  onboardingCompleted: boolean
  isReplay?: boolean
  /** Whether the overlay should mount visible */
  defaultOpen: boolean
}

const SLIDE_COUNT = 5

export default function OnboardingOverlay({
  profileRowId,
  isReplay = false,
  defaultOpen,
}: Props) {
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const [open, setOpen] = useState(defaultOpen)
  const [step, setStep] = useState(0)

  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [open])

  const markGuidanceSeen = useCallback(async () => {
    await supabase.from('user_profiles').update({ has_seen_onboarding: true }).eq('id', profileRowId)
  }, [profileRowId, supabase])

  const handleFinalCta = useCallback(async () => {
    await markGuidanceSeen()
    setOpen(false)
    if (isReplay) router.replace('/dashboard')
  }, [isReplay, markGuidanceSeen, router])

  const handleClose = useCallback(async () => {
    await markGuidanceSeen()
    setOpen(false)
  }, [markGuidanceSeen])

  if (!open) return null

  const goNext = () => setStep(s => Math.min(s + 1, SLIDE_COUNT - 1))
  const goPrev = () => setStep(s => Math.max(s - 1, 0))

  const isLast = step === SLIDE_COUNT - 1

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-overlay-title"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px 16px',
        ...glass.overlay,
        background: 'rgba(8, 8, 15, 0.85)',
        fontFamily: FONT,
        opacity: 1,
      }}
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: 560,
          ...glass.panel,
          borderRadius: 16,
          padding: '28px 28px 24px',
          boxShadow: '0 24px 80px rgba(0, 0, 0, 0.45)',
        }}
      >
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close introduction"
          style={{
            position: 'absolute',
            top: 14,
            right: 14,
            width: 32,
            height: 32,
            border: 'none',
            borderRadius: 8,
            background: 'transparent',
            color: 'rgba(232, 232, 242, 0.45)',
            fontSize: 18,
            lineHeight: 1,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          ×
        </button>

        {/* Step dots */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            gap: 8,
            marginBottom: 22,
            paddingRight: 24,
          }}
        >
          {Array.from({ length: SLIDE_COUNT }).map((_, i) => (
            <span
              key={i}
              style={{
                width: i === step ? 18 : 7,
                height: 7,
                borderRadius: 999,
                background: i === step ? ACCENT : 'rgba(255,255,255,0.15)',
                transition: 'width 0.25s ease, background 0.25s ease',
              }}
              aria-hidden
            />
          ))}
        </div>

        <div style={{ position: 'relative', minHeight: 420 }}>
          {/* Slide 1 */}
          <SlidePane active={step === 0}>
            <p style={{ margin: '0 0 8px', fontSize: 12, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'rgba(160,160,184,0.55)' }}>
              What Aevron does
            </p>
            <h2
              id="onboarding-overlay-title"
              style={{
                margin: '0 0 16px',
                fontSize: 26,
                fontWeight: 300,
                lineHeight: 1.25,
                color: '#f0f0f8',
                letterSpacing: '-0.02em',
              }}
            >
              Your ideas deserve more than storage.
            </h2>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.65, color: BODY_MUTED }}>
              AEVRON is a second brain that thinks alongside you. Capture a raw thought. Aevron connects it, develops it,
              and has it ready the next time you open the app — without you having to ask.
            </p>
          </SlidePane>

          {/* Slide 2 */}
          <SlidePane active={step === 1}>
            <p style={{ margin: '0 0 8px', fontSize: 12, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'rgba(160,160,184,0.55)' }}>
              How it works
            </p>
            <h2
              style={{
                margin: '0 0 18px',
                fontSize: 22,
                fontWeight: 300,
                lineHeight: 1.3,
                color: '#f0f0f8',
              }}
            >
              Three things happen every time you capture an idea.
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <GlassMiniCard
                title="Connect"
                body="Aevron types how this sits against what you already captured — or stays silent. It does not mint a new thought on the map."
              />
              <GlassMiniCard
                title="Develop"
                body="Aevron develops the idea in your mode of thinking — angles to explore, a starting development, and questions that push further."
              />
              <GlassMiniCard
                title="Surface"
                body="Next time you open AEVRON, the work is waiting. You didn't have to ask."
              />
            </div>
          </SlidePane>

          {/* Slide 3 */}
          <SlidePane active={step === 2}>
            <p style={{ margin: '0 0 8px', fontSize: 12, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'rgba(160,160,184,0.55)' }}>
              The Map
            </p>
            <h2
              style={{
                margin: '0 0 16px',
                fontSize: 24,
                fontWeight: 300,
                lineHeight: 1.25,
                color: '#f0f0f8',
              }}
            >
              Every idea you capture makes the next one smarter.
            </h2>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.65, color: BODY_MUTED }}>
              Your captures form a corpus map. Density is layout, not a new idea. Visit Map anytime to inspect how thoughts sit next to each other. New thoughts that follow from yours show up in catch-up and synthesis, where you keep or kill them.
            </p>
          </SlidePane>

          {/* Slide 4 */}
          <SlidePane active={step === 3}>
            <p style={{ margin: '0 0 8px', fontSize: 12, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'rgba(160,160,184,0.55)' }}>
              What to expect
            </p>
            <h2
              style={{
                margin: '0 0 18px',
                fontSize: 22,
                fontWeight: 300,
                lineHeight: 1.3,
                color: '#f0f0f8',
              }}
            >
              {`Here's what happens after your first capture.`}
            </h2>
            <Timeline />
            <p
              style={{
                margin: '20px 0 0',
                fontSize: 13,
                lineHeight: 1.55,
                color: 'rgba(160, 160, 184, 0.85)',
              }}
            >
              {`Ideas need at least 3 connections before they're developed. Capture more to unlock development.`}
            </p>
          </SlidePane>

          {/* Slide 5 */}
          <SlidePane active={step === 4}>
            <p style={{ margin: '0 0 8px', fontSize: 12, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'rgba(160,160,184,0.55)' }}>
              Get started
            </p>
            <h2
              style={{
                margin: '0 0 16px',
                fontSize: 26,
                fontWeight: 300,
                lineHeight: 1.25,
                color: '#f0f0f8',
              }}
            >
              {`You're ready.`}
            </h2>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.65, color: BODY_MUTED }}>
              {`Before you start capturing, take 2 minutes to set up your thinking profile. AEVRON uses it to develop ideas in your voice — not a generic one.`}
            </p>
          </SlidePane>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginTop: 22,
            gap: 16,
            flexWrap: 'wrap',
          }}
        >
          <button
            type="button"
            onClick={goPrev}
            disabled={step === 0}
            style={{
              border: 'none',
              background: 'transparent',
              color: step === 0 ? 'rgba(232,232,242,0.2)' : 'rgba(232,232,242,0.55)',
              fontSize: 14,
              fontFamily: FONT,
              cursor: step === 0 ? 'default' : 'pointer',
              padding: '8px 4px',
            }}
          >
            Previous
          </button>

          {isLast ? (
            <button
              type="button"
              onClick={handleFinalCta}
              style={{
                marginLeft: 'auto',
                border: 'none',
                borderRadius: 10,
                padding: '12px 22px',
                fontSize: 14,
                fontWeight: 500,
                fontFamily: FONT,
                cursor: 'pointer',
                background: ACCENT,
                color: '#fafafa',
                boxShadow: '0 8px 28px rgba(139, 92, 246, 0.35)',
              }}
            >
              {isReplay ? 'Done' : 'Set up your profile →'}
            </button>
          ) : (
            <button
              type="button"
              onClick={goNext}
              style={{
                marginLeft: 'auto',
                border: 'none',
                background: 'transparent',
                color: ACCENT,
                fontSize: 14,
                fontFamily: FONT,
                cursor: 'pointer',
                padding: '8px 4px',
              }}
            >
              Next
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function SlidePane({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <div
      aria-hidden={!active}
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        top: 0,
        opacity: active ? 1 : 0,
        transform: active ? 'translateY(0)' : 'translateY(10px)',
        transition: 'opacity 0.32s ease, transform 0.32s ease',
        pointerEvents: active ? 'auto' : 'none',
      }}
    >
      {children}
    </div>
  )
}

function GlassMiniCard({ title, body }: { title: string; body: string }) {
  return (
    <div
      style={{
        padding: '14px 16px',
        borderRadius: 12,
        background: 'rgba(255, 255, 255, 0.025)',
        border: '1px solid rgba(255, 255, 255, 0.06)',
      }}
    >
      <div style={{ fontSize: 14, fontWeight: 500, color: '#e4e4ef', marginBottom: 6 }}>{title}</div>
      <div style={{ fontSize: 13, lineHeight: 1.55, color: BODY_MUTED }}>{body}</div>
    </div>
  )
}

function Timeline() {
  const rows = [
    { label: 'Immediately', text: 'Your idea is embedded and connected to similar ideas' },
    { label: 'Within minutes', text: 'Connections are scored and development angles are generated' },
    { label: 'Daily', text: 'Your Second Brain rescans the graph and discovers cross-cluster theses' },
  ]
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
      {rows.map((row, i) => (
        <div key={row.label} style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 10, flexShrink: 0 }}>
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: ACCENT,
                marginTop: 6,
                boxShadow: `0 0 0 3px rgba(139, 92, 246, 0.25)`,
              }}
            />
            {i < rows.length - 1 ? (
              <span
                style={{
                  width: 1,
                  flex: 1,
                  minHeight: 28,
                  marginTop: 4,
                  background: 'linear-gradient(180deg, rgba(139,92,246,0.45), rgba(255,255,255,0.08))',
                }}
              />
            ) : null}
          </div>
          <div style={{ paddingBottom: i < rows.length - 1 ? 14 : 0 }}>
            <div style={{ fontSize: 13, fontWeight: 500, color: '#c8c8dc', marginBottom: 4 }}>{row.label}</div>
            <div style={{ fontSize: 13, lineHeight: 1.55, color: BODY_MUTED }}>{row.text}</div>
          </div>
        </div>
      ))}
    </div>
  )
}
