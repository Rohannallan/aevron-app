'use client'

import ExplorationGraphBackground from '../[sessionId]/_components/ExplorationGraphBackground'
import { useMindWorkspace } from '@/lib/mind-workspace-context'

/** Live graph layer for /exploration — offset for the persistent sidebar. */
export default function ExplorationHomeGraphBackground() {
  const { thoughtLight } = useMindWorkspace()

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 220,
        right: 0,
        height: '100vh',
        zIndex: 0,
        pointerEvents: 'none',
      }}
    >
      <div style={{ width: '100%', height: '100%', position: 'relative' }}>
        <ExplorationGraphBackground pulsingNodeIds={[]} thoughtLight={thoughtLight} />
      </div>
    </div>
  )
}
