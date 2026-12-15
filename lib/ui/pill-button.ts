import type { CSSProperties } from 'react'
import { accentAlpha, colors } from '@/lib/design-tokens'

export const pillViolet: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 6,
  padding: '6px 14px',
  borderRadius: 20,
  border: `1px solid ${accentAlpha(0.35)}`,
  background: accentAlpha(0.1),
  color: colors.accentMuted,
  fontSize: 12,
  fontWeight: 500,
  fontFamily: 'Inter, sans-serif',
  letterSpacing: '0.02em',
  cursor: 'pointer',
  transition: 'background 0.25s ease, border-color 0.25s ease, box-shadow 0.25s ease, opacity 0.25s ease',
  whiteSpace: 'nowrap',
}

export const pillMuted: CSSProperties = {
  ...pillViolet,
  border: `1px solid ${colors.borderStrong}`,
  background: 'rgba(255, 255, 255, 0.05)',
  color: colors.slate,
}

export function applyPillVioletHover(el: HTMLElement) {
  el.style.background = accentAlpha(0.2)
  el.style.borderColor = accentAlpha(0.55)
  el.style.boxShadow = `0 0 14px ${accentAlpha(0.18)}`
}

export function resetPillVioletHover(el: HTMLElement) {
  el.style.background = accentAlpha(0.1)
  el.style.borderColor = accentAlpha(0.35)
  el.style.boxShadow = 'none'
}

export function applyPillMutedHover(el: HTMLElement) {
  el.style.background = 'rgba(255, 255, 255, 0.09)'
  el.style.borderColor = 'rgba(255, 255, 255, 0.2)'
  el.style.color = colors.hero
}

export function resetPillMutedHover(el: HTMLElement) {
  el.style.background = 'rgba(255, 255, 255, 0.05)'
  el.style.borderColor = colors.borderStrong
  el.style.color = colors.slate
}
