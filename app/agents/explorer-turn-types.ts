// Turn governance types for Explorer — classifier output and derived plan.

export type TurnMode =
  | 'deliver'
  | 'acknowledge'
  | 'converse'
  | 'explore'
  | 'challenge'
  | 'reframe'

export type Engagement = 'engaged' | 'pivoted' | 'non_answered'

export type ElevationOverride = 'full' | 'inline' | 'none'

export type ResponseRoom = 'minimal' | 'standard' | 'full'

export type ElevationLevel = 'none' | 'inline' | 'full'

export type ResponseFormat = 'plain' | 'artifact' | 'exploratory' | 'reframe_format'

export type InjectionTier = 'minimal' | 'standard' | 'full'

export type GraphMove = 'belief_arc' | 'contradiction' | 'connection' | 'analogy'

export type PersonalizationAnchorKind =
  | 'capture'
  | 'contradiction'
  | 'persona'
  | 'session_position'
  | 'belief_arc'

export interface PersonalizationAnchor {
  kind: PersonalizationAnchorKind
  label: string
  detail: string
}

export interface WorldFrame {
  framework: string
  rationale: string
}

export interface PersonalizationBundle {
  anchors: PersonalizationAnchor[]
  world_frame: WorldFrame | null
}

/** How graph + world knowledge should combine for this turn. */
export type PersonalizationShape =
  | 'artifact_synthesis'
  | 'analysis_synthesis'
  | 'connection_forward'
  | 'calibrated_reply'
  | 'reframe_pivot'

export function personalizationShapeForMode(mode: TurnMode): PersonalizationShape {
  switch (mode) {
    case 'deliver':
      return 'artifact_synthesis'
    case 'explore':
    case 'challenge':
      return 'connection_forward'
    case 'reframe':
      return 'reframe_pivot'
    default:
      return 'calibrated_reply'
  }
}

export function shouldDerivePersonalizationAnchors(shape: PersonalizationShape): boolean {
  return shape !== 'calibrated_reply'
}

export type SubstanceHitType = 'graph_contradiction' | 'position_reversal'

export interface SubstanceHit {
  type: SubstanceHitType
  summary: string
}

export interface ClassifierOutput {
  mode: TurnMode
  engagement: Engagement | null
  substance_hit: SubstanceHit | null
  elevation_override: ElevationOverride | null
  matching_agent: string | null
  user_requested_no_challenge: boolean
  personalization_shape: PersonalizationShape
}

export interface TurnPlan {
  mode: TurnMode
  effective_mode: TurnMode
  room: ResponseRoom
  max_tokens: number
  elevation: ElevationLevel
  format: ResponseFormat
  format_instruction: string
  end_with_question: boolean
  graph_moves: GraphMove[]
  injection_tier: InjectionTier
  substance_override: boolean
  substance_summary: string | null
  matching_agent: string | null
  turn_instructions: string
  /** Deliver turns: inject web search results when available */
  inject_world_knowledge: boolean
  personalization_shape: PersonalizationShape
  personalization_anchors: PersonalizationAnchor[]
  world_frame: WorldFrame | null
  /** Preference-pivot / engaged calibrated turns must close with forward initiative */
  require_initiative: boolean
  /** Hard output word limit for buffered length gate (preference pivots) */
  calibrated_word_limit: number | null
  /** Pre-derive InsightBrief before Sonnet writes (elevation / deliver / explore) */
  use_insight_prep: boolean
  /** Buffer generation for length gate or insight prep quality */
  buffer_generation: boolean
  /** Publish-ready content turn — copy button uses artifact extraction */
  copy_ready: boolean
  /**
   * Platform/content conversion: do not derive graph personalization anchors
   * that would author a different thesis than the live discussion.
   */
  skip_personalization_anchors: boolean
}
