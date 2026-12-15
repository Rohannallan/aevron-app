import type { CSSProperties } from 'react'
import { accentAlpha, colors, radii } from '@/lib/design-tokens'

export const panelTitle: CSSProperties = {
  fontFamily: 'Inter, sans-serif',
  fontSize: 20,
  fontWeight: 600,
  color: colors.foreground,
  margin: '0 0 4px',
  letterSpacing: '-0.01em',
  lineHeight: 1.3,
}

export const panelSubtitle: CSSProperties = {
  fontFamily: 'Inter, sans-serif',
  fontSize: 13,
  color: colors.slateMuted,
  margin: '0 0 28px',
  lineHeight: 1.5,
}

export const groupTitle: CSSProperties = {
  fontFamily: 'Inter, sans-serif',
  fontSize: 14,
  fontWeight: 600,
  color: colors.foreground,
  margin: '0 0 12px',
}

export const sectionLabel: CSSProperties = {
  fontFamily: 'Inter, sans-serif',
  fontSize: 14,
  fontWeight: 600,
  color: colors.foreground,
  margin: 0,
}

export const sectionHelp: CSSProperties = {
  fontFamily: 'Inter, sans-serif',
  fontSize: 13,
  color: colors.slateMuted,
  marginTop: 6,
  marginBottom: 20,
  lineHeight: 1.5,
}

export const fieldLabel: CSSProperties = {
  fontFamily: 'Inter, sans-serif',
  fontSize: 13,
  fontWeight: 500,
  color: colors.foreground,
  marginBottom: 6,
  marginTop: 0,
}

export const fieldHelp: CSSProperties = {
  fontFamily: 'Inter, sans-serif',
  fontSize: 12,
  color: colors.slateMuted,
  margin: '4px 0 0',
  lineHeight: 1.45,
}

export const settingRow: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  gap: 24,
  padding: '16px 0',
  borderBottom: `1px solid ${accentAlpha(0.08)}`,
}

export const settingRowLast: CSSProperties = {
  ...settingRow,
  borderBottom: 'none',
}

export const inputBase: CSSProperties = {
  width: '100%',
  height: 40,
  padding: '0 12px',
  boxSizing: 'border-box',
  background: 'rgba(255,255,255,0.04)',
  border: `1px solid ${colors.border}`,
  borderRadius: radii.md,
  fontFamily: 'Inter, sans-serif',
  fontSize: 14,
  color: colors.bodyAlt,
  outline: 'none',
  transition: 'border-color 150ms, background 150ms',
}

export const textareaBase: CSSProperties = {
  width: '100%',
  background: 'rgba(255,255,255,0.03)',
  border: `1px solid ${colors.border}`,
  borderRadius: radii.md,
  padding: '12px 14px',
  fontFamily: 'Inter, sans-serif',
  fontSize: 14,
  color: colors.body,
  outline: 'none',
  resize: 'vertical',
  lineHeight: 1.55,
  boxSizing: 'border-box',
  transition: 'border-color 150ms, background 150ms',
}

export const selectBase: CSSProperties = {
  ...inputBase,
  appearance: 'none' as const,
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23a78bfa' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")`,
  backgroundRepeat: 'no-repeat',
  backgroundPosition: 'right 12px center',
  paddingRight: 36,
  cursor: 'pointer',
}

export const PILL_INACTIVE: CSSProperties = {
  height: 32,
  padding: '0 12px',
  borderRadius: 20,
  fontFamily: 'Inter, sans-serif',
  fontSize: 13,
  background: 'rgba(255,255,255,0.04)',
  border: `1px solid ${colors.border}`,
  color: colors.slateMuted,
  cursor: 'pointer',
  transition: 'border-color 150ms, color 150ms, background 150ms',
  whiteSpace: 'nowrap',
}

export const PILL_ACTIVE: CSSProperties = {
  ...PILL_INACTIVE,
  background: accentAlpha(0.15),
  border: `1px solid ${accentAlpha(0.4)}`,
  color: colors.accentLight,
}

export const accentButton: CSSProperties = {
  height: 36,
  padding: '0 16px',
  background: accentAlpha(0.14),
  border: `1px solid ${accentAlpha(0.3)}`,
  borderRadius: radii.sm,
  fontFamily: 'Inter, sans-serif',
  fontSize: 13,
  fontWeight: 500,
  color: colors.accentLight,
  cursor: 'pointer',
  transition: 'background 150ms, border-color 150ms',
}

export const ghostButton: CSSProperties = {
  height: 36,
  padding: '0 14px',
  background: 'transparent',
  border: 'none',
  borderRadius: radii.sm,
  fontFamily: 'Inter, sans-serif',
  fontSize: 13,
  fontWeight: 500,
  color: colors.slate,
  cursor: 'pointer',
  transition: 'color 150ms, background 150ms',
}

export const divider: CSSProperties = {
  border: 'none',
  borderTop: `1px solid ${accentAlpha(0.08)}`,
  margin: '8px 0 24px',
}

export function focusAccentBorder(el: HTMLElement) {
  el.style.borderColor = accentAlpha(0.35)
  el.style.background = accentAlpha(0.06)
}

export function blurDefaultBorder(el: HTMLElement) {
  el.style.borderColor = colors.border
  el.style.background = 'rgba(255,255,255,0.04)'
}

export { accentAlpha, colors, radii }
