'use client'

import { useState, type ReactNode } from 'react'
import { colors } from '@/lib/design-tokens'
import { detailSectionRule } from './thread-detail-shared'
import { labelStyle } from './thread-home-shared'

type Props = {
  count: number
  defaultExpanded?: boolean
  children: ReactNode
}

export default function ThreadEvidenceAccordion({
  count,
  defaultExpanded = false,
  children,
}: Props) {
  const [expanded, setExpanded] = useState(defaultExpanded || count <= 3)

  return (
    <section style={detailSectionRule}>
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          width: '100%',
          padding: 0,
          border: 'none',
          background: 'transparent',
          cursor: 'pointer',
          textAlign: 'left',
        }}
      >
        <span style={labelStyle}>
          Evidence{count > 0 ? ` · ${count}` : ''}
        </span>
        <span
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: colors.slate,
          }}
        >
          {expanded ? 'Collapse' : 'Expand all'}
        </span>
      </button>
      {expanded ? (
        <div style={{ marginTop: 16 }}>{children}</div>
      ) : count > 0 ? (
        <p
          style={{
            margin: '12px 0 0',
            fontFamily: 'Inter, sans-serif',
            fontSize: 13,
            color: colors.slateMuted,
          }}
        >
          {count} capture{count === 1 ? '' : 's'} in this arc — expand to review roles and
          connections.
        </p>
      ) : null}
    </section>
  )
}
