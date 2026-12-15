'use client'

import { useLayoutEffect } from 'react'
import type { SynthesisPageIdeaRow, SynthesisPageRow } from '@/lib/data/bootstrap-synthesis-page'
import { useAppStore } from '@/lib/stores/app-store'

type Props = {
  syntheses: SynthesisPageRow[]
  synthesisIdeas: SynthesisPageIdeaRow[]
}

/** Merges server-fetched synthesis data into the store without blocking layout bootstrap. */
export default function SynthesisSliceHydrator({ syntheses, synthesisIdeas }: Props) {
  useLayoutEffect(() => {
    useAppStore.setState(prev => ({
      syntheses,
      synthesisIdeas,
      sliceReady: { ...prev.sliceReady, synthesis: true },
    }))
  }, [syntheses, synthesisIdeas])

  return null
}
