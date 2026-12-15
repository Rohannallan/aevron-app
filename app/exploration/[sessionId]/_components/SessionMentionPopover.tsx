'use client'

import { useEffect, useLayoutEffect, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { SessionMentionKind } from '@/lib/exploration/session-attachments'

export type SessionMentionOption = {
  kind: SessionMentionKind
  id: string
  label: string
  detail?: string
}

type Props = {
  open: boolean
  query: string
  options: SessionMentionOption[]
  loading: boolean
  activeIndex: number
  anchorRef: RefObject<HTMLElement | null>
  onSelect: (option: SessionMentionOption) => void
  onHoverIndex: (index: number) => void
}

function kindLabel(kind: SessionMentionKind): string {
  if (kind === 'idea') return 'Idea'
  if (kind === 'thread') return 'Thread'
  if (kind === 'session') return 'Session'
  return 'Entity'
}

export function SessionMentionPopover({
  open,
  query,
  options,
  loading,
  activeIndex,
  anchorRef,
  onSelect,
  onHoverIndex,
}: Props) {
  const [coords, setCoords] = useState<{ top: number; left: number; width: number } | null>(null)

  useLayoutEffect(() => {
    if (!open) return
    const el = anchorRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    setCoords({
      top: rect.bottom + 6,
      left: rect.left,
      width: Math.max(rect.width, 280),
    })
  }, [open, query, anchorRef])

  useEffect(() => {
    if (!open) return
    const onScroll = () => {
      const el = anchorRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      setCoords({
        top: rect.bottom + 6,
        left: rect.left,
        width: Math.max(rect.width, 280),
      })
    }
    window.addEventListener('scroll', onScroll, true)
    return () => window.removeEventListener('scroll', onScroll, true)
  }, [open, anchorRef])

  if (!open || !coords || typeof document === 'undefined') return null

  return createPortal(
    <div
      role="listbox"
      aria-label="Pin from graph"
      style={{
        position: 'fixed',
        top: coords.top,
        left: coords.left,
        width: Math.min(coords.width, 420),
        maxHeight: 280,
        overflowY: 'auto',
        zIndex: 80,
        borderRadius: 10,
        border: '1px solid rgba(255,255,255,0.1)',
        background: 'rgba(12, 10, 22, 0.96)',
        boxShadow: '0 16px 40px rgba(0,0,0,0.45)',
      }}
    >
      {loading && options.length === 0 ? (
        <p style={{ margin: 0, padding: '10px 12px', fontSize: 12, color: 'rgba(255,255,255,0.4)', fontFamily: 'Inter, sans-serif' }}>
          Searching…
        </p>
      ) : null}
      {!loading && options.length === 0 ? (
        <p style={{ margin: 0, padding: '10px 12px', fontSize: 12, color: 'rgba(255,255,255,0.4)', fontFamily: 'Inter, sans-serif' }}>
          No matches for @{query || '…'}
        </p>
      ) : null}
      {options.map((option, index) => (
        <button
          key={`${option.kind}-${option.id}`}
          type="button"
          role="option"
          aria-selected={index === activeIndex}
          onMouseEnter={() => onHoverIndex(index)}
          onMouseDown={(e) => {
            e.preventDefault()
            onSelect(option)
          }}
          style={{
            display: 'flex',
            width: '100%',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '9px 12px',
            border: 'none',
            background: index === activeIndex ? 'rgba(139,92,246,0.18)' : 'transparent',
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          <span
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              color: '#e8e8f2',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            @{option.label}
          </span>
          <span
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 10,
              color: 'rgba(232,232,242,0.4)',
              flexShrink: 0,
            }}
          >
            {kindLabel(option.kind)}
          </span>
        </button>
      ))}
    </div>,
    document.body
  )
}
