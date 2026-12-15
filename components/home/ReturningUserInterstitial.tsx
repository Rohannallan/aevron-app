'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import AuthPageEffects from '@/components/AuthPageEffects'
import NeuralBackground from '@/components/NeuralBackground'
import { readReturningUserName } from '@/lib/utils/returning-user'

const STAY_KEY = 'aevron_marketing_stay'
export const RETURNING_USER_REDIRECT_MS = 3500

type Props = {
  hasSession: boolean
  redirectHref: string
  displayName?: string | null
  onDismiss: () => void
}

function AevronLogo() {
  return (
    <div className="auth-logo-row" style={{ display: 'flex', alignItems: 'flex-end', gap: 14 }}>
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
          style={{ filter: 'drop-shadow(0 0 8px rgba(124,92,255,0.35))' }}
        >
          <defs>
            <linearGradient id="returningChrome" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="35%" stopColor="#d6cfee" />
              <stop offset="65%" stopColor="#7e76a3" />
              <stop offset="100%" stopColor="#cfc7ee" />
            </linearGradient>
            <linearGradient id="returningSpark" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#b89dff" />
              <stop offset="100%" stopColor="#5a37d9" />
            </linearGradient>
          </defs>
          <path d="M100 18 L172 178 L150 178 L100 64 L50 178 L28 178 Z" fill="url(#returningChrome)" />
          <g transform="translate(100 134)">
            <path
              d="M0 -19 C 1.5 -6, 6 -1.5, 19 0 C 6 1.5, 1.5 6, 0 19 C -1.5 6, -6 1.5, -19 0 C -6 -1.5, -1.5 -6, 0 -19 Z"
              fill="url(#returningSpark)"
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
  )
}

/** Full-screen welcome for returning users on marketing — matches login, then redirects to app. */
export default function ReturningUserInterstitial({
  hasSession,
  redirectHref,
  displayName = null,
  onDismiss,
}: Props) {
  const focusedRef = useRef(false)
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [name, setName] = useState(displayName)

  useEffect(() => {
    const stored = readReturningUserName()
    if (stored) setName(stored)
  }, [])

  const clearRedirectTimer = useCallback(() => {
    if (redirectTimerRef.current) {
      clearTimeout(redirectTimerRef.current)
      redirectTimerRef.current = null
    }
  }, [])

  const dismiss = useCallback(() => {
    clearRedirectTimer()
    sessionStorage.setItem(STAY_KEY, '1')
    onDismiss()
  }, [clearRedirectTimer, onDismiss])

  useLayoutEffect(() => {
    if (!hasSession) return
    if (sessionStorage.getItem(STAY_KEY) === '1') return

    try {
      const target = new URL(redirectHref, window.location.origin)
      const preconnect = document.createElement('link')
      preconnect.rel = 'preconnect'
      preconnect.href = target.origin
      document.head.appendChild(preconnect)

      const prefetch = document.createElement('link')
      prefetch.rel = 'prefetch'
      prefetch.href = redirectHref
      document.head.appendChild(prefetch)
    } catch {
      // ignore invalid redirect URL
    }

    redirectTimerRef.current = setTimeout(() => {
      window.location.replace(redirectHref)
    }, RETURNING_USER_REDIRECT_MS)

    return clearRedirectTimer
  }, [hasSession, redirectHref, clearRedirectTimer])

  if (!hasSession) return null

  const greeting = name ? `Welcome back, ${name}.` : 'Welcome back.'

  return (
    <div
      className="relative min-h-screen flex items-center justify-center px-4"
      style={{ zIndex: 200, position: 'fixed', inset: 0 }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="returning-user-title"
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
        <AevronLogo />

        <h1
          id="returning-user-title"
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
          {greeting}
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
          I kept working while you were away.
        </p>
        <p
          style={{
            fontSize: 14,
            color: 'rgba(190,175,255,0.45)',
            marginTop: 16,
            marginBottom: 0,
          }}
        >
          Taking you to your dashboard…
        </p>

        <div
          style={{
            position: 'relative',
            width: '100%',
            height: 2,
            background: 'rgba(255,255,255,0.08)',
            borderRadius: 1,
            overflow: 'hidden',
            marginTop: 28,
          }}
          aria-hidden
        >
          <div
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              height: '100%',
              width: '100%',
              background: 'linear-gradient(90deg, rgba(90,55,217,0.5), rgba(184,157,255,0.95), rgba(90,55,217,0.5))',
              transformOrigin: 'left center',
              animation: `returningRedirectBar ${RETURNING_USER_REDIRECT_MS}ms linear forwards`,
            }}
          />
        </div>

        <button
          type="button"
          onClick={dismiss}
          style={{
            display: 'block',
            width: '100%',
            marginTop: 20,
            padding: 0,
            background: 'transparent',
            border: 'none',
            fontSize: 13,
            color: 'rgba(180,158,255,0.9)',
            cursor: 'pointer',
            textDecoration: 'underline',
            textUnderlineOffset: 3,
            textDecorationColor: 'rgba(180,158,255,0.3)',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.color = 'rgba(210,195,255,1)'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.color = 'rgba(180,158,255,0.9)'
          }}
        >
          Stay on this page
        </button>
      </div>

      <style>{`
        @keyframes returningRedirectBar {
          from { transform: scaleX(0); }
          to { transform: scaleX(1); }
        }
      `}</style>
    </div>
  )
}

export function readMarketingStayDismissed(): boolean {
  if (typeof window === 'undefined') return false
  return sessionStorage.getItem(STAY_KEY) === '1'
}
