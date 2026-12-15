'use client'

import { dashboard } from '@/lib/design-tokens'

/** Wide, subtle ambient layer — dashboard "zoomed out" vs Explorer's focused bloom. */
export default function DashboardAmbient() {
  return (
    <div
      aria-hidden
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        zIndex: -1,
        background: dashboard.ambientWash(0.32),
      }}
    />
  )
}
