'use client'

import { useShallow } from 'zustand/shallow'
import { useRouteSlice } from '@/components/RouteSliceLoader'
import { useAppStore } from '@/lib/stores/app-store'
import SynthesisClient from './SynthesisClient'

export default function SynthesisPageClient() {
  useRouteSlice('synthesis')
  const { syntheses, synthesisIdeas, loadState, sliceReady } = useAppStore(
    useShallow(s => ({
      syntheses: s.syntheses,
      synthesisIdeas: s.synthesisIdeas,
      loadState: s.loadState,
      sliceReady: s.sliceReady.synthesis,
    }))
  )

  if (loadState !== 'ready' || !sliceReady) {
    return (
      <main style={{ padding: 40, color: 'rgba(232,232,242,0.55)', fontFamily: 'Inter, sans-serif', fontSize: 14 }}>
        Loading synthesis…
      </main>
    )
  }

  return (
    <SynthesisClient
      syntheses={syntheses.map(s => ({
        id: s.id,
        title: s.title ?? 'Untitled pattern',
        hidden_thesis: s.hidden_thesis,
        development_angle: s.development_angle,
        wrong_if: s.wrong_if ?? null,
        cluster_idea_ids: s.cluster_idea_ids,
        confidence_score: s.confidence_score,
        created_at: s.created_at,
        surprise_reaction: s.surprise_reaction,
      }))}
      ideas={synthesisIdeas}
    />
  )
}
