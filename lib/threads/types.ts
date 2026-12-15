/** Continuity threads — capture arcs (not exploration sessions). */

/** Operational + delivery. `quiet` remains activity-derived; `delivered` is thinker-declared. */
export type ThreadStatus = 'active' | 'quiet' | 'archived' | 'delivered'

export type ThreadPriority = 'high' | 'normal' | 'low'

export type ThreadAssignmentSource =
  | 'classifier'
  | 'override'
  | 'new_thread'
  | 'batch'
  | 'inherited'
  | 'explorer'

export type ThreadConfirmedBy = 'explicit' | 'timeout' | 'override' | 'batch'

export type ThreadClassifierState =
  | 'matched'
  | 'new_thread'
  | 'cross_thread_link'
  | 'ambiguous'

/** Centroid-drift classification for a capture within its home thread. */
export type ThreadDirection = 'forward_move' | 'pivot' | 'consolidation'

/** Per-capture judgment from thread synthesis. */
export type CaptureNovelty = 'novel' | 'reinforcing' | 'redundant'

/** Evidence role on a thread capture (research model). */
export type CaptureRole =
  | 'support'
  | 'test'
  | 'literature'
  | 'fragment'
  | 'restates'

export type EntailedClaimStatus = 'pending' | 'kept' | 'killed'

export type ThreadEntailedClaimView = {
  id: string
  claim_text: string
  premise_idea_ids: string[]
  falsifier: string | null
  reasoning: string | null
  status: EntailedClaimStatus
  created_at: string
}

export type ThreadWorkingConjectureView = {
  id: string
  claim_text: string
  premise_idea_ids: string[]
  falsifier: string | null
  pinned: boolean
  kept_at: string
  entailed_claim_id: string | null
}

export type ThreadSubproblemView = {
  id: string
  text: string
  capture_ids: string[]
  created_at: string
}

export type ThreadClosedItemView = {
  id: string
  text: string
  closed_by_capture_id: string | null
  closed_by_claim_id: string | null
  created_at: string
}

export type ContinuityThread = {
  id: string
  user_id: string
  title: string
  centroid: number[] | null
  domain_terms: string[]
  open_tensions: string[]
  resolved_fronts: string[]
  live_question: string | null
  working_question: string | null
  working_question_source_idea_id: string | null
  working_question_edited_at: string | null
  pinned_conjecture_id: string | null
  synthesis_updated_at: string | null
  capture_count: number
  status: ThreadStatus
  priority: ThreadPriority
  target_date: string | null
  /** Stage 4 opt-in — gates action items + target_date. */
  declared: boolean
  declared_at: string | null
  last_activity_at: string
  created_at: string
  updated_at: string
}

/**
 * List-level thread row used by /threads home and dashboard thread cards.
 * Keep this shape in lockstep with app/(main)/threads/page.tsx mapping.
 */
export type ThreadListItem = {
  id: string
  title: string
  live_question: string | null
  working_question?: string | null
  working_question_source_idea_id?: string | null
  working_question_edited_at?: string | null
  open_tensions: string[]
  resolved_fronts: string[]
  capture_count: number
  status: string
  priority: string
  target_date: string | null
  declared: boolean
  declared_at: string | null
  last_activity_at: string
  synthesis_updated_at: string | null
  at_risk: boolean
  risk_tension_age_days: number | null
  risk_pivot_ratio: number | null
  days_until_target: number | null
  /** Research model list chips (flag on). */
  pending_entailed_c_count?: number
  open_subproblems_count?: number
  working_conjectures_count?: number
}

export type ThreadMembership = {
  id: string
  thread_id: string
  idea_id: string
  user_id: string
  position: number
  assignment_source: ThreadAssignmentSource
  layer1_score: number | null
  layer2_score: number | null
  combined_score: number | null
  confirmed_at: string
  confirmed_by: ThreadConfirmedBy
}

export type ThreadCentroidMove = {
  id: string
  thread_id: string
  user_id: string
  idea_id: string | null
  delta: number
  capture_count_after: number
  created_at: string
}

export type ThreadCandidate = {
  thread_id: string
  title: string
  layer1_score: number
  layer2_score: number
  combined_score: number
  domain_terms: string[]
  matched_terms: string[]
  live_question: string | null
  working_question: string | null
  open_tensions: string[]
  capture_count: number
  status: ThreadStatus
  last_activity_at: string
}

export type ThreadClassification = {
  state: ThreadClassifierState
  proposed: ThreadCandidate | null
  candidates: ThreadCandidate[]
  /** Second-best for override preselect */
  secondBest: ThreadCandidate | null
  proposedTitle: string | null
}

export type ThreadActivityEntry = {
  thread_id: string
  title: string
  live_question: string | null
  open_tensions: string[]
  capture_count: number
  last_activity_at: string
  activity_score: number
  /** activity_score + priority/urgency boosts (Phase 2 ranking). */
  rank_score: number
  priority: ThreadPriority
  target_date: string | null
  declared: boolean
  /** Open (incomplete) action items — read-only stated intent. */
  open_action_items?: string[]
  /**
   * Why this arc is in the active list despite being outside the activity
   * window (priority high and/or approaching target_date).
   */
  elevated_reason?: 'priority' | 'urgency' | 'priority_urgency'
  status: ThreadStatus
  /** Other active-list titles linked via thread_cross_links (scoped to brief.active). */
  linked_thread_titles?: string[]
  /**
   * Cross-links among brief.active, with a short excerpt of the capture that
   * triggered the link. No generated reasoning — trigger content only.
   */
  linked_threads?: ThreadActivityLinkedThread[]
  /** Latest persisted confirm-time direction; omit when none stored. */
  recent_direction?: ThreadDirection
  /** Research model (flag on) — user-owned inquiry anchor. */
  working_question?: string | null
  working_conjectures_summary?: string[]
  open_subproblems?: string[]
  pending_entailed_c_count?: number
}

export type ThreadActivityLinkedThread = {
  title: string
  trigger_excerpt: string | null
}

/** V1 brief injected into agents + Explorer (P2). */
export type ThreadActivityBrief = {
  active: ThreadActivityEntry[]
  quiet: ThreadActivityEntry[]
  archived_count: number
  hottest_thread_id: string | null
}

export type ThreadCapturePacket = {
  capture_text: string
  thread_id: string
  thread_position: number
  thread_title: string
  prior_open_tensions: string[]
  thread_direction: ThreadDirection
  live_question: string | null
  /** Research model fields (flag on). */
  working_question?: string | null
  open_subproblems?: string[]
  working_conjectures_summary?: string[]
  pending_entailed_c_count?: number
}

/** Active in-arc graph edge for Threads deep view (both ends in the thread). */
export type ThreadArcEdge = {
  id: string
  source_idea_id: string
  target_idea_id: string
  source_content: string
  target_content: string
  strength_score: number
  relationship_type: string | null
  insight: string | null
  relationship_why?: string | null
  contradiction: boolean
  contradiction_reason: string | null
  user_pinned?: boolean
}

export type ThreadArcEdges = {
  connections: ThreadArcEdge[]
  contradictions: ThreadArcEdge[]
}

/** Directed cross-thread link as shown on thread detail. */
export type ThreadCrossLinkView = {
  linkId: string
  otherThreadId: string
  otherThreadTitle: string
  /** 'source' = this thread originated the link; 'target' = linked to from another. */
  direction: 'source' | 'target'
  triggerIdeaId: string
  layer1_score: number | null
  layer2_score: number | null
  created_at: string
}
