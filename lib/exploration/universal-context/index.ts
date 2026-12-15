export type {
  ExplorerIntent,
  SessionSearchMatch,
  ArtifactMatch,
  RecentIdeaMatch,
  AgentOutputMatch,
  NamedPlanMatch,
  UniversalContextBundle,
} from '@/lib/exploration/universal-context/types'

export {
  detectExplorerIntents,
  extractSearchTerms,
} from '@/lib/exploration/universal-context/intent'

export {
  searchExplorationSessions,
  fetchSessionTranscriptExcerpt,
  fetchSessionTranscript,
  fetchSessionsByIds,
} from '@/lib/exploration/universal-context/session-search'

export {
  resolveUniversalContext,
  buildAmbientExplorerContext,
} from '@/lib/exploration/universal-context/router'

export {
  searchExplorerArtifacts,
  fetchRecentExplorerArtifacts,
  resolveArtifactRecall,
  extractArtifactsFromSession,
} from '@/lib/exploration/universal-context/artifacts'
