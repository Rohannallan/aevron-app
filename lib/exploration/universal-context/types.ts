import type { RetrievedIdea } from '@/app/agents/explorer-types'

export type ExplorerIntent =
  | 'live_explore'
  | 'recall_session'
  | 'recall_artifact'
  | 'graph_lookup'
  | 'recency'
  | 'named_plan'
  | 'market_synthesis'
  | 'agent_output'
  | 'cross_feature'
  | 'since_last_visit'

export type SessionSearchMatch = {
  session_id: string
  entry_angle: string
  session_summary: string | null
  turn_count: number
  started_at: string
  status: string
  excerpt: string | null
  match_source: 'entry' | 'summary' | 'message'
}

export type ArtifactMatch = {
  id: string
  artifact_type: string
  platform: string | null
  title: string | null
  content: string
  session_id: string | null
  created_at: string
}

export type RecentIdeaMatch = {
  id: string
  content: string
  themes: string[]
  created_at: string
  connection_count: number
}

export type AgentOutputMatch = {
  idea_id: string
  idea_content: string
  agent_type: string
  summary: string
  created_at: string
}

export type DevelopmentMatch = {
  id: string
  idea_id: string
  idea_content: string
  summary: string
  development_mode: string | null
  created_at: string
}

export type SynthesisMatch = {
  id: string
  title: string | null
  hidden_thesis: string
  development_angle: string | null
  cluster_idea_ids: string[]
  created_at: string
}

export type NamedPlanMatch = {
  idea_id: string
  idea_content: string
  agent_type: string | null
  summary: string | null
}

export type UniversalContextBundle = {
  intents: ExplorerIntent[]
  injection: string
  force_web_search: boolean
  idea_retrieval_limit: number
  supplemental_ideas: RetrievedIdea[]
  focal_idea_id: string | null
}

export const DEFAULT_IDEA_LIMIT = 3
export const GRAPH_IDEA_LIMIT = 12
export const RECALL_IDEA_LIMIT = 6
