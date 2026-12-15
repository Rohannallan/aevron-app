'use client'

import { useEffect, useLayoutEffect, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { variants } from '@/lib/animation-config'
import { colors, glass, radii } from '@/lib/design-tokens'
import type { IdeaData } from './types'

type Props = {
  anchorRef: RefObject<HTMLElement | null>
  open: boolean
  query: string
  results: IdeaData[]
  loading: boolean
  onSelect: (idea: IdeaData) => void
  onDismiss: () => void
}

type Coords = {
  left: number
  top: number
  width: number
}

export default function SearchDropdown({
  anchorRef,
  open,
  query,
  results,
  loading,
  onSelect,
}: Props) {
  const [coords, setCoords] = useState<Coords | null>(null)
  const isEmpty = query.length > 2 && results.length === 0 && !loading

  const updatePosition = () => {
    const el = anchorRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    setCoords({
      left: rect.left,
      top: rect.bottom + 6,
      width: rect.width,
    })
  }

  useLayoutEffect(() => {
    if (!open) return
    updatePosition()
  }, [open, anchorRef, query, results.length])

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

  return createPortal(
    <AnimatePresence>
      <motion.div
        key="search-dropdown"
        role="listbox"
        aria-label="Search results"
        initial={variants.dropdown.initial}
        animate={variants.dropdown.animate}
        exit={variants.dropdown.exit}
        transition={variants.dropdown.transition}
        style={{
          position: 'fixed',
          left: coords.left,
          top: coords.top,
          width: coords.width,
          zIndex: 70,
          transformOrigin: 'top center',
          ...glass.modal,
          border: `1px solid rgba(${colors.accentRgb}, 0.15)`,
          borderRadius: radii.lg,
          overflow: 'hidden',
        }}
      >
        {isEmpty ? (
          <div
            style={{
              padding: '20px 16px',
              textAlign: 'center',
              color: colors.foregroundSubtle,
              fontSize: 12,
            }}
          >
            No thoughts found for &ldquo;{query}&rdquo;
          </div>
        ) : (
          <>
            {results.slice(0, 6).map((idea) => (
              <button
                key={idea.id}
                type="button"
                role="option"
                onMouseDown={(e) => {
                  e.preventDefault()
                  onSelect(idea)
                }}
                style={{
                  display: 'block',
                  width: '100%',
                  padding: '12px 16px',
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'background 150ms',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = `rgba(${colors.accentRgb}, 0.08)`
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'transparent'
                }}
              >
                <p
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 13,
                    fontWeight: 500,
                    color: colors.foreground,
                    margin: 0,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {idea.raw_content}
                </p>
                <p
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 12,
                    color: colors.foregroundSubtle,
                    margin: '2px 0 0',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {idea.raw_content.slice(0, 60)}
                </p>
              </button>
            ))}

            {loading && (
              <div
                style={{
                  height: 3,
                  margin: '0 16px 8px',
                  display: 'flex',
                  justifyContent: 'center',
                }}
              >
                <div
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: `rgba(${colors.accentRgb}, 0.4)`,
                    animation: 'searchPulse 1.2s ease-in-out infinite',
                  }}
                />
              </div>
            )}
          </>
        )}

        <style>{`
          @keyframes searchPulse {
            0%, 100% { opacity: 0.3; transform: scale(0.8); }
            50% { opacity: 1; transform: scale(1.2); }
          }
        `}</style>
      </motion.div>
    </AnimatePresence>,
    document.body,
  )
}
