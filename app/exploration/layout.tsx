'use client'

import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'
import ExplorationPageShell, { type ExplorationShellVariant } from '@/components/ExplorationPageShell'
import ExplorationHomeGraphBackground from './_components/ExplorationHomeGraphBackgroundLazy'
import TrackVisit from '@/app/(main)/dashboard/_components/TrackVisit'

function shellVariant(pathname: string): ExplorationShellVariant {
  if (pathname === '/exploration') return 'home'
  if (pathname.endsWith('/summary') || pathname.endsWith('/transcript')) return 'summary'
  return 'session'
}

function glowAt(pathname: string): string {
  if (pathname.endsWith('/summary')) return '50% 35%'
  if (pathname.endsWith('/transcript')) return '50% 25%'
  if (pathname === '/exploration') return '50% 75%'
  return '50% 92%'
}

function shellClassName(pathname: string): string | undefined {
  if (pathname === '/exploration') return undefined
  if (pathname.match(/^\/exploration\/[^/]+$/)) return 'exploration-session-root'
  return undefined
}

export default function ExplorationLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const variant = shellVariant(pathname)
  const isHome = variant === 'home'

  return (
    <ExplorationPageShell
      variant={variant}
      glowAt={glowAt(pathname)}
      className={shellClassName(pathname)}
      backgroundLayer={isHome ? <ExplorationHomeGraphBackground /> : undefined}
    >
      <TrackVisit />
      {children}
    </ExplorationPageShell>
  )
}
