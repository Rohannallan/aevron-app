// ─── Session core ───────────────────────────────────────────────────────────

export type SessionStatus = 'active' | 'ending' | 'completed' | 'abandoned'

export function isClosedSessionStatus(
  status: string | null | undefined
): status is Exclude<SessionStatus, 'active'> {
  return status === 'ending' || status === 'completed' || status === 'abandoned'
}
export type SessionEntryType = 'angle' | 'question' | 'free' | 'aevron_initiated'
export type MessageRole = 'user' | 'assistant'

export interface ExplorationSession {
  id: string
  user_id: string
  idea_id: string | null
  project_id: string | null
  entry_angle: string
  entry_type: SessionEntryType
  status: SessionStatus
  state: SessionState
  static_context: StaticContextBlock | null
  turn_count: number
  started_at: string
  ended_at: string | null
  deleted_at: string | null
  created_at: string
  updated_at: string
  persist_decision?: 'reply_only' | 'strengthen_only' | null
}

export type SessionGroundingOutcome = 'tier1_caught' | 'tier0_only' | 'not_applicable'
export type SessionPositionBearingPrecheck =
  | 'skipped'
  | 'no_match'
  | 'folded'
  | 'not_applicable'
export type PipelineFollowupKind = 'reconciliation' | 'retraction'

/** Same-session addition or correction queued after a race-lost live reply. */
export interface PipelineFollowup {
  id: string
  kind: PipelineFollowupKind
  body: string
  turn_number: number
  created_at: string
}

export interface SessionMessage {
  id: string
  session_id: string
  user_id: string
  role: MessageRole
  content: string
  turn_number: number
  retrieved_idea_ids: string[]
  search_ran: boolean
  search_query: string | null
  search_results: SearchResult[] | null
  state_delta: StateDelta | null
  stream_status?: 'streaming' | 'partial' | 'complete'
  created_at: string
  grounding_outcome?: SessionGroundingOutcome | null
  position_bearing_precheck?: SessionPositionBearingPrecheck | null
  matching_agent?: string | null
}

// ─── Session state ───────────────────────────────────────────────────────────

export interface AbandonedThread {
  topic: string
  abandoned_at_turn: number
  inline_used: boolean
}

export type SessionTensionStatus =
  | 'proposed'
  | 'active'
  | 'resolved'
  | 'rejected'
  | 'superseded'
  | 'reopened'

/**
 * A session-scoped relationship that may require examination. Unlike the
 * legacy contradiction string array, a tension carries the evidence needed
 * to decide whether it is real and a lifecycle that prevents resolved issues
 * from being presented as perpetually open.
 */
export interface SessionTension {
  id: string
  summary: string
  premise_a: string | null
  premise_b: string | null
  shared_scope: string | null
  decision_relevance: string | null
  status: SessionTensionStatus
  introduced_at_turn: number | null
  updated_at_turn: number | null
  resolution_note: string | null
  evidence?: import('@/lib/exploration/evidence-provenance').EvidenceRef[]
  assessment?: import('@/lib/exploration/challenge-eligibility').ChallengeAssessment
}

export interface SessionTensionDelta {
  id?: string
  summary: string
  premise_a?: string | null
  premise_b?: string | null
  shared_scope?: string | null
  decision_relevance?: string | null
  status?: SessionTensionStatus
  resolution_note?: string | null
  evidence?: import('@/lib/exploration/evidence-provenance').EvidenceRef[]
  assessment?: import('@/lib/exploration/challenge-eligibility').ChallengeAssessment
}

export type SurfacingNudgeKind = 'dormant_thread' | 'dormant_project' | 'graph_link'

/** Silent cross-session signal — surfaced in prompt only when load-bearing for the turn. */
export interface SurfacingNudge {
  kind: SurfacingNudgeKind
  relevance: number
  created_at_turn: number
  expires_after_turn: number
  hint: string
  source_session_id?: string
  source_project_id?: string
  source_idea_id?: string
}

export interface SessionState {
  current_focus: string | null
  positions_taken: string[]
  topics_circled: Record<string, number>
  contradictions_flagged: string[]
  /** Canonical live lifecycle for possible contradictions and forks. */
  tensions?: SessionTension[]
  /**
   * Phase 6 / Decision 11: thinker-graph position vs live world evidence
   * conflicts surfaced this session. Distinct from graph-internal
   * contradictions_flagged.
   */
  world_graph_contradictions: string[]
  connections_surfaced: string[]
  key_conclusions: string[]
  compressed_history: string | null
  compression_turn: number
  /** Last transcript turn actually represented in compressed_history. */
  compression_through_turn?: number
  /** Last destabilising question Explorer asked — used for engagement tracking */
  last_explorer_question: string | null
  explorer_question_ignored_count: number
  abandoned_threads: AbandonedThread[]
  user_requested_no_challenge: boolean
  /** Cross-session nudges queued silently — expire after a few turns if unused */
  pending_surfacing?: SurfacingNudge[]
  /**
   * Frozen domain expertise + capability block for this session (Explorer).
   * Resolved once (idea stance cache or first free-session turn); reused later.
   */
  domain_expertise_block?: string | null
  /** Shared finance live evidence pack for this session (Explorer × finance). */
  finance_live_pack?: import('@/lib/agents/finance-domain').FinanceLivePack | null
  /**
   * Silence synthesis — pending in-conversation proposal to add a contribution
   * to a capture thread. Server-owned; not written by model state_delta.
   * Cleared on explicit accept (full capture) or dismiss (no writes).
   * No auto-accept / timeout path.
   */
  pending_silence_proposal?: import('@/lib/threads/silence-synthesis').PendingSilenceProposal | null
  /**
   * Explorer-proposed action item (Phase 4). Server-owned pending chip state.
   * Cleared ONLY on explicit accept or dismiss — never timed out into accept.
   */
  pending_action_item_proposal?: import('@/lib/threads/action-item-proposal').PendingActionItemProposal | null
  /**
   * Phase 3c — queued same-session addition (reconciliation) or correction
   * (retraction) after a race-lost live reply. Server-owned; join table is
   * source of truth. Not a dashboard notification.
   */
  pending_pipeline_followups?: PipelineFollowup[]
  /**
   * Phase 3b-i centroid pre-check, persisted so capture-zone UI can surface
   * ThreadConfirmPanel on reply-only turns. Server-owned; not written by
   * model state_delta.
   */
  thread_centroid_precheck?: import('@/lib/threads/types').ThreadClassification | null
}

export interface StateDelta {
  current_focus?: string | null
  positions_taken?: string[]
  topics_circled?: Record<string, number>
  contradictions_flagged?: string[]
  tensions?: SessionTensionDelta[]
  /** Phase 6 / Decision 11 — graph position vs live world evidence. */
  world_graph_contradictions?: string[]
  connections_surfaced?: string[]
  key_conclusions?: string[]
  /**
   * Silence synthesis (Phase 7 redesign): when set, server appends the
   * canonical "belongs on your '{title}' thread — add it?" line. Ephemeral
   * this-turn signal — not merged into SessionState.
   */
  thread_proposal?: { thread_id: string; thread_title: string } | null
  /**
   * Phase 4 — optional concrete commitment capture offer.
   * Ephemeral this-turn signal; pending chip is server-owned.
   */
  action_item_proposal?: { content: string } | null
}

// ─── Verification gate (Phase 2) ───────────────────────────────────────────

export type GroundingSourceType = 'web' | 'graph' | 'calculation'

/**
 * Sonnet's per-turn self-report of what backs a claim it made this turn.
 * Ephemeral gating artifact for explorer-verification-gate.ts — deliberately
 * NOT part of StateDelta/SessionState: updateStateFromDelta (explorer-state.ts)
 * doesn't read it and shouldn't, since it's a this-turn-only check, not
 * persisted thinker state. (It does incidentally ride along in the raw
 * state_delta JSONB column via turn-persistence.ts, since that stores the
 * full parsed object verbatim — harmless, just not the point of this type.)
 */
export interface Grounding {
  claim_id?: string
  response_span?: string
  claim: string
  source_type: GroundingSourceType
  source_ref: string
  source_quote: string
  stated_value: string
}

/**
 * Moved out of explorer.ts (was a private Phase 1 type) so
 * explorer-verification-gate.ts can import it without creating a circular
 * import (explorer.ts -> explorer-verification-gate.ts -> explorer.ts).
 */
export interface CapturedWebSearchResult {
  title: string
  url: string
  page_age: string | null
  excerpt?: string
}

// ─── Prior agent outputs ─────────────────────────────────────────────────────

export interface PriorAgentOutput {
  agent_type: string
  label: string
  summary: string
  created_at: string
}

// ─── Context blocks ──────────────────────────────────────────────────────────

export interface ConnectedIdeaContext {
  id: string
  content: string
  strength_score: number
  insight: string | null
  insight_score: number | null
  contradiction: boolean
  contradiction_reason?: string | null
}

export interface ThinkerGraphProfile {
  persona: string | null
  primary_domain: string | null
  output_type: string | null
  thinking_phase: string | null
  depth_preference: string | null
  evidence_preference: string | null
  founder_stage: string | null
  founder_primary_goal: string | null
  founder_constraint: string | null
  style_fingerprint: Record<string, string> | null
  // Legacy preference fields — kept during transition
  research_depth: string | null
  evidence_type: string | null
  piece_length: string | null
  audience: string | null
  top_themes: string[]
  most_connected_ideas: string[]
}

/** @deprecated Use ThinkerGraphProfile */
export type WriterProfile = ThinkerGraphProfile

export interface SynthesisContext {
  cluster_thesis: string | null
  cluster_ideas: string[]
}

export interface AgentThreeOutput {
  suggested_angles: string[]
  opening_paragraph: string | null
  questions_to_explore: string[]
}

export interface StaticContextBlock {
  idea_id: string
  idea_content: string
  agent_three_output: AgentThreeOutput
  connected_ideas: ConnectedIdeaContext[]
  synthesis: SynthesisContext | null
  cluster: {
    project_name: string | null
    is_parent: boolean
    is_child: boolean
    ideas: Array<{
      id: string
      raw_content: string
      dimension_label: string | null
      is_parent: boolean
      decomposition_order: number | null
    }>
  } | null
  thinker_profile: ThinkerGraphProfile
  /** @deprecated Legacy sessions — prefer thinker_profile */
  writer_profile?: ThinkerGraphProfile
  /** Frozen at session open from user_profiles.cognitive_map when model_confidence >= 0.5 */
  cognitive_map_injection: string | null
  /** Frozen at session open — reply language + optional style/register calibration */
  language_injection: string | null
  /** Frozen at session open from user_profiles.thought_evolution when present */
  thought_evolution_injection: string | null
  /** Prior exploration in the same thread — summary or transcript from a previous session */
  prior_exploration_injection: string | null
  /** Writer-model voice for publish-ready content — built from style_fingerprint + expression_samples */
  content_voice_injection: string | null
  /** Capture-arc continuity (active/quiet/hottest) — not exploration projects */
  thread_activity_injection?: string | null
  prior_agent_outputs: PriorAgentOutput[]
  /**
   * Frozen at session open from the Implication Engine's latest output on
   * this idea (idea_progressions.derived_implications), formatted for the
   * 'explorer' consumer. Null for free-exploration sessions (no idea_id) and
   * for idea-anchored sessions with no implication output yet.
   */
  derived_implications_injection?: string | null
}

export function getStaticThinkerProfile(
  block: StaticContextBlock | null | undefined
): ThinkerGraphProfile | null {
  if (!block) return null
  return block.thinker_profile ?? block.writer_profile ?? null
}

// ─── Per-turn context ────────────────────────────────────────────────────────

export interface RetrievedIdea {
  id: string
  content: string
  themes: string[]
  insight: string | null
  provenance?: import('@/lib/exploration/evidence-provenance').EvidenceRef[]
  argument_role?: 'supports' | 'contradicts' | 'qualifies' | 'defines' | 'resolved_by' | 'historical' | 'unrelated'
  selection_reason?: string
}

export interface SearchResult {
  title: string
  url: string
  excerpt: string
}

export interface PatternNote {
  type: 'circling' | 'contradiction'
  content: string
}

export interface TurnContext {
  static_context: StaticContextBlock
  state: SessionState
  recent_messages: SessionMessage[]
  compressed_history: string | null
  retrieved_ideas: RetrievedIdea[]
  search_results: SearchResult[] | null
  pattern_notes: PatternNote[]
  entry_angle: string
  entry_type: SessionEntryType
  turn_number: number
  /** Per-turn belief arcs for retrieved ideas — injected before reasoning */
  belief_arcs_injection?: string | null
  /** Universal context layer — cross-session, graph, artifacts, recency */
  universal_context_injection?: string | null
  /** Active project brief — injected silently for cross-session continuity */
  project_brief?: string | null
  /** Dormant threads / graph collisions — only when relevant to this turn */
  proactive_surfacing_brief?: string | null
  /** While-you-were-away digest — silent background on return visits */
  ambient_digest_brief?: string | null
  /** Finance turns: always inject search results regardless of turn-plan world-knowledge gate */
  force_inject_search?: boolean
  /** Finance mode + concepts + live pack block for Explorer */
  finance_injection?: string | null
  /** Read-only centroid pre-check (3b-i) — not confirmed thread membership */
  thread_centroid_injection?: string | null
  /** Cross-thread closed-posture matches (3b-ii) — not Connector insight */
  cross_thread_closed_injection?: string | null
  /** Same-session pipeline addition/correction after a race-lost earlier turn */
  pipeline_followup_brief?: string | null
}

// ─── Extraction output ───────────────────────────────────────────────────────

export interface NewIdeaExtraction {
  content: string
  source_session_id: string
  evidence_turn?: number
  evidence_quote?: string
  evidence_refs?: import('@/lib/exploration/evidence-provenance').EvidenceRef[]
}

export interface PositionUpdate {
  idea_id: string
  previous_position: string
  new_position: string
  summary: string
}

export interface ResolvedContradiction {
  idea_id_a: string
  idea_id_b: string
  resolution_note: string
  /** Legacy summaries lack these fields and must not mutate graph relations. */
  edge_id?: string
  evidence_turn?: number
  evidence_quote?: string
  snapshot?: import('@/lib/exploration/graph-resolution').ResolutionCandidate
}

export interface StrengthenedEdge {
  source_idea_id: string
  target_idea_id: string
  reason: string
  edge_id?: string
  evidence_turn?: number
  evidence_quote?: string
  snapshot?: import('@/lib/exploration/graph-resolution').ResolutionCandidate
}

/**
 * A relation the model believes the user newly drew this session. Review-only:
 * nothing in the completion path inserts or reinforces these, so the endpoints
 * are session-referenced idea ids for display, not an authority to edit the graph.
 */
export interface ProposedEdge {
  idea_id_a: string
  idea_id_b: string
  relationship_type: string
  reason: string
  evidence_turn?: number
  evidence_quote?: string
}

export interface ThinkerPatternNote {
  pattern_type: 'recurring_theme' | 'argument_tendency' | 'blind_spot' | 'strength'
  description: string
}

/** @deprecated Use ThinkerPatternNote */
export type WriterPatternNote = ThinkerPatternNote

export interface ExtractionOutput {
  new_ideas: NewIdeaExtraction[]
  position_updates: PositionUpdate[]
  resolved_contradictions: ResolvedContradiction[]
  strengthened_edges: StrengthenedEdge[]
  /** Candidates for the user to review. Never applied to the graph. */
  proposed_edges?: ProposedEdge[]
  session_thesis: string
  thinker_pattern_notes: ThinkerPatternNote[]
  /** @deprecated Legacy extractions sessions */
  writer_pattern_notes?: ThinkerPatternNote[]
}

export function getThinkerPatternNotes(output: ExtractionOutput): ThinkerPatternNote[] {
  return output.thinker_pattern_notes ?? output.writer_pattern_notes ?? []
}

// ─── API request / response shapes ──────────────────────────────────────────

export interface StartSessionRequest {
  idea_id?: string | null
  entry_angle: string
  entry_type: SessionEntryType
  previous_session_id?: string | null
  project_id?: string | null
  auto_start?: boolean
}

export interface StartSessionResponse {
  session_id: string
  static_context?: StaticContextBlock
  resumed?: boolean
}

export interface SendMessageRequest {
  content: string
  quoted_selection?: {
    text: string
    message_index?: number
    role?: 'user' | 'assistant'
  }
  turn_action?: 'normal' | 'regenerate' | 'continue'
  replace_from_turn?: number
  /** Turn-only evidence. Never minted. */
  attachments?: import('@/lib/exploration/session-attachments').SessionAttachment[]
  /** Pinned retrieval ids. */
  mentions?: import('@/lib/exploration/session-attachments').SessionMention[]
}

export interface EndSessionResponse {
  session_id: string
  status: 'ending'
}
