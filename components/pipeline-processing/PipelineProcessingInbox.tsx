'use client'

import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { animations } from '@/lib/animations'
import { colors, glass } from '@/lib/design-tokens'
import {
  thinkingLabel,
  truncateProcessingContent,
} from '@/lib/dashboard/processing-ideas'
import { useAppStore } from '@/lib/stores/app-store'

/**
 * TopBar trigger for in-flight capture/pipeline work.
 * Distinct from ExtractionReviewInbox (session review) and the bell.
 */
export function PipelineProcessingInbox() {
  const processingIdeas = useAppStore(s => s.processingIdeas)
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const count = processingIdeas.length
  const active = count > 0

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && open) setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <style>{`
        @keyframes pipeline-orbit {
          0%, 100% { opacity: 0.45; }
          50% { opacity: 1; }
        }
      `}</style>
      <button
        type="button"
        className="btn-icon-press"
        aria-label="Pipeline processing"
        aria-expanded={open}
        onClick={() => setOpen(prev => !prev)}
        style={{
          position: 'relative',
          width: 32,
          height: 32,
          borderRadius: '50%',
          background: open ? 'rgba(139,92,246,0.15)' : 'none',
          border: '1px solid',
          borderColor: open ? 'rgba(139,92,246,0.4)' : 'rgba(255,255,255,0.06)',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: active ? '#a78bfa' : 'rgba(232, 232, 242, 0.6)',
        }}
        onMouseEnter={e => {
          e.currentTarget.style.borderColor = 'rgba(139,92,246,0.4)'
          e.currentTarget.style.color = '#a78bfa'
        }}
        onMouseLeave={e => {
          if (!open) {
            e.currentTarget.style.borderColor = 'rgba(255,255,255,0.06)'
            e.currentTarget.style.color = active
              ? '#a78bfa'
              : 'rgba(232, 232, 242, 0.6)'
          }
        }}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden
          style={active ? { animation: 'pipeline-orbit 2s ease-in-out infinite' } : undefined}
        >
          <circle cx="12" cy="12" r="2.25" fill="currentColor" />
          <circle
            cx="12"
            cy="12"
            r="6.25"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <circle
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="1.5"
            opacity="0.45"
          />
        </svg>
        {count > 0 && (
          <div
            style={{
              position: 'absolute',
              top: -3,
              right: -3,
              width: 16,
              height: 16,
              borderRadius: '50%',
              background: '#8b5cf6',
              border: '2px solid #0d0d14',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: 'Inter, sans-serif',
              fontSize: 9,
              fontWeight: 700,
              color: '#fff',
            }}
          >
            {count > 9 ? '9+' : count}
          </div>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            key="pipeline-processing-dropdown"
            {...animations.dropdown}
            style={{ transformOrigin: 'top right' }}
          >
            <div
              className="notif-scroll purple-scroll"
              style={{
                position: 'absolute',
                top: 40,
                right: 0,
                width: 320,
                maxHeight: 400,
                overflowY: 'auto',
                ...glass.elevated,
                border: `1px solid rgba(${colors.accentRgb}, 0.15)`,
                borderRadius: 10,
                boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
                zIndex: 60,
              }}
            >
              <div
                style={{
                  padding: '12px 16px',
                  borderBottom: '1px solid rgba(255,255,255,0.05)',
                }}
              >
                <span
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 11,
                    fontWeight: 600,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    color: 'rgba(232, 232, 242, 0.6)',
                  }}
                >
                  {count > 0 ? thinkingLabel(count) : 'Thinking'}
                </span>
              </div>
              <div style={{ padding: count === 0 ? '24px 16px' : '8px 16px 12px' }}>
                {count === 0 ? (
                  <p
                    style={{
                      margin: 0,
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 12,
                      color: 'rgba(232, 232, 242, 0.6)',
                      textAlign: 'center',
                    }}
                  >
                    Nothing in flight
                  </p>
                ) : (
                  processingIdeas.map(idea => (
                    <div
                      key={idea.ideaId}
                      style={{
                        minHeight: 36,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '6px 0',
                      }}
                    >
                      <span
                        style={{
                          width: 4,
                          height: 4,
                          borderRadius: '50%',
                          background: '#8b5cf6',
                          flexShrink: 0,
                          animation: 'pipeline-orbit 2s ease-in-out infinite',
                        }}
                      />
                      <span
                        style={{
                          fontFamily: 'Inter, sans-serif',
                          fontSize: 12,
                          color: 'rgba(255,255,255,0.7)',
                          lineHeight: 1.4,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {truncateProcessingContent(idea.ideaContent)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
