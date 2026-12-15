'use client'

import type { CSSProperties } from 'react'
import Link from 'next/link'
import { accentAlpha, colors } from '@/lib/design-tokens'
import { fieldHelp, fieldLabel, panelSubtitle, panelTitle } from '../settings-styles'

const rowButton: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  width: '100%',
  padding: '16px 0',
  border: 'none',
  borderBottom: `1px solid ${accentAlpha(0.08)}`,
  background: 'none',
  cursor: 'pointer',
  textAlign: 'left',
  fontFamily: 'Inter, sans-serif',
}

type Props = {
  pending: boolean
  error: string | null
  onReplayWalkthrough: () => void
}

export default function HelpPanel({ pending, error, onReplayWalkthrough }: Props) {
  return (
    <section>
      <h1 style={panelTitle}>Help</h1>
      <p style={panelSubtitle}>Revisit the introduction or replay the dashboard walkthrough.</p>

      <Link
        href="/dashboard?view_introduction=1"
        prefetch={false}
        style={{ ...rowButton, textDecoration: 'none' }}
      >
        <div>
          <p style={{ ...fieldLabel, marginBottom: 2, color: colors.foreground }}>View introduction</p>
          <p style={fieldHelp}>Open the product introduction on the dashboard</p>
        </div>
        <span style={{ color: colors.accentLight, fontSize: 16 }}>→</span>
      </Link>

      <button
        type="button"
        onClick={onReplayWalkthrough}
        disabled={pending}
        style={{
          ...rowButton,
          borderBottom: 'none',
          opacity: pending ? 0.55 : 1,
          cursor: pending ? 'default' : 'pointer',
        }}
      >
        <div>
          <p style={{ ...fieldLabel, marginBottom: 2, color: colors.foreground }}>
            {pending ? 'Starting walkthrough…' : 'Replay walkthrough'}
          </p>
          <p style={fieldHelp}>Reset walkthrough progress and start again</p>
        </div>
        <span style={{ color: colors.accentLight, fontSize: 16 }}>→</span>
      </button>

      {error ? (
        <p
          style={{
            margin: '12px 0 0',
            fontSize: 13,
            color: colors.danger,
            fontFamily: 'Inter, sans-serif',
          }}
        >
          {error}
        </p>
      ) : null}
    </section>
  )
}
