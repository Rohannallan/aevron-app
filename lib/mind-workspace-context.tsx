'use client'

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'

export type MindGlowState = {
  /** 0–1 purple atmosphere intensity */
  thoughtLight: number
  /** 0 = input / bottom, 1 = reasoning / upper canvas */
  glowOriginY: number
}

type MindWorkspaceValue = MindGlowState & {
  setThoughtLight: (value: number) => void
  setGlowOriginY: (value: number) => void
  setGlow: (patch: Partial<MindGlowState>) => void
}

const MindWorkspaceContext = createContext<MindWorkspaceValue | null>(null)

export function MindWorkspaceProvider({ children }: { children: ReactNode }) {
  const [thoughtLight, setThoughtLight] = useState(0)
  const [glowOriginY, setGlowOriginY] = useState(0)

  const setGlow = useCallback((patch: Partial<MindGlowState>) => {
    if (patch.thoughtLight !== undefined) setThoughtLight(patch.thoughtLight)
    if (patch.glowOriginY !== undefined) setGlowOriginY(patch.glowOriginY)
  }, [])

  const value = useMemo(
    () => ({
      thoughtLight,
      glowOriginY,
      setThoughtLight,
      setGlowOriginY,
      setGlow,
    }),
    [thoughtLight, glowOriginY, setGlow]
  )

  return (
    <MindWorkspaceContext.Provider value={value}>
      {children}
    </MindWorkspaceContext.Provider>
  )
}

export function useMindWorkspace(): MindWorkspaceValue {
  const ctx = useContext(MindWorkspaceContext)
  if (!ctx) {
    return {
      thoughtLight: 0,
      glowOriginY: 0,
      setThoughtLight: () => {},
      setGlowOriginY: () => {},
      setGlow: () => {},
    }
  }
  return ctx
}

/** Map glow origin to CSS background-position Y (bottom → upper canvas). */
export function glowPositionFromOrigin(originY: number): string {
  const yPercent = Math.round(90 - originY * 58)
  return `50% ${yPercent}%`
}
