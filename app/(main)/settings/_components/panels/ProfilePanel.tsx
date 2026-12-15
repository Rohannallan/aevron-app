'use client'

import { accentAlpha, colors } from '@/lib/design-tokens'
import {
  blurDefaultBorder,
  fieldHelp,
  fieldLabel,
  focusAccentBorder,
  inputBase,
  panelSubtitle,
  panelTitle,
} from '../settings-styles'

type Props = {
  displayName: string
  onChange: (value: string) => void
}

export default function ProfilePanel({ displayName, onChange }: Props) {
  const initial = (displayName.trim()[0] ?? 'A').toUpperCase()

  return (
    <section>
      <h1 style={panelTitle}>Profile</h1>
      <p style={panelSubtitle}>How Aevron addresses you across the product.</p>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 14,
          marginBottom: 24,
        }}
      >
        <div
          style={{
            width: 48,
            height: 48,
            borderRadius: '50%',
            background: accentAlpha(0.15),
            border: `1px solid ${accentAlpha(0.3)}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontFamily: 'Inter, sans-serif',
            fontSize: 18,
            fontWeight: 600,
            color: colors.accentLight,
          }}
        >
          {initial}
        </div>
        <div>
          <p
            style={{
              margin: 0,
              fontFamily: 'Inter, sans-serif',
              fontSize: 14,
              fontWeight: 500,
              color: colors.foreground,
            }}
          >
            {displayName.trim() || 'Your name'}
          </p>
          <p style={{ ...fieldHelp, margin: '2px 0 0' }}>Shown in greetings and notifications</p>
        </div>
      </div>

      <div>
        <label htmlFor="settings-display-name" style={fieldLabel}>
          What should Aevron call you?
        </label>
        <input
          id="settings-display-name"
          type="text"
          value={displayName}
          onChange={(e) => onChange(e.target.value)}
          placeholder="First name or nickname"
          autoComplete="given-name"
          required
          style={inputBase}
          onFocus={(e) => focusAccentBorder(e.currentTarget)}
          onBlur={(e) => blurDefaultBorder(e.currentTarget)}
        />
      </div>
    </section>
  )
}
