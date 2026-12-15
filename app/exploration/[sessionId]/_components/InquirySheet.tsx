'use client'

import { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { variants } from '@/lib/animation-config'
import { colors, glass, mind } from '@/lib/design-tokens'
import type { InquirySnapshot } from '@/lib/exploration/inquiry-snapshot'
import InquiryLedgerPanel from './InquiryLedgerPanel'

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea, input, select, summary, [tabindex]:not([tabindex="-1"])'

function focusableWithin(root: HTMLElement | null): HTMLElement[] {
  if (!root) return []
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => el.offsetParent !== null || el === document.activeElement
  )
}

/**
 * Mobile-only bottom sheet for the inquiry ledger. Own class name so the
 * `.exploration-graph-panel { display: none }` mobile rule cannot hide it.
 */
export default function InquirySheet({
  open,
  onClose,
  sessionId,
  snapshot,
  isSending,
  currentTurn,
}: {
  open: boolean
  onClose: () => void
  sessionId: string
  snapshot: InquirySnapshot
  isSending: boolean
  currentTurn: number
}) {
  const cardRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()

  useEffect(() => {
    if (!open) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const focusTimer = window.setTimeout(() => closeRef.current?.focus(), 0)

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }
      if (event.key !== 'Tab') return
      const items = focusableWithin(cardRef.current)
      if (!items.length) {
        event.preventDefault()
        return
      }
      const first = items[0]!
      const last = items[items.length - 1]!
      const active = document.activeElement
      if (!cardRef.current?.contains(active)) {
        event.preventDefault()
        ;(event.shiftKey ? last : first).focus()
        return
      }
      if (event.shiftKey && active === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.clearTimeout(focusTimer)
      document.removeEventListener('keydown', onKeyDown, true)
      opener?.focus()
    }
  }, [open, onClose])

  // The stage only renders this after measuring the viewport, so there is no
  // server pass to guard against beyond the document check itself.
  if (typeof document === 'undefined') return null

  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            className="connections-sheet-overlay"
            onClick={onClose}
            aria-hidden
            initial={variants.backdrop.initial}
            animate={variants.backdrop.animate}
            exit={variants.backdrop.exit}
            transition={variants.backdrop.transition}
            style={{ ...glass.overlay, position: 'fixed', inset: 0, zIndex: 80 }}
          />
          <div
            className="connections-sheet-positioner"
            style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 81 }}
          >
            <motion.div
              ref={cardRef}
              className="connections-sheet-card exploration-inquiry-sheet purple-scroll"
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              initial={{ opacity: 0, y: 28 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 28 }}
              transition={{ duration: 0.24, ease: [0.25, 0.1, 0.25, 1] }}
              style={{
                ...glass.elevated,
                border: `1px solid rgba(${colors.accentRgb}, 0.15)`,
                boxShadow: '0 -8px 32px rgba(0,0,0,0.5)',
                padding: '0 18px',
              }}
            >
              <div className="connections-sheet-handle" aria-hidden />
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '4px 0 12px',
                }}
              >
                <h2
                  id={titleId}
                  style={{ ...mind.label, margin: 0, color: colors.foreground }}
                >
                  Inquiry
                </h2>
                <button
                  ref={closeRef}
                  type="button"
                  onClick={onClose}
                  style={{
                    minWidth: 44,
                    minHeight: 44,
                    border: 'none',
                    background: 'transparent',
                    color: colors.foregroundMuted,
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 13,
                    cursor: 'pointer',
                  }}
                >
                  Close
                </button>
              </div>
              <InquiryLedgerPanel
                key={sessionId}
                sessionId={sessionId}
                initialSnapshot={snapshot}
                isSending={isSending}
                currentTurn={currentTurn}
              />
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>,
    document.body
  )
}
