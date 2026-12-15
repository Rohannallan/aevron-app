'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { springs, variants } from '@/lib/animation-config'
import { colors, glass } from '@/lib/design-tokens'

type Props = {
  isOpen: boolean
  onClose: () => void
  children: React.ReactNode
  /** Viewport-fixed (dashboard) or anchored to a positioned parent (graph). */
  position?: 'fixed' | 'absolute'
  zIndexBackdrop?: number
  zIndexPanel?: number
  width?: string | number
  minWidth?: string | number
  maxWidth?: string | number
  panelClassName?: string
  isExpanded?: boolean
  onToggleExpand?: () => void
}

export default function DevelopmentModal({
  isOpen,
  onClose,
  children,
  position = 'fixed',
  zIndexBackdrop = 90,
  zIndexPanel = 100,
  width = 'min(480px, 92vw)',
  minWidth,
  maxWidth,
  panelClassName,
  isExpanded = false,
}: Props) {
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    setMounted(true)
  }, [])

  const content = (
    <AnimatePresence>
      {isOpen && (
        <>
          {!isExpanded && (
            <motion.div
              key="development-modal-backdrop"
              role="presentation"
              onClick={onClose}
              initial={variants.backdrop.initial}
              animate={variants.backdrop.animate}
              exit={variants.backdrop.exit}
              transition={variants.backdrop.transition}
              style={{
                position,
                inset: 0,
                zIndex: zIndexBackdrop,
                ...glass.overlay,
              }}
            />
          )}
          <motion.div
            key="development-modal-sheet"
            layout
            className={panelClassName}
            initial={variants.slideOver.initial}
            animate={variants.slideOver.animate}
            exit={variants.slideOver.exit}
            transition={{
              ...variants.slideOver.transition,
              layout: springs.gentle,
            }}
            style={{
              position,
              top: 0,
              right: isExpanded ? 0 : 0,
              left: isExpanded ? 0 : 'auto',
              height: position === 'fixed' ? '100vh' : '100%',
              width: isExpanded ? '100vw' : width,
              minWidth: isExpanded ? undefined : minWidth,
              maxWidth: isExpanded ? undefined : maxWidth,
              zIndex: zIndexPanel,
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              boxSizing: 'border-box',
              ...glass.modal,
              borderLeft: isExpanded
                ? 'none'
                : `1px solid rgba(${colors.accentRgb}, 0.15)`,
              boxShadow: isExpanded ? 'none' : '-20px 0 60px rgba(0, 0, 0, 0.4)',
            }}
          >
            {children}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )

  // Viewport-fixed panels must escape any positioned ancestor's stacking
  // context (e.g. the dashboard's z-indexed ambient-layer wrapper) or a
  // lower-z-index ancestor traps them beneath fixed chrome like the top bar.
  if (position === 'fixed') {
    if (!mounted) return null
    return createPortal(content, document.body)
  }

  return content
}
