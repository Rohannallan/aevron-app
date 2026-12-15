'use client'

import { useEffect, useLayoutEffect, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { EntityRow, EntityType } from '@/lib/entities/types'

export type EntityMentionOption = Pick<EntityRow, 'id' | 'name' | 'entity_type'>

type Props = {
  open: boolean
  query: string
  suggested: EntityMentionOption[]
  matches: EntityMentionOption[]
  loading: boolean
  activeIndex: number
  anchorRef: RefObject<HTMLElement | null>
  onSelect: (entity: EntityMentionOption) => void
  onCreate: (name: string) => void
  onHoverIndex: (index: number) => void
}

function typeLabel(type: EntityType | string): string {
  return type
}

function EntityRowButton({
  entity,
  active,
  index,
  onSelect,
  onHoverIndex,
}: {
  entity: EntityMentionOption
  active: boolean
  index: number
  onSelect: (entity: EntityMentionOption) => void
  onHoverIndex: (index: number) => void
}) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={active}
      onMouseEnter={() => onHoverIndex(index)}
      onMouseDown={(e) => {
        e.preventDefault()
        onSelect(entity)
      }}
      style={{
        display: 'flex',
        width: '100%',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        padding: '9px 12px',
        border: 'none',
        background: active ? 'rgba(139,92,246,0.18)' : 'transparent',
        cursor: 'pointer',
        textAlign: 'left',
      }}
    >
      <span
        style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 13,
          color: '#e8e8f2',
        }}
      >
        @{entity.name}
      </span>
      <span
        style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 11,
          color: 'rgba(232,232,242,0.4)',
          textTransform: 'capitalize',
        }}
      >
        {typeLabel(entity.entity_type)}
      </span>
    </button>
  )
}

function SectionLabel({ children }: { children: string }) {
  return (
    <div
      style={{
        padding: '8px 12px 4px',
        fontFamily: 'Inter, sans-serif',
        fontSize: 10,
        fontWeight: 600,
        letterSpacing: '0.06em',
        textTransform: 'uppercase',
        color: 'rgba(232,232,242,0.35)',
      }}
    >
      {children}
    </div>
  )
}

type Coords = { left: number; top: number; width: number; placeAbove: boolean }

export function EntityMentionPopover({
  open,
  query,
  suggested,
  matches,
  loading,
  activeIndex,
  anchorRef,
  onSelect,
  onCreate,
  onHoverIndex,
}: Props) {
  const [coords, setCoords] = useState<Coords | null>(null)

  const updatePosition = () => {
    const el = anchorRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const placeAbove = rect.top > 220
    setCoords({
      left: rect.left,
      top: placeAbove ? rect.top - 8 : rect.bottom + 6,
      width: rect.width,
      placeAbove,
    })
  }

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null)
      return
    }
    updatePosition()
  }, [open, anchorRef, query, suggested.length, matches.length])

  useEffect(() => {
    if (!open) return
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [open, anchorRef])

  if (typeof document === 'undefined' || !open || coords === null) return null

  const trimmed = query.trim()
  const allResults = [...suggested, ...matches]
  const exactMatch = allResults.some(
    (r) => r.name.toLowerCase() === trimmed.toLowerCase()
  )
  const showCreate = trimmed.length > 0 && !exactMatch
  const createIndex = allResults.length

  return createPortal(
    <div
      role="listbox"
      aria-label="Entity mentions"
      style={{
        position: 'fixed',
        left: coords.left,
        ...(coords.placeAbove
          ? { bottom: window.innerHeight - coords.top, top: 'auto' }
          : { top: coords.top, bottom: 'auto' }),
        width: Math.min(coords.width, 420),
        zIndex: 200,
        maxHeight: 260,
        overflowY: 'auto',
        background: 'rgba(18, 18, 28, 0.98)',
        border: '1px solid rgba(255,255,255,0.12)',
        borderRadius: 10,
        boxShadow: '0 12px 40px rgba(0,0,0,0.55)',
        backdropFilter: 'blur(12px)',
      }}
    >
      {loading && allResults.length === 0 ? (
        <div
          style={{
            padding: '10px 12px',
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: 'rgba(232,232,242,0.45)',
          }}
        >
          Searching…
        </div>
      ) : null}

      {!loading && allResults.length === 0 && !showCreate ? (
        <div
          style={{
            padding: '10px 12px',
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: 'rgba(232,232,242,0.45)',
          }}
        >
          Type a name to create an entity
        </div>
      ) : null}

      {suggested.length > 0 ? (
        <>
          <SectionLabel>Suggested</SectionLabel>
          {suggested.map((entity, index) => (
            <EntityRowButton
              key={`s-${entity.id}`}
              entity={entity}
              active={index === activeIndex}
              index={index}
              onSelect={onSelect}
              onHoverIndex={onHoverIndex}
            />
          ))}
        </>
      ) : null}

      {matches.length > 0 ? (
        <>
          <SectionLabel>{suggested.length > 0 ? 'Matches' : 'Entities'}</SectionLabel>
          {matches.map((entity, i) => {
            const index = suggested.length + i
            return (
              <EntityRowButton
                key={`m-${entity.id}`}
                entity={entity}
                active={index === activeIndex}
                index={index}
                onSelect={onSelect}
                onHoverIndex={onHoverIndex}
              />
            )
          })}
        </>
      ) : null}

      {showCreate ? (
        <button
          type="button"
          role="option"
          aria-selected={activeIndex === createIndex}
          onMouseEnter={() => onHoverIndex(createIndex)}
          onMouseDown={(e) => {
            e.preventDefault()
            onCreate(trimmed)
          }}
          style={{
            display: 'block',
            width: '100%',
            padding: '9px 12px',
            border: 'none',
            borderTop: allResults.length ? '1px solid rgba(255,255,255,0.06)' : 'none',
            background:
              activeIndex === createIndex ? 'rgba(139,92,246,0.18)' : 'transparent',
            cursor: 'pointer',
            textAlign: 'left',
            fontFamily: 'Inter, sans-serif',
            fontSize: 13,
            color: '#c4b5fd',
          }}
        >
          Create “{trimmed}”
        </button>
      ) : null}
    </div>,
    document.body
  )
}

/** Detect @query immediately before the cursor. */
export function detectEntityMentionAtCursor(
  text: string,
  cursor: number
): { start: number; query: string } | null {
  const before = text.slice(0, cursor)
  const match = before.match(/(?:^|[\s([{<"'])@([^\s@]*)$/)
  if (!match) return null
  const query = match[1] ?? ''
  const start = before.length - query.length - 1
  return { start, query }
}
