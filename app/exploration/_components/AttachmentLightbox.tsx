'use client'

import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { colors, glass, mind, radii } from '@/lib/design-tokens'

const MIN_ZOOM = 1
const MAX_ZOOM = 8

type Props = {
  src?: string
  name: string
  onClose: () => void
}

export default function AttachmentLightbox({ src, name, onClose }: Props) {
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const dragRef = useRef<{ x: number; y: number; originX: number; originY: number } | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  const clampZoom = (value: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value))

  const resetView = useCallback(() => {
    setZoom(1)
    setOffset({ x: 0, y: 0 })
  }, [])

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [onClose])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const factor = event.deltaY > 0 ? 0.9 : 1.1
      setZoom((current) => clampZoom(current * factor))
    }
    stage.addEventListener('wheel', onWheel, { passive: false })
    return () => stage.removeEventListener('wheel', onWheel)
  }, [])

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      x: event.clientX,
      y: event.clientY,
      originX: offset.x,
      originY: offset.y,
    }
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag) return
    setOffset({
      x: drag.originX + event.clientX - drag.x,
      y: drag.originY + event.clientY - drag.y,
    })
  }

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    dragRef.current = null
  }

  if (typeof document === 'undefined') return null

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={name}
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 220,
        display: 'flex',
        flexDirection: 'column',
        ...glass.overlay,
        background: 'rgba(6, 6, 14, 0.88)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          padding: '12px 16px',
          flexShrink: 0,
        }}
        onClick={(event) => event.stopPropagation()}
      >
        <span
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 13,
            color: colors.foreground,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {name}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <span style={{ fontFamily: 'Inter, sans-serif', fontSize: 11, color: mind.grey }}>
            Scroll to zoom · drag to move · Esc to close
          </span>
          <button
            type="button"
            onClick={() => setZoom((current) => clampZoom(current / 1.2))}
            aria-label="Zoom out"
            style={iconButtonStyle}
          >
            −
          </button>
          <button
            type="button"
            onClick={() => setZoom((current) => clampZoom(current * 1.2))}
            aria-label="Zoom in"
            style={iconButtonStyle}
          >
            +
          </button>
          <button type="button" onClick={resetView} style={textButtonStyle}>
            Reset
          </button>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close attachment"
            style={textButtonStyle}
          >
            Close
          </button>
        </div>
      </div>
      <div
        ref={stageRef}
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={resetView}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        style={{
          flex: 1,
          minHeight: 0,
          overflow: 'auto',
          cursor: zoom > 1 ? 'grab' : 'zoom-in',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 16,
        }}
      >
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt={name}
            draggable={false}
            style={{
              maxWidth: zoom === 1 ? 'min(92vw, 1400px)' : 'none',
              maxHeight: zoom === 1 ? '82vh' : 'none',
              width: 'auto',
              height: 'auto',
              borderRadius: radii.md,
              transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
              transformOrigin: 'center center',
              userSelect: 'none',
              pointerEvents: 'none',
            }}
          />
        ) : (
          <p
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 14,
              color: mind.grey,
              maxWidth: 360,
              textAlign: 'center',
              lineHeight: 1.5,
            }}
          >
            The file is attached to this turn, but a visual preview is not stored on this message.
            Attach it again to inspect the original.
          </p>
        )}
      </div>
    </div>,
    document.body
  )
}

const iconButtonStyle: CSSProperties = {
  width: 32,
  height: 32,
  borderRadius: radii.sm,
  border: `1px solid ${colors.borderStrong}`,
  background: 'rgba(255,255,255,0.06)',
  color: colors.foreground,
  cursor: 'pointer',
  fontSize: 18,
  lineHeight: 1,
}

const textButtonStyle: CSSProperties = {
  border: 'none',
  background: 'transparent',
  color: mind.grey,
  cursor: 'pointer',
  fontFamily: 'Inter, sans-serif',
  fontSize: 12,
  padding: '6px 8px',
}
