'use client'

import { useActionState, useState } from 'react'
import { saveDisplayName, skipDisplayName } from '@/app/actions/profile'

const INPUT_STYLE: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  background: 'rgba(255,255,255,0.07)',
  border: '1px solid rgba(150,125,255,0.35)',
  borderRadius: 10,
  padding: '13px 16px',
  fontSize: 14,
  color: 'rgba(255,255,255,0.92)',
  outline: 'none',
  transition: 'all 0.2s ease',
}

const LABEL_STYLE: React.CSSProperties = {
  display: 'block',
  fontSize: 13,
  fontWeight: 600,
  textTransform: 'uppercase',
  letterSpacing: '2.5px',
  color: 'rgba(190,170,255,0.6)',
  marginBottom: 8,
}

export default function NameForm({ next }: { next?: string | null }) {
  const [saveState, saveAction, savePending] = useActionState(saveDisplayName, null)
  const [skipState, skipAction, skipPending] = useActionState(skipDisplayName, null)
  const pending = savePending || skipPending
  const error = saveState?.error ?? skipState?.error
  const [filled, setFilled] = useState(false)

  return (
    <div className="relative min-h-screen flex items-center justify-center px-4" style={{ zIndex: 2 }}>
      <div style={{
        position: 'fixed', inset: 0, zIndex: 0,
        background: `
          radial-gradient(ellipse at 20% 80%, rgba(70,40,160,0.22) 0%, transparent 50%),
          radial-gradient(ellipse at 80% 20%, rgba(90,50,180,0.16) 0%, transparent 50%),
          #07051A
        `,
      }} />

      <div style={{
        position: 'relative',
        zIndex: 10,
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
      }}>
        <span style={{
          fontFamily: "'Helvetica Neue', Arial, sans-serif",
          fontWeight: 600,
          fontSize: 13,
          letterSpacing: '4px',
          textTransform: 'uppercase' as const,
          color: '#ffffff',
        }}>
          AEVRON
        </span>

        <h1 style={{
          fontSize: 34,
          fontWeight: 800,
          color: '#FFFFFF',
          letterSpacing: '-0.8px',
          marginTop: 20,
          marginBottom: 0,
        }}>
          What is your name?
        </h1>
        <p style={{
          fontSize: 16,
          fontStyle: 'italic',
          fontWeight: 300,
          color: 'rgba(190,175,255,0.6)',
          marginTop: 6,
          marginBottom: 0,
        }}>
          We&apos;ll use it to greet you. You can skip this.
        </p>

        <form action={saveAction} style={{ marginTop: 28 }}>
          {next ? <input type="hidden" name="next" value={next} /> : null}
          <div>
            <label style={LABEL_STYLE} htmlFor="display_name">Your name</label>
            <input
              id="display_name"
              className="auth-input"
              name="display_name"
              type="text"
              placeholder="First name or nickname"
              autoComplete="given-name"
              autoFocus
              style={INPUT_STYLE}
              onChange={e => setFilled(e.target.value.trim().length >= 2)}
            />
          </div>

          {pending && (
            <div style={{ position: 'relative', width: '100%', height: 2, background: 'rgba(255,255,255,0.08)', borderRadius: 1, overflow: 'hidden', marginTop: 20 }}>
              <div style={{ position: 'absolute', top: 0, height: '100%', width: '40%', background: 'linear-gradient(90deg, transparent, rgba(160,120,255,0.9), transparent)', animation: 'synapseBar 1.2s linear infinite' }} />
            </div>
          )}

          <button
            type="submit"
            disabled={pending || !filled}
            style={{
              display: 'block',
              width: '100%',
              marginTop: pending ? 8 : 24,
              padding: 13,
              background: '#FFFFFF',
              color: '#0A0818',
              border: 'none',
              borderRadius: 10,
              fontSize: 14,
              fontWeight: 700,
              cursor: pending || !filled ? 'not-allowed' : 'pointer',
              opacity: pending || !filled ? 0.5 : 1,
            }}
          >
            {pending ? 'Saving...' : 'Continue'}
          </button>

          <button
            type="submit"
            formAction={skipAction}
            disabled={pending}
            style={{
              display: 'block',
              width: '100%',
              marginTop: 12,
              padding: 12,
              background: 'none',
              color: 'rgba(190,175,255,0.7)',
              border: 'none',
              borderRadius: 10,
              fontSize: 13,
              fontWeight: 500,
              cursor: pending ? 'not-allowed' : 'pointer',
              opacity: pending ? 0.5 : 1,
            }}
          >
            Skip for now
          </button>

          {error && (
            <p style={{ marginTop: 8, fontSize: 12, color: 'rgba(255,130,130,0.9)' }}>
              {error}
            </p>
          )}
        </form>
      </div>

      <style>{`
        @keyframes synapseBar { from { left: -40%; } to { left: 140%; } }
        input::placeholder { color: rgba(255,255,255,0.35) !important; font-weight: 400; }
      `}</style>
    </div>
  )
}
