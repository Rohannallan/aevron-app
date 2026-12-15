'use client'

import { useActionState, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { login } from '@/app/actions/auth'
import AuthPageEffects from '@/components/AuthPageEffects'
import NeuralBackground from '@/components/NeuralBackground'
import { readReturningUserName } from '@/lib/utils/returning-user'

// ── Input style helpers ───────────────────────────────────────────────────
function onInputFocus(e: React.FocusEvent<HTMLInputElement>) {
  e.currentTarget.style.border     = '1px solid rgba(160,130,255,0.8)'
  e.currentTarget.style.boxShadow  = '0 0 0 3px rgba(130,100,255,0.2), 0 0 20px rgba(130,100,255,0.15)'
  e.currentTarget.style.background = 'rgba(255,255,255,0.1)'
}
function onInputBlur(e: React.FocusEvent<HTMLInputElement>) {
  e.currentTarget.style.border     = '1px solid rgba(150,125,255,0.35)'
  e.currentTarget.style.boxShadow  = 'none'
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

type LoginFormProps = {
  initialName?: string | null
}

export default function LoginForm({ initialName = null }: LoginFormProps) {
  const [state, action, pending] = useActionState(login, null)
  const searchParams = useSearchParams()
  const message = searchParams.get('message')
  const resetSuccess = searchParams.get('reset') === 'success'
  const next = searchParams.get('next')
  const isOnboardingFinish = next === '/onboarding/finish'
  const signupHref = isOnboardingFinish
    ? '/signup?next=/onboarding/finish'
    : '/signup'
  const focusedRef = useRef(false)
  const [storedName, setStoredName] = useState<string | null>(initialName)
  const [emailFilled, setEmailFilled] = useState(false)
  const [pwFilled, setPwFilled] = useState(false)
  const bothFilled = emailFilled && pwFilled
  const [showPw, setShowPw] = useState(false)
  const [authenticating, setAuthenticating] = useState(false)
  const isBusy = pending || authenticating

  useEffect(() => {
    const name = readReturningUserName()
    if (name) setStoredName(name)
  }, [])

  useEffect(() => {
    if (state?.error) setAuthenticating(false)
  }, [state?.error])

  return (
    <div className="relative min-h-screen flex items-center justify-center px-4" style={{ zIndex: 2 }}>
      <AuthPageEffects />

      <div style={{
        position: 'fixed', inset: 0, zIndex: 0,
        background: `
          radial-gradient(ellipse at 20% 80%, rgba(70,40,160,0.22) 0%, transparent 50%),
          radial-gradient(ellipse at 80% 20%, rgba(90,50,180,0.16) 0%, transparent 50%),
          #07051A
        `,
      }} />

      <NeuralBackground variant="login" focusedRef={focusedRef} />

      <div className="auth-card" style={{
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

        <div className="auth-logo-row" style={{ display: 'flex', alignItems: 'flex-end', gap: 14 }}>
          <div className="auth-logo-mark" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 52, height: 52, flexShrink: 0 }}>
            <svg className="auth-logo-svg" width="44" height="44" viewBox="20 10 160 170" xmlns="http://www.w3.org/2000/svg" style={{ filter: 'drop-shadow(0 0 8px rgba(124,92,255,0.35))' }}>
              <defs>
                <linearGradient id="aevronChrome" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#ffffff" />
                  <stop offset="35%" stopColor="#d6cfee" />
                  <stop offset="65%" stopColor="#7e76a3" />
                  <stop offset="100%" stopColor="#cfc7ee" />
                </linearGradient>
                <linearGradient id="aevronSpark" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#b89dff" />
                  <stop offset="100%" stopColor="#5a37d9" />
                </linearGradient>
              </defs>
              <path d="M100 18 L172 178 L150 178 L100 64 L50 178 L28 178 Z" fill="url(#aevronChrome)" />
              <g transform="translate(100 134)">
                <path d="M0 -19 C 1.5 -6, 6 -1.5, 19 0 C 6 1.5, 1.5 6, 0 19 C -1.5 6, -6 1.5, -19 0 C -6 -1.5, -1.5 -6, 0 -19 Z" fill="url(#aevronSpark)" />
              </g>
            </svg>
          </div>
          <span className="auth-wordmark" style={{
            fontFamily: "'Helvetica Neue', Arial, sans-serif",
            fontWeight: 600,
            fontSize: 28,
            letterSpacing: '8px',
            textTransform: 'uppercase' as const,
            color: '#ffffff',
            lineHeight: 1,
            display: 'flex',
            alignItems: 'center',
          }}>
            AEVRON
          </span>
        </div>

        <h1 className="auth-h1" style={{ fontSize: 34, fontWeight: 800, color: '#FFFFFF', letterSpacing: '-0.8px', marginTop: 20, marginBottom: 0 }}>
          {isOnboardingFinish
            ? 'Sign in to save your graph.'
            : storedName
              ? `Welcome back, ${storedName}.`
              : 'Welcome back.'}
        </h1>
        <p className="auth-subtitle" style={{ fontSize: 16, fontStyle: 'italic', fontWeight: 300, color: 'rgba(190,175,255,0.6)', marginTop: 6, marginBottom: 0 }}>
          {isOnboardingFinish
            ? 'Your thoughts are ready — create an account to keep them.'
            : 'I kept working while you were away.'}
        </p>

        {resetSuccess && (
          <p style={{ marginTop: 20, fontSize: 12, padding: '8px 14px', borderRadius: 8, background: 'rgba(80,200,120,0.1)', border: '1px solid rgba(80,200,120,0.2)', color: 'rgba(120,240,160,0.9)' }}>
            Password updated. Sign in with your new password.
          </p>
        )}

        {message && (
          <p style={{ marginTop: 20, fontSize: 12, padding: '8px 14px', borderRadius: 8, background: 'rgba(80,200,120,0.1)', border: '1px solid rgba(80,200,120,0.2)', color: 'rgba(120,240,160,0.9)' }}>
            {message}
          </p>
        )}

        <form
          className="auth-form"
          action={action}
          style={{ marginTop: 28 }}
          onSubmit={() => setAuthenticating(true)}
        >
          {next ? <input type="hidden" name="next" value={next} /> : null}

          {!isBusy && (
          <>
          <div style={{ marginBottom: 16 }}>
            <label style={LABEL_STYLE}>Email</label>
            <input
              className="auth-input"
              name="email"
              type="email"
              placeholder="Enter your email address..."
              required
              autoComplete="email"
              style={INPUT_STYLE}
              onFocus={e => { focusedRef.current = true;  onInputFocus(e) }}
              onBlur={e  => { focusedRef.current = false; onInputBlur(e)  }}
              onMouseEnter={onInputEnter}
              onMouseLeave={onInputLeave}
              onChange={e => setEmailFilled(e.target.value.length > 0)}
            />
          </div>

          <div>
            <label style={LABEL_STYLE}>Password</label>
            <div style={{ position: 'relative' }}>
              <input
                className="auth-input"
                name="password"
                type={showPw ? 'text' : 'password'}
                placeholder="••••••••••"
                required
                autoComplete="current-password"
                style={{ ...INPUT_STYLE, paddingRight: 44 }}
                onFocus={e => { focusedRef.current = true;  onInputFocus(e) }}
                onBlur={e  => { focusedRef.current = false; onInputBlur(e)  }}
                onMouseEnter={onInputEnter}
                onMouseLeave={onInputLeave}
                onChange={e => setPwFilled(e.target.value.length > 0)}
              />
              <button
                type="button"
                onClick={() => setShowPw(v => !v)}
                style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', padding: 4, color: 'rgba(150,125,255,0.5)', display: 'flex', alignItems: 'center' }}
              >
                {showPw ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                )}
              </button>
            </div>
            <div style={{ textAlign: 'right', marginTop: 6 }}>
              <a href="/forgot-password" style={{ fontSize: 12, color: 'rgba(150,125,255,0.7)', textDecoration: 'none' }}>
                Forgot password?
              </a>
            </div>
          </div>
          </>
          )}

          {isBusy && (
            <div style={{ position: 'relative', width: '100%', height: 2, background: 'rgba(255,255,255,0.08)', borderRadius: 1, overflow: 'hidden', marginTop: 20 }}>
              <div style={{ position: 'absolute', top: 0, height: '100%', width: '40%', background: 'linear-gradient(90deg, transparent, rgba(160,120,255,0.9), transparent)', animation: 'synapseBar 1.2s linear infinite' }} />
            </div>
          )}

          <button
            className="auth-submit"
            type="submit"
            disabled={isBusy}
            style={{ display: 'block', width: '100%', marginTop: isBusy ? 8 : 24, padding: 13, background: '#FFFFFF', color: '#0A0818', border: 'none', borderRadius: 10, fontSize: 14, fontWeight: 700, cursor: isBusy ? 'not-allowed' : 'pointer', opacity: isBusy ? 0.5 : 1, transition: 'all 0.2s ease', ...(bothFilled && !isBusy ? { boxShadow: '0 0 22px rgba(150,120,255,0.45), 0 0 44px rgba(130,100,255,0.2)' } : {}) }}
            onMouseEnter={e => { if (isBusy) return; e.currentTarget.style.background = 'rgba(235,228,255,1)'; e.currentTarget.style.boxShadow = '0 0 28px rgba(160,130,255,0.3)'; e.currentTarget.style.color = '#0A0818' }}
            onMouseLeave={e => { e.currentTarget.style.background = '#FFFFFF'; e.currentTarget.style.boxShadow = 'none' }}
            onMouseDown={e  => { if (!isBusy) e.currentTarget.style.transform = 'scale(0.99)' }}
            onMouseUp={e    => { e.currentTarget.style.transform = 'scale(1)' }}
          >
            {isBusy ? 'Authenticating...' : 'Sign In'}
          </button>

          {state?.error && (
            <p style={{ marginTop: 8, fontSize: 12, color: 'rgba(255,130,130,0.9)' }}>
              {state.error}
            </p>
          )}
        </form>

        <div className="auth-footer" style={{ marginTop: 24, borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: 24 }}>
          <p className="auth-footer-link" style={{ textAlign: 'center', fontSize: 13, color: 'rgba(255,255,255,0.38)', margin: 0 }}>
            No account yet?{' '}
            <Link
              href={signupHref}
              style={{ color: 'rgba(180,158,255,0.9)', textDecoration: 'none', borderBottom: '1px solid rgba(180,158,255,0.3)', paddingBottom: 1, transition: 'all 0.15s ease' }}
              onMouseEnter={e => { const a = e.currentTarget as HTMLAnchorElement; a.style.color = 'rgba(210,195,255,1)'; a.style.borderBottomColor = 'rgba(210,195,255,0.6)' }}
              onMouseLeave={e => { const a = e.currentTarget as HTMLAnchorElement; a.style.color = 'rgba(180,158,255,0.9)'; a.style.borderBottomColor = 'rgba(180,158,255,0.3)' }}
            >
              Sign up
            </Link>
          </p>
          <p className="auth-disclaimer" style={{ textAlign: 'center', fontSize: 12, lineHeight: '1.8', color: 'rgba(255,255,255,0.25)', marginTop: 20, marginBottom: 0, whiteSpace: 'nowrap' }}>
            Your captures are private. Your intelligence layer is{' '}
            <span style={{ color: 'rgba(200,180,255,0.7)', fontSize: 14 }}>yours alone.</span>
          </p>
        </div>
      </div>

      <style>{`
        @keyframes synapseBar { from { left: -40%; } to { left: 140%; } }
        input::placeholder { color: rgba(255,255,255,0.35) !important; font-weight: 400; }
      `}</style>
    </div>
  )
}
