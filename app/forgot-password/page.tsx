'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import AuthPageEffects from '@/components/AuthPageEffects'
import NeuralBackground from '@/components/NeuralBackground'
import { createClient } from '@/lib/supabase/client'
import { appUrl } from '@/lib/seo/app-url'

function onInputFocus(e: React.FocusEvent<HTMLInputElement>) {
  e.currentTarget.style.border = '1px solid rgba(160,130,255,0.8)'
  e.currentTarget.style.boxShadow =
    '0 0 0 3px rgba(130,100,255,0.2), 0 0 20px rgba(130,100,255,0.15)'
  e.currentTarget.style.background = 'rgba(255,255,255,0.1)'
}
function onInputBlur(e: React.FocusEvent<HTMLInputElement>) {
  e.currentTarget.style.border = '1px solid rgba(150,125,255,0.35)'
  e.currentTarget.style.boxShadow = 'none'
  e.currentTarget.style.background = 'rgba(255,255,255,0.07)'
}
function onInputEnter(e: React.MouseEvent<HTMLInputElement>) {
  if (document.activeElement !== e.currentTarget)
    e.currentTarget.style.border = '1px solid rgba(150,125,255,0.55)'
}
function onInputLeave(e: React.MouseEvent<HTMLInputElement>) {
  if (document.activeElement !== e.currentTarget)
    e.currentTarget.style.border = '1px solid rgba(150,125,255,0.35)'
}

const INPUT_STYLE: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  background: 'rgba(255,255,255,0.07)',
  border: '1px solid rgba(150,125,255,0.35)',
  borderRadius: 10,
  padding: '13px 16px',
  fontSize: 14,
  fontFamily: 'var(--font-geist-mono), ui-monospace, monospace',
  color: 'rgba(255,255,255,0.92)',
  outline: 'none',
  transition: 'all 0.2s ease',
}

const LABEL_STYLE: React.CSSProperties = {
  display: 'block',
  fontSize: 13,
  fontWeight: 600,
  fontFamily: 'var(--font-geist-sans), sans-serif',
  textTransform: 'uppercase',
  letterSpacing: '2.5px',
  color: 'rgba(190,170,255,0.6)',
  marginBottom: 8,
}

const SUCCESS_MESSAGE =
  'If that email is registered, a reset link is on its way.'

export default function ForgotPasswordPage() {
  const searchParams = useSearchParams()
  const linkExpired = searchParams.get('error') === 'link_expired'
  const focusedRef = useRef(false)
  const [email, setEmail] = useState('')
  const [emailError, setEmailError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [submitted, setSubmitted] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setEmailError(null)

    const trimmed = email.trim()
    if (!trimmed) {
      setEmailError('Email is required.')
      return
    }

    setPending(true)
    try {
      const supabase = createClient()
      await supabase.auth.resetPasswordForEmail(trimmed, {
        redirectTo: appUrl('/auth/confirm?next=/reset-password'),
      })
    } catch {
      // Never expose errors — same success message regardless
    } finally {
      setPending(false)
      setSubmitted(true)
    }
  }

  return (
    <div
      className="relative min-h-screen flex items-center justify-center px-4"
      style={{ zIndex: 2 }}
    >
      <AuthPageEffects />

      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 0,
          background: `
          radial-gradient(ellipse at 20% 80%, rgba(70,40,160,0.22) 0%, transparent 50%),
          radial-gradient(ellipse at 80% 20%, rgba(90,50,180,0.16) 0%, transparent 50%),
          #07051A
        `,
        }}
      />

      <NeuralBackground variant="login" focusedRef={focusedRef} />

      <div
        className="auth-card"
        style={{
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
        }}
      >
        <div
          className="auth-logo-row"
          style={{ display: 'flex', alignItems: 'flex-end', gap: 14 }}
        >
          <div
            className="auth-logo-mark"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 52,
              height: 52,
              flexShrink: 0,
            }}
          >
            <svg
              className="auth-logo-svg"
              width="44"
              height="44"
              viewBox="20 10 160 170"
              xmlns="http://www.w3.org/2000/svg"
              style={{
                filter: 'drop-shadow(0 0 8px rgba(124,92,255,0.35))',
              }}
            >
              <defs>
                <linearGradient id="aevronChromeFp" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#ffffff" />
                  <stop offset="35%" stopColor="#d6cfee" />
                  <stop offset="65%" stopColor="#7e76a3" />
                  <stop offset="100%" stopColor="#cfc7ee" />
                </linearGradient>
                <linearGradient id="aevronSparkFp" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#b89dff" />
                  <stop offset="100%" stopColor="#5a37d9" />
                </linearGradient>
              </defs>
              <path
                d="M100 18 L172 178 L150 178 L100 64 L50 178 L28 178 Z"
                fill="url(#aevronChromeFp)"
              />
              <g transform="translate(100 134)">
                <path
                  d="M0 -19 C 1.5 -6, 6 -1.5, 19 0 C 6 1.5, 1.5 6, 0 19 C -1.5 6, -6 1.5, -19 0 C -6 -1.5, -1.5 -6, 0 -19 Z"
                  fill="url(#aevronSparkFp)"
                />
              </g>
            </svg>
          </div>
          <span
            className="auth-wordmark"
            style={{
              fontFamily: "'Helvetica Neue', Arial, sans-serif",
              fontWeight: 600,
              fontSize: 28,
              letterSpacing: '8px',
              textTransform: 'uppercase' as const,
              color: '#ffffff',
              lineHeight: 1,
              display: 'flex',
              alignItems: 'center',
            }}
          >
            AEVRON
          </span>
        </div>

        <h1
          className="auth-h1"
          style={{
            fontSize: 34,
            fontWeight: 800,
            color: '#FFFFFF',
            letterSpacing: '-0.8px',
            marginTop: 20,
            marginBottom: 0,
          }}
        >
          Reset your password.
        </h1>
        <p
          className="auth-subtitle"
          style={{
            fontSize: 16,
            fontStyle: 'italic',
            fontWeight: 300,
            color: 'rgba(190,175,255,0.6)',
            marginTop: 6,
            marginBottom: 0,
          }}
        >
          We will email you a link to choose a new one.
        </p>

        {linkExpired && (
          <p
            style={{
              marginTop: 28,
              fontSize: 14,
              lineHeight: 1.6,
              color: 'rgba(255,130,130,0.9)',
            }}
          >
            That reset link has expired or is invalid. Request a new one below.
          </p>
        )}

        {submitted ? (
          <p
            style={{
              marginTop: 28,
              fontSize: 14,
              lineHeight: 1.6,
              color: 'rgba(190,175,255,0.85)',
            }}
          >
            {SUCCESS_MESSAGE}
          </p>
        ) : (
          <form onSubmit={handleSubmit} style={{ marginTop: 28 }}>
            <div style={{ marginBottom: 16 }}>
              <label style={LABEL_STYLE}>Email</label>
              <input
                className="auth-input"
                name="email"
                type="email"
                placeholder="Enter your email address..."
                autoComplete="email"
                value={email}
                onChange={e => {
                  setEmail(e.target.value)
                  if (emailError) setEmailError(null)
                }}
                style={INPUT_STYLE}
                onFocus={e => {
                  focusedRef.current = true
                  onInputFocus(e)
                }}
                onBlur={e => {
                  focusedRef.current = false
                  onInputBlur(e)
                }}
                onMouseEnter={onInputEnter}
                onMouseLeave={onInputLeave}
              />
              {emailError && (
                <p
                  style={{
                    marginTop: 8,
                    fontSize: 12,
                    color: 'rgba(255,130,130,0.9)',
                  }}
                >
                  {emailError}
                </p>
              )}
            </div>

            {pending && (
              <div
                style={{
                  position: 'relative',
                  width: '100%',
                  height: 2,
                  background: 'rgba(255,255,255,0.08)',
                  borderRadius: 1,
                  overflow: 'hidden',
                  marginTop: 8,
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    height: '100%',
                    width: '40%',
                    background:
                      'linear-gradient(90deg, transparent, rgba(160,120,255,0.9), transparent)',
                    animation: 'synapseBar 1.2s linear infinite',
                  }}
                />
              </div>
            )}

            <button
              className="auth-submit"
              type="submit"
              disabled={pending}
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
                fontFamily: 'var(--font-geist-sans), sans-serif',
                cursor: pending ? 'not-allowed' : 'pointer',
                opacity: pending ? 0.5 : 1,
                transition: 'all 0.2s ease',
                ...(email.trim() && !pending
                  ? {
                      boxShadow:
                        '0 0 22px rgba(150,120,255,0.45), 0 0 44px rgba(130,100,255,0.2)',
                    }
                  : {}),
              }}
              onMouseEnter={e => {
                if (pending) return
                e.currentTarget.style.background = 'rgba(235,228,255,1)'
                e.currentTarget.style.boxShadow =
                  '0 0 28px rgba(160,130,255,0.3)'
              }}
              onMouseLeave={e => {
                e.currentTarget.style.background = '#FFFFFF'
                e.currentTarget.style.boxShadow = email.trim()
                  ? '0 0 22px rgba(150,120,255,0.45), 0 0 44px rgba(130,100,255,0.2)'
                  : 'none'
              }}
              onMouseDown={e => {
                if (!pending) e.currentTarget.style.transform = 'scale(0.99)'
              }}
              onMouseUp={e => {
                e.currentTarget.style.transform = 'scale(1)'
              }}
            >
              {pending ? 'Sending...' : 'Send reset link'}
            </button>
          </form>
        )}

        <p
          style={{
            marginTop: 24,
            textAlign: 'center',
            fontSize: 13,
            color: 'rgba(255,255,255,0.38)',
          }}
        >
          <Link
            href="/login"
            style={{
              color: 'rgba(180,158,255,0.9)',
              textDecoration: 'none',
              borderBottom: '1px solid rgba(180,158,255,0.3)',
              paddingBottom: 1,
              transition: 'all 0.15s ease',
            }}
            onMouseEnter={e => {
              const a = e.currentTarget as HTMLAnchorElement
              a.style.color = 'rgba(210,195,255,1)'
              a.style.borderBottomColor = 'rgba(210,195,255,0.6)'
            }}
            onMouseLeave={e => {
              const a = e.currentTarget as HTMLAnchorElement
              a.style.color = 'rgba(180,158,255,0.9)'
              a.style.borderBottomColor = 'rgba(180,158,255,0.3)'
            }}
          >
            Back to login
          </Link>
        </p>
      </div>

      <style>{`
        @keyframes synapseBar { from { left: -40%; } to { left: 140%; } }
        input::placeholder { color: rgba(255,255,255,0.35) !important; font-weight: 400; }
      `}</style>
    </div>
  )
}
