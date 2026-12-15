'use client'

import { useEffect, useRef, useState } from 'react'
import { colors } from '@/lib/design-tokens'
import {
  REFORMAT_PLATFORMS,
  type ReformatPlatform,
} from '@/lib/exploration/content-platforms'

type Props = {
  onSelect: (platform: ReformatPlatform) => void
}

export default function PlatformReformatMenu({ onSelect }: Props) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return

    const handlePointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  return (
    <div ref={rootRef} style={{ position: 'relative' }}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="listbox"
        style={{
          padding: '3px 8px',
          borderRadius: 5,
          border: '0.5px solid rgba(255,255,255,0.1)',
          background: open ? `rgba(${colors.accentRgb}, 0.14)` : 'rgba(255,255,255,0.04)',
          color: open ? colors.accentLight : 'rgba(255,255,255,0.45)',
          fontSize: 10,
          fontFamily: 'Inter, sans-serif',
          cursor: 'pointer',
        }}
      >
        → Platform ▾
      </button>

      {open && (
        <div
          role="listbox"
          style={{
            position: 'absolute',
            bottom: 'calc(100% + 6px)',
            left: 0,
            zIndex: 30,
            minWidth: 168,
            maxHeight: 240,
            overflowY: 'auto',
            padding: 4,
            borderRadius: 8,
            border: '0.5px solid rgba(255,255,255,0.12)',
            background: 'rgba(18,18,22,0.98)',
            boxShadow: '0 12px 32px rgba(0,0,0,0.45)',
          }}
        >
          {REFORMAT_PLATFORMS.map((platform) => (
            <button
              key={platform.id}
              type="button"
              role="option"
              onClick={() => {
                onSelect(platform.id)
                setOpen(false)
              }}
              style={{
                display: 'block',
                width: '100%',
                padding: '7px 10px',
                border: 'none',
                borderRadius: 5,
                background: 'transparent',
                color: 'rgba(255,255,255,0.82)',
                fontSize: 11,
                fontFamily: 'Inter, sans-serif',
                textAlign: 'left',
                cursor: 'pointer',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = `rgba(${colors.accentRgb}, 0.12)`
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent'
              }}
            >
              {platform.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
