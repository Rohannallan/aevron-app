'use client'

import type { ReactNode } from 'react'
import { accentAlpha, colors, radii } from '@/lib/design-tokens'
import { SETTINGS_SECTIONS, type DirtyBySection, type SettingsSection } from './settings-types'

function IconUser({ color }: { color: string }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  )
}

function IconVoice({ color }: { color: string }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" x2="12" y1="19" y2="22" />
    </svg>
  )
}

function IconPrefs({ color }: { color: string }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <line x1="4" x2="4" y1="21" y2="14" />
      <line x1="4" x2="4" y1="10" y2="3" />
      <line x1="12" x2="12" y1="21" y2="12" />
      <line x1="12" x2="12" y1="8" y2="3" />
      <line x1="20" x2="20" y1="21" y2="16" />
      <line x1="20" x2="20" y1="12" y2="3" />
      <line x1="2" x2="6" y1="14" y2="14" />
      <line x1="10" x2="14" y1="8" y2="8" />
      <line x1="18" x2="22" y1="16" y2="16" />
    </svg>
  )
}

function IconLang({ color }: { color: string }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <path d="M2 12h20" />
      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
    </svg>
  )
}

function IconImport({ color }: { color: string }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" x2="12" y1="15" y2="3" />
    </svg>
  )
}

function IconModel({ color }: { color: string }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3a7 7 0 0 0-4 12.7V19a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-3.3A7 7 0 0 0 12 3Z" />
      <path d="M9 22h6" />
      <path d="M10 12h4" />
    </svg>
  )
}

function IconAccess({ color }: { color: string }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="8" cy="15" r="4" />
      <path d="M11.5 12.5 20 4" />
      <path d="M16 4h4v4" />
      <path d="M15 9l2 2" />
    </svg>
  )
}

function IconHelp({ color }: { color: string }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
      <line x1="12" x2="12.01" y1="17" y2="17" />
    </svg>
  )
}

const SECTION_ICONS: Record<SettingsSection, (props: { color: string }) => ReactNode> = {
  profile: (p) => <IconUser {...p} />,
  voice: (p) => <IconVoice {...p} />,
  preferences: (p) => <IconPrefs {...p} />,
  language: (p) => <IconLang {...p} />,
  import: (p) => <IconImport {...p} />,
  model: (p) => <IconModel {...p} />,
  access: (p) => <IconAccess {...p} />,
  help: (p) => <IconHelp {...p} />,
}

type Props = {
  active: SettingsSection
  dirtyBySection: DirtyBySection
  onSelect: (section: SettingsSection) => void
  displayName?: string
}

export default function SettingsNav({
  active,
  dirtyBySection,
  onSelect,
  displayName,
}: Props) {
  const initial = (displayName?.trim()?.[0] ?? 'A').toUpperCase()

  return (
    <>
      <nav className="settings-nav-desktop" aria-label="Settings sections">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '4px 8px 16px',
            marginBottom: 4,
            borderBottom: `1px solid ${accentAlpha(0.1)}`,
          }}
        >
          <div
            style={{
              width: 28,
              height: 28,
              borderRadius: '50%',
              background: accentAlpha(0.15),
              border: `1px solid ${accentAlpha(0.3)}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: 'Inter, sans-serif',
              fontSize: 12,
              fontWeight: 600,
              color: colors.accentLight,
              flexShrink: 0,
            }}
          >
            {initial}
          </div>
          <div style={{ minWidth: 0 }}>
            <p
              style={{
                margin: 0,
                fontFamily: 'Inter, sans-serif',
                fontSize: 13,
                fontWeight: 500,
                color: colors.foreground,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {displayName?.trim() || 'Your account'}
            </p>
            <p
              style={{
                margin: '2px 0 0',
                fontFamily: 'Inter, sans-serif',
                fontSize: 11,
                color: colors.slateMuted,
              }}
            >
              Settings
            </p>
          </div>
        </div>

        <ul
          style={{
            listStyle: 'none',
            margin: 0,
            padding: '8px 0 0',
            display: 'flex',
            flexDirection: 'column',
            gap: 1,
          }}
        >
          {SETTINGS_SECTIONS.map((item) => {
            const isActive = active === item.id
            const dirty =
              item.id in dirtyBySection &&
              dirtyBySection[item.id as keyof DirtyBySection]
            const color = isActive ? colors.accentLight : colors.foregroundSubtle
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onSelect(item.id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    width: '100%',
                    height: 34,
                    padding: '0 10px',
                    borderRadius: radii.sm,
                    border: 'none',
                    borderLeft: isActive ? `2px solid ${colors.accent}` : '2px solid transparent',
                    background: isActive ? accentAlpha(0.12) : 'transparent',
                    color,
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 13,
                    fontWeight: isActive ? 500 : 400,
                    cursor: 'pointer',
                    textAlign: 'left',
                    transition: 'background 120ms, color 120ms',
                  }}
                  onMouseEnter={(e) => {
                    if (!isActive) {
                      e.currentTarget.style.background = 'rgba(255,255,255,0.05)'
                      e.currentTarget.style.color = 'rgba(232, 232, 242, 0.85)'
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!isActive) {
                      e.currentTarget.style.background = 'transparent'
                      e.currentTarget.style.color = colors.foregroundSubtle
                    }
                  }}
                >
                  <span style={{ display: 'flex', flexShrink: 0, opacity: isActive ? 1 : 0.75 }}>
                    {SECTION_ICONS[item.id]({ color })}
                  </span>
                  <span style={{ flex: 1 }}>{item.label}</span>
                  {dirty ? (
                    <span
                      aria-label="Unsaved changes"
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        background: colors.accentLight,
                        flexShrink: 0,
                      }}
                    />
                  ) : null}
                </button>
              </li>
            )
          })}
        </ul>
      </nav>

      <nav className="settings-nav-mobile" aria-label="Settings sections">
        <div
          style={{
            display: 'flex',
            gap: 6,
            overflowX: 'auto',
            paddingBottom: 2,
            WebkitOverflowScrolling: 'touch',
          }}
        >
          {SETTINGS_SECTIONS.map((item) => {
            const isActive = active === item.id
            const dirty =
              item.id in dirtyBySection &&
              dirtyBySection[item.id as keyof DirtyBySection]
            const color = isActive ? colors.accentLight : colors.slateMuted
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                style={{
                  flexShrink: 0,
                  height: 34,
                  padding: '0 12px',
                  borderRadius: radii.sm,
                  border: isActive ? `1px solid ${accentAlpha(0.35)}` : `1px solid ${colors.border}`,
                  background: isActive ? accentAlpha(0.14) : 'rgba(255,255,255,0.04)',
                  color,
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  fontWeight: 500,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                {SECTION_ICONS[item.id]({ color })}
                {item.label}
                {dirty ? (
                  <span
                    style={{
                      width: 5,
                      height: 5,
                      borderRadius: '50%',
                      background: colors.accentLight,
                    }}
                  />
                ) : null}
              </button>
            )
          })}
        </div>
      </nav>
    </>
  )
}
