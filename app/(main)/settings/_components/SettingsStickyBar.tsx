'use client'

import { accentAlpha, colors } from '@/lib/design-tokens'
import { accentButton, ghostButton } from './settings-styles'

type Props = {
  visible: boolean
  saving: boolean
  error: string | null
  statusMessage: string | null
  onDiscard: () => void
  onSave: () => void
  embedded?: boolean
}

export default function SettingsStickyBar({
  visible,
  saving,
  error,
  statusMessage,
  onDiscard,
  onSave,
  embedded = false,
}: Props) {
  if (!visible && !error && !statusMessage) return null

  return (
    <div
      className={embedded ? 'settings-panel-footer' : 'settings-sticky-bar'}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 16,
        padding: embedded ? '12px 28px' : '14px 40px',
        background: embedded ? accentAlpha(0.04) : 'rgba(13, 13, 20, 0.92)',
        borderTop: `1px solid ${accentAlpha(0.12)}`,
        ...(embedded
          ? { flexShrink: 0 }
          : {
              position: 'fixed' as const,
              bottom: 0,
              right: 0,
              zIndex: 30,
              backdropFilter: 'blur(16px)',
              WebkitBackdropFilter: 'blur(16px)',
              boxShadow: '0 -8px 32px rgba(0,0,0,0.35)',
            }),
      }}
    >
      <div style={{ minWidth: 0, flex: 1 }}>
        {error ? (
          <p style={{ margin: 0, fontFamily: 'Inter, sans-serif', fontSize: 13, color: colors.danger }}>
            {error}
          </p>
        ) : statusMessage && !visible ? (
          <p
            style={{
              margin: 0,
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              color: colors.accentLight,
            }}
          >
            {statusMessage}
          </p>
        ) : (
          <p style={{ margin: 0, fontFamily: 'Inter, sans-serif', fontSize: 13, color: colors.slate }}>
            {visible ? 'Unsaved changes' : statusMessage}
          </p>
        )}
      </div>

      {visible ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          <button
            type="button"
            onClick={onDiscard}
            disabled={saving}
            style={{
              ...ghostButton,
              opacity: saving ? 0.55 : 1,
              cursor: saving ? 'not-allowed' : 'pointer',
            }}
            onMouseEnter={(e) => {
              if (!saving) e.currentTarget.style.background = 'rgba(255,255,255,0.06)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent'
            }}
          >
            Discard
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={saving}
            style={{
              ...accentButton,
              opacity: saving ? 0.6 : 1,
              cursor: saving ? 'not-allowed' : 'pointer',
            }}
            onMouseEnter={(e) => {
              if (!saving) {
                e.currentTarget.style.background = accentAlpha(0.22)
                e.currentTarget.style.borderColor = accentAlpha(0.45)
              }
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = accentAlpha(0.14)
              e.currentTarget.style.borderColor = accentAlpha(0.3)
            }}
          >
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      ) : null}
    </div>
  )
}
