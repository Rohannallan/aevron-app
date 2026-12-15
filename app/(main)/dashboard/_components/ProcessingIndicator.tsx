'use client'

import { useState } from 'react'
import { useAppStore } from '@/lib/stores/app-store'
import {
  thinkingLabel,
  truncateProcessingContent,
  type ProcessingIdea,
} from '@/lib/dashboard/processing-ideas'

export type { ProcessingIdea }

/**
 * Dashboard-column ambient pulse. Watch/complete lives in PipelineProcessingWatcher.
 */
export default function ProcessingIndicator() {
  const ideas = useAppStore(s => s.processingIdeas)
  const [expanded, setExpanded] = useState(false)

  if (ideas.length === 0) return null

  const showScroll = ideas.length > 5

  return (
    <>
      <style>{`
        @keyframes pulse-slide {
          0% { background-position: -200% 0; }
          100% { background-position: 200% 0; }
        }
        @keyframes fade-pulse {
          0%, 100% { opacity: 0.35; }
          50% { opacity: 0.65; }
        }
      `}</style>
      <div
        style={{
          width: '100%',
          padding: '16px 0',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: 480,
            height: 2,
            borderRadius: 2,
            background:
              'linear-gradient(90deg, transparent, #8b5cf6, transparent)',
            backgroundSize: '200% 100%',
            animation: 'pulse-slide 2s ease-in-out infinite',
          }}
        />
        <div
          style={{
            width: '100%',
            maxWidth: 480,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <button
            type="button"
            onClick={() => setExpanded(prev => !prev)}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              background: 'none',
              border: 'none',
              padding: 0,
              cursor: 'pointer',
            }}
          >
            <span
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 12,
                color: 'rgba(255,255,255,0.35)',
                letterSpacing: '0.04em',
                animation: 'fade-pulse 2s ease-in-out infinite',
                textAlign: 'left',
              }}
            >
              {thinkingLabel(ideas.length)}
            </span>
            <span
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                transform: expanded ? 'rotate(180deg)' : 'rotate(0deg)',
                transition: 'transform 0.2s ease',
              }}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
                <path
                  d="M3 4.5L6 7.5L9 4.5"
                  stroke="rgba(255,255,255,0.35)"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
          </button>

          {expanded && (
            <div
              style={{
                borderTop: '1px solid rgba(255,255,255,0.06)',
                marginTop: 8,
                maxHeight: showScroll ? 180 : undefined,
                overflowY: showScroll ? 'auto' : undefined,
              }}
            >
              {ideas.map(idea => (
                <div
                  key={idea.ideaId}
                  style={{
                    height: 36,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '0 2px',
                  }}
                >
                  <span
                    style={{
                      width: 4,
                      height: 4,
                      borderRadius: '50%',
                      background: '#8b5cf6',
                      flexShrink: 0,
                      animation: 'fade-pulse 2s ease-in-out infinite',
                    }}
                  />
                  <span
                    style={{
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 12,
                      color: 'rgba(255,255,255,0.5)',
                      lineHeight: 1.4,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {truncateProcessingContent(idea.ideaContent)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  )
}
