'use client'

import { usePathname } from 'next/navigation'
import ContentSkeleton from '@/components/ContentSkeleton'
import PageTransition from '@/components/PageTransition'
import { useAppStore } from '@/lib/stores/app-store'

type Props = {
  children: React.ReactNode
}

const INSTANT_NAV_PREFIXES = [
  '/dashboard',
  '/graph',
  '/synthesis',
  '/archive',
  '/deleted',
  '/settings',
  '/exploration',
] as const

function usesInstantNav(pathname: string): boolean {
  return INSTANT_NAV_PREFIXES.some(
    prefix => pathname === prefix || pathname.startsWith(`${prefix}/`)
  )
}

/**
 * Root motion boundary. Main app routes skip enter/exit animation for faster perceived nav.
 * Skeleton only when truly empty — never cover hydrated ideas during edge repair.
 */
export default function MotionRoot({ children }: Props) {
  const pathname = usePathname()
  const loadState = useAppStore(s => s.loadState)
  const hasIdeas = useAppStore(s => (s.activeIdeas?.length ?? 0) > 0)
  const instantNav = usesInstantNav(pathname)

  const showSkeleton =
    loadState === 'idle' && !hasIdeas && !pathname.startsWith('/graph')

  return (
    <div style={{ position: 'relative', width: '100%', minHeight: '100%' }}>
      {showSkeleton && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 10,
            pointerEvents: 'none',
          }}
          aria-hidden
        >
          <ContentSkeleton />
        </div>
      )}
      {instantNav ? (
        <div className="flex min-h-full flex-1 flex-col">{children}</div>
      ) : (
        <PageTransition key={pathname}>{children}</PageTransition>
      )}
    </div>
  )
}
