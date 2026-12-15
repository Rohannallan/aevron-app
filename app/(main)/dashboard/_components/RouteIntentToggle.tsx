'use client'

import type { CaptureRouteIntent } from '@/lib/capture/file-capture-types'

export function RouteIntentToggle({
  value,
  onChange,
}: {
  value: CaptureRouteIntent
  onChange: (next: CaptureRouteIntent) => void
}) {
  const btn = (intent: CaptureRouteIntent, label: string) => {
    const active = value === intent
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onChange(intent)
        }}
        style={{
          background: active ? 'rgba(255,255,255,0.1)' : 'transparent',
          border: `1px solid ${active ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.1)'}`,
          borderRadius: 6,
          padding: '3px 8px',
          fontFamily: 'Inter, sans-serif',
          fontSize: 10,
          fontWeight: active ? 600 : 500,
          color: active ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.4)',
          cursor: 'pointer',
        }}
      >
        {label}
      </button>
    )
  }
  return (
    <div style={{ display: 'flex', gap: 4 }} role="group" aria-label="Route intent">
      {btn('capture', 'Capture')}
      {btn('explore', 'Explore')}
    </div>
  )
}
