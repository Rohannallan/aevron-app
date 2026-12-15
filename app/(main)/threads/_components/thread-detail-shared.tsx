'use client'

import type { CSSProperties, ReactNode } from 'react'
import { accentAlpha, colors, glass, radii } from '@/lib/design-tokens'
import { labelStyle } from './thread-home-shared'

export const inquiryGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
  gap: 20,
  marginTop: 24,
}

/** 3-card inquiry layout: know | insights on top, next actions full width below */
export const inquiryGridStyle3: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
  gap: 20,
  marginTop: 28,
}

export function CapturePreviewList({
  items,
}: {
  items: Array<{ label: string; text: string }>
}) {
  if (!items.length) return <CardMuted>Nothing here yet.</CardMuted>
  return (
    <ul
      style={{
        margin: 0,
        padding: 0,
        listStyle: 'none',
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
      }}
    >
      {items.map((item) => (
        <li key={`${item.label}-${item.text.slice(0, 24)}`}>
          <div
            style={{
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              fontSize: 10,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              color: colors.slateMuted,
              marginBottom: 4,
            }}
          >
            {item.label}
          </div>
          <p
            style={{
              margin: 0,
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              lineHeight: 1.55,
              color: colors.bodyAlt,
            }}
          >
            {item.text}
          </p>
        </li>
      ))}
    </ul>
  )
}

export function SectionSubhead({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 10,
        letterSpacing: '0.12em',
        textTransform: 'uppercase',
        color: colors.slateMuted,
        marginBottom: 8,
      }}
    >
      {children}
    </div>
  )
}

export function InquiryGridCard({
  title,
  children,
  footer,
  headerAction,
  spanFull,
}: {
  title: string
  children: ReactNode
  footer?: ReactNode
  headerAction?: ReactNode
  spanFull?: boolean
}) {
  return (
    <section
      style={{
        gridColumn: spanFull ? '1 / -1' : undefined,
        padding: '22px 24px',
        borderRadius: radii.sheet,
        border: '1px solid rgba(255,255,255,0.08)',
        background: 'rgba(16, 14, 28, 0.55)',
        backdropFilter: 'blur(20px)',
        WebkitBackdropFilter: 'blur(20px)',
        boxShadow: '0 12px 40px rgba(0,0,0,0.28)',
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
        overflow: 'hidden',
        minHeight: 0,
      }}
    >
      <div
        aria-hidden
        style={{
          position: 'absolute',
          right: -48,
          top: -48,
          width: 160,
          height: 160,
          borderRadius: '50%',
          background: `radial-gradient(circle, ${accentAlpha(0.1)} 0%, transparent 70%)`,
          pointerEvents: 'none',
        }}
      />
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          marginBottom: 14,
          position: 'relative',
        }}
      >
        <h3 style={{ ...labelStyle, margin: 0 }}>{title}</h3>
        {headerAction ? <div style={{ flexShrink: 0 }}>{headerAction}</div> : null}
      </div>
      <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>{children}</div>
      {footer ? (
        <div
          style={{
            marginTop: 14,
            paddingTop: 12,
            borderTop: `1px solid ${colors.borderFaint}`,
            position: 'relative',
          }}
        >
          {footer}
        </div>
      ) : null}
    </section>
  )
}

export function CardMuted({ children }: { children: ReactNode }) {
  return (
    <p
      style={{
        margin: 0,
        fontFamily: 'Inter, sans-serif',
        fontSize: 13,
        lineHeight: 1.6,
        color: colors.slateMuted,
      }}
    >
      {children}
    </p>
  )
}

export function CardBulletList({ items }: { items: string[] }) {
  if (!items.length) return <CardMuted>Nothing here yet.</CardMuted>
  return (
    <ul
      style={{
        margin: 0,
        padding: 0,
        listStyle: 'none',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      {items.map((item) => (
        <li
          key={item}
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 13,
            lineHeight: 1.5,
            color: colors.bodyAlt,
            paddingLeft: 12,
            borderLeft: `2px solid ${accentAlpha(0.35)}`,
          }}
        >
          {item}
        </li>
      ))}
    </ul>
  )
}

export function MetadataChip({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <div
      style={{
        display: 'inline-flex',
        flexDirection: 'column',
        gap: 2,
        padding: '8px 14px',
        borderRadius: radii.md,
        ...glass.subtle,
        minWidth: 0,
      }}
    >
      <span
        style={{
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          fontSize: 9,
          letterSpacing: '0.12em',
          textTransform: 'uppercase',
          color: `rgba(${colors.accentRgb}, 0.45)`,
        }}
      >
        {label}
      </span>
      <div
        style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 13,
          color: colors.bodyAlt,
          whiteSpace: 'nowrap',
        }}
      >
        {children}
      </div>
    </div>
  )
}

export function PrimaryContinueButton({
  busy,
  onClick,
}: {
  busy: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onClick}
      style={{
        height: 40,
        padding: '0 20px',
        borderRadius: radii.md,
        border: `1px solid ${accentAlpha(0.45)}`,
        background: `linear-gradient(180deg, ${accentAlpha(0.22)} 0%, ${accentAlpha(0.14)} 100%)`,
        color: colors.accentLight,
        fontFamily: 'Inter, sans-serif',
        fontSize: 13,
        fontWeight: 600,
        cursor: busy ? 'wait' : 'pointer',
        opacity: busy ? 0.65 : 1,
        boxShadow: `0 0 20px ${accentAlpha(0.16)}`,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 8,
        flexShrink: 0,
      }}
    >
      {busy ? 'Opening…' : 'Continue exploring'}
    </button>
  )
}

export const overflowMenuPanelStyle: CSSProperties = {
  position: 'absolute',
  top: 'calc(100% + 6px)',
  right: 0,
  zIndex: 50,
  minWidth: 180,
  padding: 6,
  borderRadius: radii.md,
  ...glass.elevated,
  border: `1px solid ${colors.borderStrong}`,
}

/** Detail hero shell — matches list card depth */
export const detailHeroShell: CSSProperties = {
  padding: '28px 30px',
  borderRadius: radii.sheet,
  border: '1px solid rgba(255,255,255,0.08)',
  background: 'rgba(16, 14, 28, 0.55)',
  backdropFilter: 'blur(20px)',
  WebkitBackdropFilter: 'blur(20px)',
  boxShadow: '0 12px 40px rgba(0,0,0,0.28)',
  position: 'relative',
  overflow: 'visible',
}

export const detailSectionRule: CSSProperties = {
  marginTop: 40,
  paddingTop: 28,
  borderTop: `1px solid ${colors.borderFaint}`,
}
