'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

interface Props {
  mermaid: string
  caption: string
}

function normalizeMermaidSource(mermaidSrc: string) {
  return mermaidSrc
    .replace(/^graph TD/m, 'graph LR')
    .replace(/^flowchart TD/m, 'flowchart LR')
}

async function renderMermaid(
  container: HTMLDivElement,
  mermaidSrc: string,
  renderId: string,
  options?: { minHeight?: string; fontSize?: string }
) {
  const { default: mermaidLib } = await import('mermaid')

  mermaidLib.initialize({
    startOnLoad: false,
    theme: 'base',
    themeVariables: {
      background: '#0f1729',
      primaryColor: '#1e293b',
      primaryTextColor: '#e2e8f0',
      primaryBorderColor: '#334155',
      lineColor: '#8b5cf6',
      secondaryColor: '#1e293b',
      tertiaryColor: '#0f172a',
      fontFamily: 'Inter, sans-serif',
      fontSize: options?.fontSize ?? '14px',
      edgeLabelBackground: '#0f172a',
      clusterBkg: '#1e293b',
      titleColor: '#e2e8f0',
      nodeTextColor: '#e2e8f0',
    },
    flowchart: {
      nodeSpacing: 60,
      rankSpacing: 50,
      curve: 'basis',
      padding: 20,
      useMaxWidth: false,
    },
  })

  const src = normalizeMermaidSource(mermaidSrc)
  const { svg } = await mermaidLib.render(renderId, src)
  container.innerHTML = svg

  const svgEl = container.querySelector('svg')
  if (!svgEl) return

  const viewBox = svgEl.getAttribute('viewBox')
  svgEl.removeAttribute('width')
  svgEl.removeAttribute('height')
  svgEl.style.width = '100%'
  svgEl.style.height = 'auto'
  svgEl.style.minHeight = options?.minHeight ?? '120px'
  if (!viewBox) {
    svgEl.setAttribute('viewBox', '0 0 800 200')
  }

  svgEl.style.display = 'block'
  svgEl.style.margin = '0 auto'

  const clusters = container.querySelectorAll('.cluster rect')
  clusters.forEach((el) => {
    ;(el as SVGElement).style.stroke = 'rgba(139, 92, 246, 0.15)'
    ;(el as SVGElement).style.fill = 'rgba(139, 92, 246, 0.04)'
  })

  const clusterLabels = container.querySelectorAll('.cluster-label')
  clusterLabels.forEach((el) => {
    ;(el as SVGElement).style.display = 'none'
  })
}

function MermaidCanvas({
  mermaidSrc,
  renderId,
  minHeight,
  fontSize,
}: {
  mermaidSrc: string
  renderId: string
  minHeight?: string
  fontSize?: string
}) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    const container = ref.current
    if (!container) return

    async function render() {
      try {
        await renderMermaid(container!, mermaidSrc, renderId, { minHeight, fontSize })
      } catch (err) {
        if (!cancelled) console.error('[mermaid] render failed:', err)
      }
    }

    render()
    return () => { cancelled = true }
  }, [mermaidSrc, renderId, minHeight, fontSize])

  return (
    <div
      ref={ref}
      style={{
        padding: '24px 20px',
        width: '100%',
        boxSizing: 'border-box',
        overflow: 'auto',
      }}
    />
  )
}

export default function MermaidDiagram({ mermaid: mermaidSrc, caption }: Props) {
  const id = useId().replace(/:/g, '')
  const [expanded, setExpanded] = useState(false)
  const [mounted, setMounted] = useState(false)

  const closeExpanded = useCallback(() => setExpanded(false), [])

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (!expanded) return

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeExpanded()
    }

    document.addEventListener('keydown', onKeyDown)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = prevOverflow
    }
  }, [expanded, closeExpanded])

  return (
    <>
      <div style={{
        marginBottom: 20,
        borderRadius: 12,
        background: 'rgba(139, 92, 246, 0.04)',
        border: '1px solid rgba(139, 92, 246, 0.2)',
        overflow: 'hidden',
      }}>
        <div style={{
          padding: '8px 16px',
          borderBottom: '1px solid rgba(139, 92, 246, 0.15)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}>
          <span style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 10,
            fontWeight: 600,
            color: '#8b5cf6',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
          }}>
            Diagram
          </span>
          <button
            type="button"
            onClick={() => setExpanded(true)}
            aria-label="Expand diagram"
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 11,
              fontWeight: 500,
              color: '#c4b5fd',
              background: 'rgba(139, 92, 246, 0.12)',
              border: '1px solid rgba(139, 92, 246, 0.25)',
              borderRadius: 6,
              padding: '4px 10px',
              cursor: 'pointer',
            }}
          >
            Expand
          </button>
        </div>
        <MermaidCanvas mermaidSrc={mermaidSrc} renderId={`m${id}`} />
        {caption && (
          <div style={{
            padding: '10px 16px',
            borderTop: '1px solid rgba(255,255,255,0.04)',
            fontFamily: 'Inter, sans-serif',
            fontSize: 11,
            color: '#475569',
            lineHeight: 1.5,
          }}>
            {caption}
          </div>
        )}
      </div>

      {mounted && expanded && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Expanded diagram"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 200,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '4vh 4vw',
            boxSizing: 'border-box',
            background: 'rgba(2, 6, 23, 0.82)',
            backdropFilter: 'blur(8px)',
          }}
          onClick={closeExpanded}
        >
          <div
            style={{
              width: 'min(92vw, 1200px)',
              height: 'min(88vh, 900px)',
              display: 'flex',
              flexDirection: 'column',
              borderRadius: 16,
              background: '#0f1729',
              border: '1px solid rgba(139, 92, 246, 0.3)',
              boxShadow: '0 24px 80px rgba(0, 0, 0, 0.55)',
              overflow: 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{
              padding: '12px 18px',
              borderBottom: '1px solid rgba(139, 92, 246, 0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexShrink: 0,
            }}>
              <span style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 11,
                fontWeight: 600,
                color: '#8b5cf6',
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
              }}>
                Diagram
              </span>
              <span style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 11,
                color: '#64748b',
              }}>
                Press Esc to close
              </span>
            </div>
            <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
              <MermaidCanvas
                mermaidSrc={mermaidSrc}
                renderId={`m${id}-expanded`}
                minHeight="240px"
                fontSize="16px"
              />
            </div>
            {caption && (
              <div style={{
                padding: '12px 18px',
                borderTop: '1px solid rgba(255,255,255,0.06)',
                fontFamily: 'Inter, sans-serif',
                fontSize: 13,
                color: '#94a3b8',
                lineHeight: 1.55,
                flexShrink: 0,
              }}>
                {caption}
              </div>
            )}
          </div>
        </div>,
        document.body
      )}
    </>
  )
}
