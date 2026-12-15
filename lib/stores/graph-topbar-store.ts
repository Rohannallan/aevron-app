import { create } from 'zustand'
import type { EvidenceFilter } from '@/lib/claims'

type GraphTopBarState = {
  searchValue: string
  showInsights: boolean
  evidenceFilter: EvidenceFilter
  setSearchValue: (value: string) => void
  setShowInsights: (show: boolean) => void
  setEvidenceFilter: (filter: EvidenceFilter) => void
  reset: () => void
}

export const useGraphTopBarStore = create<GraphTopBarState>(set => ({
  searchValue: '',
  showInsights: false,
  evidenceFilter: 'all',
  setSearchValue: value => set({ searchValue: value }),
  setShowInsights: show => set({ showInsights: show }),
  setEvidenceFilter: filter => set({ evidenceFilter: filter }),
  reset: () => set({ searchValue: '', showInsights: false, evidenceFilter: 'all' }),
}))
