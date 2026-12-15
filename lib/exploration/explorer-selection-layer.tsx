'use client'

/**
 * Floating actions after a native text selection.
 * Own state + portal so showing the menu does not re-render message bubbles.
 *
 * The browser owns the highlight — we never call removeAllRanges(). Selection
 * and the toolbar clear when the user presses elsewhere (or Escape).
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { colors, mind } from '@/lib/design-tokens'
import type { QuotedSelection } from '@/lib/exploration/session-chat-types'

export type SelectionToolbarAction = 'reply' | 'copy' | 'save'

type ToolbarState = {
  x: number
  y: number
  selection: QuotedSelection
}

type Props = {
  containerRef: React.RefObject<HTMLElement | null>
  enabled?: boolean
  onReply: (selection: QuotedSelection) => void
  onCopy: (selection: QuotedSelection) => void | Promise<void>
  onSave: (selection: QuotedSelection) => void | Promise<void>
}

/** Ignore dismiss right after show — touch devices fire a ghost mouse pointerdown. */
const DISMISS_GRACE_MS = 450

function findMessageContext(
  node: Node | null,
  container: HTMLElement
): { messageIndex: number; role: 'user' | 'assistant' } | null {
  let el = node instanceof HTMLElement ? node : node?.parentElement ?? null
  while (el && el !== container) {
    const indexRaw = el.dataset.messageIndex
    const role = el.dataset.messageRole
    if (indexRaw != null && (role === 'user' || role === 'assistant')) {
      const messageIndex = Number(indexRaw)
      if (!Number.isNaN(messageIndex)) return { messageIndex, role }
    }
    el = el.parentElement
  }
  return null
}

function findMessageBody(node: Node | null, container: HTMLElement): HTMLElement | null {
  let el = node instanceof HTMLElement ? node : node?.parentElement ?? null
  while (el && el !== container) {
    if (el.dataset.messageBody === 'true') return el
    el = el.parentElement
  }
  return null
}

function readQuotedSelection(
  container: HTMLElement
): (QuotedSelection & { x: number; y: number }) | null {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null

  const text = selection.toString().trim()
  if (text.length < 2) return null

  const range = selection.getRangeAt(0)
  if (!container.contains(range.commonAncestorContainer)) return null

  const startBody = findMessageBody(range.startContainer, container)
  const endBody = findMessageBody(range.endContainer, container)
  if (!startBody || !endBody || startBody !== endBody) return null

  const context = findMessageContext(range.commonAncestorContainer, container)
  if (!context) return null

  const rect = range.getBoundingClientRect()
  if (!rect.width && !rect.height) return null

  return {
    text,
    messageIndex: context.messageIndex,
    role: context.role,
    x: rect.left + rect.width / 2,
    y: Math.max(8, rect.top - 8),
  }
}

const ACTIONS: Array<{ id: SelectionToolbarAction; label: string }> = [
  { id: 'reply', label: 'Reply' },
  { id: 'copy', label: 'Copy' },
  { id: 'save', label: 'Save to graph' },
]

export default function ExplorerSelectionLayer({
  containerRef,
  enabled = true,
  onReply,
  onCopy,
  onSave,
}: Props) {
  const [toolbar, setToolbar] = useState<ToolbarState | null>(null)
  const [mounted, setMounted] = useState(false)
  const ignoreDismissUntilRef = useRef(0)

  useEffect(() => {
    setMounted(true)
  }, [])

  const hide = useCallback(() => setToolbar(null), [])

  useEffect(() => {
    if (!enabled) {
      hide()
      return
    }

    const handlePointerUp = () => {
      window.requestAnimationFrame(() => {
        const container = containerRef.current
        if (!container) return
        const next = readQuotedSelection(container)
        if (!next) return
        ignoreDismissUntilRef.current = Date.now() + DISMISS_GRACE_MS
        setToolbar({
          x: next.x,
          y: next.y,
          selection: {
            text: next.text,
            messageIndex: next.messageIndex,
            role: next.role,
          },
        })
      })
    }

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (target.closest('[data-selection-toolbar="true"]')) return
      // Let the user keep the highlight until a real click elsewhere —
      // skip ghost clicks that fire right after touch/mouse selection ends.
      if (Date.now() < ignoreDismissUntilRef.current) return
      setToolbar(null)
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hide()
    }

    document.addEventListener('pointerup', handlePointerUp)
    document.addEventListener('pointerdown', handlePointerDown, true)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerup', handlePointerUp)
      document.removeEventListener('pointerdown', handlePointerDown, true)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [containerRef, enabled, hide])

  const runAction = useCallback(
    async (action: SelectionToolbarAction) => {
      if (!toolbar) return
      const { selection } = toolbar
      if (action === 'reply') onReply(selection)
      else if (action === 'copy') await onCopy(selection)
      else await onSave(selection)
      // Hide the menu only — leave the native highlight until the user
      // presses elsewhere (focusing the composer also clears it naturally).
      hide()
    },
    [toolbar, onReply, onCopy, onSave, hide]
  )

  if (!mounted) return null

  return createPortal(
    <AnimatePresence>
      {toolbar && (
        <motion.div
          key="explorer-selection-toolbar"
          initial={{ opacity: 0, y: 6, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 4, scale: 0.96 }}
          transition={{ duration: 0.15 }}
          data-selection-toolbar="true"
          onMouseDown={(e) => e.preventDefault()}
          style={{
            position: 'fixed',
            left: toolbar.x,
            top: toolbar.y,
            transform: 'translate(-50%, -100%)',
            zIndex: 1000,
            display: 'flex',
            gap: 4,
            padding: '4px 6px',
            borderRadius: 8,
            border: '0.5px solid rgba(255,255,255,0.14)',
            background: 'rgba(14, 10, 28, 0.94)',
            backdropFilter: 'blur(16px)',
            WebkitBackdropFilter: 'blur(16px)',
            boxShadow: '0 8px 32px rgba(0,0,0,0.45)',
          }}
        >
          {ACTIONS.map((action) => (
            <button
              key={action.id}
              type="button"
              onClick={() => void runAction(action.id)}
              style={{
                padding: '5px 10px',
                borderRadius: 6,
                border: 'none',
                background:
                  action.id === 'reply'
                    ? `rgba(${colors.accentRgb}, 0.18)`
                    : 'rgba(255,255,255,0.06)',
                color: action.id === 'reply' ? colors.accentLight : mind.grey,
                fontSize: 11,
                fontFamily: 'Inter, sans-serif',
                fontWeight: 500,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {action.label}
            </button>
          ))}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  )
}
