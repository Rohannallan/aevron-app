import type { ThreadListItem } from '@/lib/threads/types'

export type { ThreadListItem }

export type Connection = {
  edgeId: string
  ideaId: string
  title: string
  raw_content: string
  status: string
  has_agent_output: boolean
  strength_score: number
  insight: string | null
  insight_score: number | null
  contradiction?: boolean
  contradiction_reason?: string | null
  feedback: 'helpful' | 'not_helpful' | null
  relationship_type?: string | null
  user_pinned?: boolean
  origin?: string | null
  exclude_from_agents?: boolean
  /** True when this row's ideaId is the edge source (anchor → peer in DB). */
  anchorIsEdgeSource?: boolean
  relationship_why?: string | null
}

export type Development = {
  id: string
  idea_id: string
  suggested_angles: string
  opening_paragraph: string
  questions_to_explore: string[]
  development_mode: 'generative' | 'analytical' | 'conceptual' | null
  mode_output: Record<string, string> | null
  generated_at: string
  version_number: number
  is_latest: boolean
  triggered_by: 'capture' | 'cron' | 'solo' | 'emerging' | 'orchestrator' | 'angle_rejection' | null
  triggered_score: number | null
  feedback: 'positive' | 'negative' | null
}

export type BridgeDevelopment = {
  id: string
  idea_id: string
  path: 'develop' | 'explore'
  triggered_by: string
  generic_development: string | null
  rational_thread: string | null
  whats_underneath: string | null
  explorer_bridge: string | null
}

export type IdeaData = {
  id: string
  raw_content: string
  status: string
  developer_status: string | null
  validator_status: string | null
  advisor_status: string | null
  analyst_status: string | null
  executor_status: string | null
  explainer_status: string | null
  latest_agent_type: string | null
  latest_progression_output: Record<string, unknown> | null
  themes: string[]
  created_at: string
  last_agent_run?: string | null
  contradiction_flag?: boolean
  project_name: string | null
  is_parent: boolean
  is_child: boolean
  parent_idea_id: string | null
  decomposition_order: number | null
  connectionCount: number
  connections: Connection[]
  developments: Development[]  // Latest only from bootstrap; full history loaded in IdeaPanel.
  bridge_development: BridgeDevelopment | null
  /** Set when thread_memberships has a row for this idea (UNIQUE idea_id). */
  thread_id: string | null
  /**
   * List-level thread card when the membership's thread is in the fetched
   * non-archived / non-delivered set. Null if unthreaded or the thread was
   * filtered out (archived/delivered, or outside the /threads list window).
   */
  thread: ThreadListItem | null
  /** Capture-flow gate — EXPLORER ideas show Open Explorer after multi-Explore Mode A. */
  output_agent_gate?: { status: string } | null
}

/** Pending permanent delete (grace window); not shown in main lists or agents. */
export type PendingDeleteIdea = {
  id: string
  raw_content: string
  deletion_scheduled_at: string
  created_at: string
}

export type { Notification, NotificationType } from '@/lib/notifications/types'
