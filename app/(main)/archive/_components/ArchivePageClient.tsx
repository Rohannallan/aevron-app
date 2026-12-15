'use client'

import { useShallow } from 'zustand/shallow'
import { useRouteSlice } from '@/components/RouteSliceLoader'
import { useAppStore } from '@/lib/stores/app-store'
import ArchiveView from './ArchiveView'

type Props = {
  userId: string
}

export default function ArchivePageClient({ userId }: Props) {
  const sliceReady = useRouteSlice('archive')
  const { dormantIdeas, loadState, error } = useAppStore(
    useShallow(s => ({
      dormantIdeas: s.dormantIdeas,
      loadState: s.loadState,
      error: s.error,
    }))
  )

  const listError =
    loadState === 'error' && dormantIdeas.length === 0
      ? (error ?? 'Could not load dormant thoughts.')
      : null

  return (
    <div
      style={{
        width: '100%',
        minHeight: '100vh',
        background: `
        radial-gradient(ellipse at 20% 50%, rgba(139, 92, 246, 0.04) 0%, transparent 60%),
        radial-gradient(ellipse at 80% 20%, rgba(99, 102, 241, 0.03) 0%, transparent 50%),
        #0a0a0f
      `,
      }}
    >
      <main
        className="archive-main"
        style={{
          minHeight: '100vh',
        }}
      >
        <div className="archive-content" style={{ padding: '32px 40px' }}>
          {loadState !== 'ready' || !sliceReady ? (
            <p style={{ color: 'rgba(232,232,242,0.55)', fontFamily: 'Inter, sans-serif', fontSize: 14 }}>
              Loading archive…
            </p>
          ) : (
            <ArchiveView
              ideas={dormantIdeas}
              listError={listError}
              onDataStale={() => void useAppStore.getState().bootstrap(userId, { silent: true })}
            />
          )}
        </div>
      </main>

      <style>{`
        * { box-sizing: border-box; }
        @media (max-width: 767px) {
          .archive-main {
            margin-left: 0 !important;
            width: 100% !important;
          }
          .archive-content {
            padding: 24px 16px !important;
          }
        }
      `}</style>
    </div>
  )
}
