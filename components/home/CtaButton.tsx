'use client'

import { colors } from '@/lib/design-tokens'
import { FONT } from './constants'

type Props = {
  /** 'solid' = filled accent (primary), 'ghost' = bordered glass (nav). */
  variant?: 'solid' | 'ghost'
  size?: 'md' | 'lg'
  label?: string
  href?: string
}

/** "Start thinking" — login when signed out, app entry when signed in. */
export default function CtaButton({
  variant = 'solid',
  size = 'md',
  label = 'Start thinking',
  href = '/onboarding',
}: Props) {
  const isSolid = variant === 'solid'
  const isLg = size === 'lg'

  const base: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 10,
    fontFamily: FONT.inter,
    fontSize: isLg ? 16 : 14,
    fontWeight: 600,
    letterSpacing: '-0.01em',
    padding: isLg ? '15px 28px' : '10px 18px',
    borderRadius: 12,
    textDecoration: 'none',
    cursor: 'pointer',
    transition: 'transform 160ms ease, box-shadow 220ms ease, background 220ms ease, border-color 220ms ease',
    whiteSpace: 'nowrap',
  }

  const solid: React.CSSProperties = {
    background: `linear-gradient(180deg, ${colors.accentLight} 0%, ${colors.accent} 100%)`,
    color: '#0a0a0f',
    border: '1px solid rgba(167,139,250,0.6)',
    boxShadow: '0 8px 28px rgba(139,92,246,0.32)',
  }

  const ghost: React.CSSProperties = {
    background: 'rgba(255,255,255,0.04)',
    color: colors.foreground,
    border: '1px solid rgba(255,255,255,0.12)',
    backdropFilter: 'blur(8px)',
    WebkitBackdropFilter: 'blur(8px)',
  }

  return (
    <a
      href={href}
      style={{ ...base, ...(isSolid ? solid : ghost) }}
      onMouseEnter={(e) => {
        const el = e.currentTarget
        el.style.transform = 'translateY(-1px)'
        if (isSolid) {
          el.style.boxShadow = '0 12px 38px rgba(139,92,246,0.5)'
        } else {
          el.style.background = 'rgba(255,255,255,0.08)'
          el.style.borderColor = 'rgba(167,139,250,0.45)'
        }
      }}
      onMouseLeave={(e) => {
        const el = e.currentTarget
        el.style.transform = 'translateY(0)'
        if (isSolid) {
          el.style.boxShadow = '0 8px 28px rgba(139,92,246,0.32)'
        } else {
          el.style.background = 'rgba(255,255,255,0.04)'
          el.style.borderColor = 'rgba(255,255,255,0.12)'
        }
      }}
      onMouseDown={(e) => { e.currentTarget.style.transform = 'translateY(0) scale(0.98)' }}
      onMouseUp={(e) => { e.currentTarget.style.transform = 'translateY(-1px)' }}
    >
      {label}
    </a>
  )
}
