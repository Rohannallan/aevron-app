'use client'

import { colors } from '@/lib/design-tokens'

/** Subtle cue for user-formed / pinned / entity connections. */
export default function ConnectionOriginBadge({
  origin,
  userPinned,
  relationshipType,
}: {
  origin?: string | null
  userPinned?: boolean
  relationshipType?: string | null
}) {
  const isEntity = relationshipType === 'entity_linked'
  const isUser = origin === 'user' && !isEntity
  if (!isUser && !userPinned && !isEntity) return null

  const label = isEntity ? 'Entity' : isUser ? 'You linked' : 'Pinned'

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        marginLeft: 6,
        padding: '1px 6px',
        borderRadius: 4,
        fontFamily: 'Inter, sans-serif',
        fontSize: 9,
        letterSpacing: '0.04em',
        textTransform: 'uppercase',
        color: `rgba(${colors.accentRgb}, 0.95)`,
        background: `rgba(${colors.accentRgb}, 0.12)`,
        border: `1px solid rgba(${colors.accentRgb}, 0.22)`,
        verticalAlign: 'middle',
        flexShrink: 0,
      }}
    >
      {label}
    </span>
  )
}
