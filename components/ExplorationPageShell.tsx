'use client'

import type { ReactNode } from 'react'
import NeuralBackground from '@/components/NeuralBackground'
import { MindWorkspaceProvider, useMindWorkspace, glowPositionFromOrigin } from '@/lib/mind-workspace-context'
import { exploration, mind, pageGradients } from '@/lib/design-tokens'

export type ExplorationShellVariant = 'session' | 'summary' | 'home'

type Props = {
  children: ReactNode
  className?: string
  glowAt?: string
  variant?: ExplorationShellVariant
  /** Replaces NeuralBackground when set (e.g. live graph on /exploration). */
  backgroundLayer?: ReactNode
}

function ExplorationBackdrop({
  variant,
  glowAt,
  backgroundLayer,
}: {
  variant: ExplorationShellVariant
  glowAt: string
  backgroundLayer?: ReactNode
}) {
  const { thoughtLight, glowOriginY } = useMindWorkspace()
  const isSession = variant === 'session'
  const isHome = variant === 'home'
  const showMindLayers = isSession || isHome
  const dynamicGlowAt = glowPositionFromOrigin(glowOriginY)

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 0, pointerEvents: 'none', overflow: 'hidden' }}>
      <div
        className="mind-vignette"
        style={{
          position: 'absolute',
          inset: 0,
          background: mind.vignette,
        }}
      />
      <div
        className="mind-light-wash"
        style={{
          position: 'absolute',
          inset: 0,
          background: pageGradients.explorationGlow(
            isSession || isHome ? dynamicGlowAt : glowAt,
            thoughtLight
          ),
          transition: 'background 0.85s ease, opacity 0.45s ease',
        }}
      />
      {backgroundLayer ?? (
        <NeuralBackground variant={isSession ? 'ambient' : 'synthesis'} />
      )}
      {showMindLayers && (
        <div
          className="mind-mist-layer"
          aria-hidden
          style={{
            position: 'absolute',
            inset: 0,
            background: `radial-gradient(ellipse at 50% 70%, rgba(255,255,255,0.03) 0%, transparent 55%),
              radial-gradient(ellipse at 0% 50%, ${mind.blueGlow(0.04)} 0%, transparent 45%),
              radial-gradient(ellipse at 100% 40%, ${mind.pinkGlow(0.03)} 0%, transparent 42%)`,
            opacity: 0.48 + thoughtLight * 0.12,
            transition: 'opacity 0.85s ease',
          }}
        />
      )}
    </div>
  )
}

/** Shared neural backdrop for all exploration routes. */
export default function ExplorationPageShell({
  children,
  className,
  glowAt = '50% 92%',
  variant = 'session',
  backgroundLayer,
}: Props) {
  const isSession = variant === 'session'
  const isHome = variant === 'home'

  return (
    <MindWorkspaceProvider>
      <div
        className={className}
        style={{
          ...(isSession
            ? {
                height: '100vh',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
              }
            : { minHeight: '100vh' }),
          background: pageGradients.exploration,
          position: 'relative',
          fontFamily: exploration.fontFamily,
          overflowX: isHome ? 'hidden' : undefined,
        }}
      >
        <ExplorationBackdrop
          variant={variant}
          glowAt={glowAt}
          backgroundLayer={backgroundLayer}
        />
        <div
          style={{
            position: 'relative',
            zIndex: 1,
            ...(isSession
              ? { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }
              : {}),
          }}
        >
          {children}
        </div>
      </div>
    </MindWorkspaceProvider>
  )
}
