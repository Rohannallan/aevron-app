import type { SessionState, ThinkerGraphProfile } from '@/app/agents/explorer-types'
import type { SessionMessage } from '@/app/agents/explorer-types'
import type {
  ClassifierOutput,
  ElevationLevel,
  ElevationOverride,
  GraphMove,
  InjectionTier,
  PersonalizationShape,
  ResponseFormat,
  ResponseRoom,
  TurnMode,
  TurnPlan,
} from '@/app/agents/explorer-turn-types'
import { personalizationShapeForMode } from '@/app/agents/explorer-turn-types'
import {
  CALIBRATED_INITIATIVE_REQUIRED,
  CALIBRATED_INITIATIVE_WORD_LIMIT,
  CALIBRATED_SHARP_INSTRUCTION,
  applyProportionalTokenCap,
  applyInitiativeTokenCap,
  artifactRoomInstruction,
  detectArtifactRoom,
  detectInputCalibration,
  isAnalysisRequest,
  isArtifactSelectionFollowUp,
  ARTIFACT_SELECTION_FOLLOWUP_INSTRUCTION,
  isLongFormDeliverableTurn,
  isLongFormRevisionRequest,
  LONG_FORM_DELIVER_INSTRUCTION,
  LONG_FORM_REVISION_INSTRUCTION,
  LONG_FORM_REVISION_INSTRUCTION_SINGLE_POINT,
  hasEditFeedbackList,
} from '@/app/agents/explorer-input-calibration'
import {
  buildContentCreationInstructions,
  isPlatformReformatRequest,
  resolveContentPlatform,
  shouldApplyContentCreationInstructions,
} from '@/lib/exploration/content-platforms'
import { applyEngagementLength } from '@/app/agents/explorer-engagement-length'
import { applyRegisterBias } from '@/app/agents/explorer-register-bias'
import { shouldUseInsightPrep, shouldBufferGeneration } from '@/app/agents/explorer-insight-brief'

type ModeDefaults = {
  room: ResponseRoom
  max_tokens: number
  elevation: ElevationLevel
  format: ResponseFormat
  end_with_question: boolean
  graph_moves: GraphMove[]
  injection_tier: InjectionTier
}

const MODE_DEFAULTS: Record<TurnMode, ModeDefaults> = {
  acknowledge: {
    room: 'minimal',
    max_tokens: 400,
    elevation: 'none',
    format: 'plain',
    end_with_question: false,
    graph_moves: [],
    injection_tier: 'minimal',
  },
  converse: {
    room: 'standard',
    max_tokens: 1200,
    elevation: 'inline',
    format: 'plain',
    end_with_question: false,
    graph_moves: ['connection'],
    injection_tier: 'standard',
  },
  reframe: {
    room: 'standard',
    max_tokens: 1200,
    elevation: 'inline',
    format: 'reframe_format',
    end_with_question: false,
    graph_moves: ['connection', 'belief_arc'],
    injection_tier: 'standard',
  },
  deliver: {
    room: 'standard',
    max_tokens: 4000,
    elevation: 'inline',
    format: 'artifact',
    end_with_question: false,
    graph_moves: ['belief_arc', 'contradiction', 'connection'],
    injection_tier: 'standard',
  },
  explore: {
    room: 'full',
    max_tokens: 4000,
    elevation: 'full',
    format: 'exploratory',
    end_with_question: false,
    graph_moves: ['belief_arc', 'contradiction', 'connection', 'analogy'],
    injection_tier: 'full',
  },
  challenge: {
    room: 'full',
    max_tokens: 4000,
    elevation: 'full',
    format: 'exploratory',
    end_with_question: false,
    graph_moves: ['belief_arc', 'contradiction', 'connection', 'analogy'],
    injection_tier: 'full',
  },
}

const FORMAT_INSTRUCTIONS: Record<ResponseFormat, string> = {
  plain: `FORMAT FOR THIS TURN: Plain prose. No headers, no bullets, no bold, no tables.
Short paragraphs. This should read like a text back from a person who happens to remember your history — not a report or memo.`,
  artifact: `FORMAT FOR THIS TURN: Real structure earns its place. Use headers only to separate genuinely distinct sections of what you are delivering. Use markdown numbered lists (1. 2. 3.) or bulleted lists (- item) for concrete steps, angles, or options where order or parallelism matters — never spell out One. Two. Three. as plain paragraphs. Bold exactly once — on the single most load-bearing term or claim. When the room needs a structured spine — comparison table/matrix, tradeoff board, timeline/roadmap, ranked priorities, inventory, process/playbook, framework/scorecard — emit that artifact IN THIS REPLY. Do not merely suggest building it later. This is the mode where looking like a document is correct when the room needs it.`,
  exploratory: `FORMAT FOR THIS TURN: Conversational prose, not a report. No default headers or bullet lists. Headers only if the exploration splits into genuinely distinct sub-threads worth separating — this is rare. Blockquotes are reserved for quoting the thinker's own captured language back to them before you challenge or connect it. Bold at most once, on the single sharpest claim. Exception: if the room clearly needs structure (comparison, tradeoffs, timeline, ranking, inventory, process, framework), upgrade mid-reply and emit the artifact rather than offering to build one later.

CONTENT-SHAPE CHECK (independent of the exception above — run this even if nothing in the thinker's message asked for structure): as you form the answer, if it naturally resolves into 3+ comparable items sharing the same axes, or an ordered sequence of concrete steps, switch that portion to a table or numbered list. Judge this from the shape of the answer you are about to give, not from words in their message. Keep everything else in this format's default prose.`,
  reframe_format: `FORMAT FOR THIS TURN: Plain prose. No headers, no bullet lists. Occasionally one blockquote if surfacing a specific past capture IS the reframe itself — quote their exact words, then pivot. The reframe should feel like one clean turn in the conversation.`,
}

const DELIVER_SYNTHESIS_INSTRUCTION = `DUAL-SOURCE DELIVER: Produce the full requested deliverable.
- WORLD LAYER: Use the world frame (and search results if provided) for structure, methods, phases, and rigor.
- GRAPH LAYER: Personalization anchors are mandatory — each must shape a specific decision inside the artifact (which exercise, bottleneck, constraint, example, sequence). Not footnotes. Not one grafted line.
- At least three major sections must be materially different if this thinker's graph were swapped for another user's.
- Do not reframe the request. End on the deliverable — no meta-instructions about printing, copying, exporting, or other agents.`

const DOMAIN_DELIVER_INSTRUCTION = `DOMAIN DELIVER: Produce the full requested deliverable from THIS conversation.
- Write from this thinker's perspective in the live domain (marketer, analyst, operator, researcher — whatever this discussion actually is). First person. Their claims. Their stake.
- Domain is the role, not a substitute author. A generic practitioner post that any user in that domain would get is a failed response.
- Do not reframe the request or change the topic. Graph history, personalization anchors, and expression samples must not author a different thesis.
- End on the deliverable — no meta-instructions about printing, copying, exporting, or other agents.`

const ANALYSIS_SYNTHESIS_INSTRUCTION = `ANALYSIS SYNTHESIS (mandatory): This turn earns analysis-grade rigor, not coaching improvisation.
- Answer the current question precisely; use a thesis, clarification, synthesis, or conclusion as appropriate
- Name 1–2 load-bearing assumptions; if wrong, the analysis collapses
- Include a falsifier or stress test only when it tests an actual uncertain claim
- Use only graph anchors whose premises and scope matter to the current argument; omit the rest
- Burden of proof: claims need graph or evidence support; mark speculation explicitly
- End when the useful contribution is complete; do not force a fork or question`

const ANALYST_RIGOR_INSTRUCTION = `ANALYST RIGOR (insight prep turns): Reassess the InsightBrief with burden of proof.
- The proposed angle must be supported and relevant; discard it otherwise
- Load-bearing graph items must materially shape decisions — remove any and the argument collapses
- Test uncertain claims when useful; an accurate conclusion requires no new falsifier
- Prefer useful accuracy over performative novelty`

const SUBSTANCE_OVERRIDE_INSTRUCTION = `SUBSTANCE OVERRIDE: The thinker sent a short affirmation, but it conflicts with their graph history.
Name the contradiction in one plain sentence. Do not challenge, do not reframe, do not ask a question. Then stop.`

function resolveElevationOverride(
  mode: TurnMode,
  override: ElevationOverride | null | undefined
): ElevationLevel | null {
  if (!override) return null
  if (override === 'full') {
    if (mode === 'converse' || mode === 'deliver') return 'full'
    return null
  }
  if (override === 'none') {
    if (mode === 'explore' || mode === 'challenge') return 'none'
    return null
  }
  if (override === 'inline') {
    if (mode === 'acknowledge') return 'inline'
    return null
  }
  return null
}

function buildModeInstructions(
  effectiveMode: TurnMode,
  personalizationShape: PersonalizationShape,
  elevation: ElevationLevel,
  endWithQuestion: boolean,
  graphMoves: GraphMove[],
  abandonedTopics: string[],
  substanceOverride: boolean,
  userRequestedNoChallenge: boolean,
  engagementInstruction: string | null,
  requireInitiative: boolean,
  skipGraphAuthoredDeliver = false
): string {
  const lines: string[] = [
    'TURN PLAN (derived — follow exactly)',
    `Mode: ${effectiveMode}`,
    `Personalization shape: ${personalizationShape}`,
    `Elevation: ${elevation}`,
    `Question ending: ${endWithQuestion ? 'use only if it advances the current inquiry' : 'optional; do not force one'}`,
    `Concise follow-through: ${requireInitiative ? 'yes' : 'as needed'}`,
  ]

  if (graphMoves.length > 0) {
    lines.push(`Graph moves permitted: ${graphMoves.join(', ')}`)
  } else {
    lines.push('Graph moves permitted: none')
  }

  if (abandonedTopics.length > 0) {
    lines.push(
      `Abandoned threads (do not re-ask, do not proactive-nag): ${abandonedTopics.map((t) => `"${t}"`).join(', ')}`
    )
    lines.push(
      'Abandoned threads may appear once as inline material in deliver/explore turns if directly relevant — never as a re-asked question.'
    )
  }

  if (userRequestedNoChallenge) {
    lines.push(
      'The thinker asked you not to push. Follow their thread without challenge or destabilising questions.'
    )
  }

  if (engagementInstruction) {
    lines.push(engagementInstruction)
  }

  if (substanceOverride) {
    lines.push(SUBSTANCE_OVERRIDE_INSTRUCTION)
  } else if (effectiveMode === 'deliver') {
    lines.push(
      skipGraphAuthoredDeliver ? DOMAIN_DELIVER_INSTRUCTION : DELIVER_SYNTHESIS_INSTRUCTION
    )
  } else if (effectiveMode === 'explore' || effectiveMode === 'challenge') {
    lines.push(
      'GRAPH-AWARE REASONING: Answer what was asked. Consider graph connections and counterexamples when they improve the argument. Verify their relevance and discard unsupported candidates. Do not manufacture tensions, questions, or novelty.'
    )
  } else if (effectiveMode === 'acknowledge') {
    lines.push('Respond to the acknowledgment briefly. No unsolicited expansion or challenge.')
  } else if (effectiveMode === 'converse') {
    if (personalizationShape === 'calibrated_reply') {
      lines.push(CALIBRATED_SHARP_INSTRUCTION)
      if (requireInitiative) {
        lines.push(CALIBRATED_INITIATIVE_REQUIRED)
      }
    } else {
      lines.push(
        'Follow the thinker\'s thread. Answer what was asked. At most one inline graph sentence if genuinely relevant.'
      )
    }
  } else if (effectiveMode === 'reframe') {
    lines.push(
      'Offer one unexpected graph-grounded reframe. Personalization anchor should BE the pivot — quote their capture, then turn. Do not deliver a full structured artifact.'
    )
  }

  if (personalizationShape === 'analysis_synthesis') {
    lines.push(ANALYSIS_SYNTHESIS_INSTRUCTION)
  }

  if (personalizationShape === 'artifact_synthesis') {
    lines.push(
      skipGraphAuthoredDeliver
        ? "Shape: artifact_synthesis — this thinker's domain post from the live conversation; do not graph-author a different thesis."
        : 'Shape: artifact_synthesis — world structure organizes; graph/persona authors choices inside sections.'
    )
  } else if (personalizationShape === 'connection_forward') {
    lines.push('Shape: connection_forward — graph history leads; world knowledge supports, never replaces.')
  } else if (personalizationShape === 'analysis_synthesis') {
    lines.push('Shape: analysis_synthesis — graph thesis + falsifiers + burden of proof; world evidence sharpens decisions.')
  } else if (personalizationShape === 'reframe_pivot') {
    lines.push('Shape: reframe_pivot — one precise graph connection is the entire move.')
  }

  return lines.join('\n')
}

export function deriveTurnPlan(
  classifier: ClassifierOutput,
  state: SessionState,
  userMessage?: string,
  thinkerProfile?: ThinkerGraphProfile | null,
  recentMessages?: SessionMessage[],
  _contentVoiceInjection?: string | null,
  contentOptions?: { displayName?: string | null }
): TurnPlan {
  let effectiveMode = classifier.mode
  let substanceOverride = false
  const defaults = { ...MODE_DEFAULTS[classifier.mode] }

  if (
    classifier.mode === 'acknowledge' &&
    classifier.substance_hit != null
  ) {
    effectiveMode = 'converse'
    substanceOverride = true
    defaults.max_tokens = 600
    defaults.elevation = 'inline'
    defaults.format = 'plain'
    defaults.end_with_question = false
    defaults.graph_moves = ['contradiction']
    defaults.injection_tier = 'standard'
  }

  const personalizationShape =
    classifier.personalization_shape ?? personalizationShapeForMode(effectiveMode)

  const platformReformat =
    userMessage != null && isPlatformReformatRequest(userMessage)
  const contentCreationTurn =
    userMessage != null &&
    (shouldApplyContentCreationInstructions(userMessage, recentMessages) ||
      platformReformat)
  const longFormDeliverable =
    userMessage != null &&
    (isLongFormDeliverableTurn(userMessage, recentMessages) || platformReformat)
  const longFormRevision =
    userMessage != null &&
    !platformReformat &&
    isLongFormRevisionRequest(userMessage, recentMessages)
  const artifactSelectionFollowUp =
    userMessage != null &&
    isArtifactSelectionFollowUp(userMessage, recentMessages ?? [])

  const analysisSynthesis =
    !artifactSelectionFollowUp &&
    (personalizationShape === 'analysis_synthesis' ||
      (userMessage != null &&
        isAnalysisRequest(userMessage) &&
        (effectiveMode === 'explore' ||
          effectiveMode === 'challenge' ||
          effectiveMode === 'deliver')))

  const artifactRoomKind =
    userMessage != null &&
    !artifactSelectionFollowUp &&
    (effectiveMode === 'explore' ||
      effectiveMode === 'challenge' ||
      effectiveMode === 'deliver')
      ? detectArtifactRoom(userMessage)
      : null
  const artifactRoomRequest = artifactRoomKind != null

  if (longFormDeliverable) {
    effectiveMode = 'deliver'
    defaults.max_tokens = Math.max(defaults.max_tokens, 5000)
    defaults.room = 'full'
    defaults.format = 'plain'
    defaults.elevation = 'inline'
    defaults.end_with_question = false
    defaults.injection_tier = 'standard'
    defaults.graph_moves = ['belief_arc', 'connection']
  }

  if (artifactSelectionFollowUp) {
    effectiveMode = 'converse'
    defaults.room = 'standard'
    defaults.max_tokens = Math.min(defaults.max_tokens, 1200)
    defaults.elevation = 'none'
    defaults.format = 'plain'
    defaults.end_with_question = false
    defaults.injection_tier = 'standard'
    defaults.graph_moves = ['connection']
  }

  if (platformReformat) {
    defaults.injection_tier = 'minimal'
    defaults.graph_moves = []
    defaults.elevation = 'none'
  } else if (analysisSynthesis) {
    defaults.elevation = 'full'
    defaults.injection_tier = 'full'
    if (effectiveMode === 'explore' || effectiveMode === 'challenge') {
      defaults.max_tokens = Math.max(defaults.max_tokens, 4000)
      defaults.room = 'full'
      defaults.format = artifactRoomRequest ? 'artifact' : 'exploratory'
      defaults.end_with_question = false
      defaults.graph_moves = ['belief_arc', 'contradiction', 'connection', 'analogy']
    } else if (effectiveMode === 'deliver') {
      defaults.max_tokens = Math.max(defaults.max_tokens, 3000)
    }
  } else if (artifactRoomRequest) {
    defaults.elevation = 'full'
    defaults.injection_tier = 'full'
    defaults.max_tokens = Math.max(defaults.max_tokens, 4000)
    defaults.room = 'full'
    defaults.format = 'artifact'
    defaults.end_with_question = false
    defaults.graph_moves = ['belief_arc', 'contradiction', 'connection', 'analogy']
  }

  const resolvedShape: PersonalizationShape = artifactSelectionFollowUp
    ? 'calibrated_reply'
    : longFormDeliverable
      ? 'artifact_synthesis'
      : analysisSynthesis
        ? 'analysis_synthesis'
        : artifactRoomRequest &&
            (effectiveMode === 'explore' || effectiveMode === 'challenge')
          ? 'analysis_synthesis'
          : personalizationShape

  const inputCalibration = userMessage
    ? detectInputCalibration(userMessage, resolvedShape, substanceOverride, recentMessages)
    : null

  let overrideElevation = resolveElevationOverride(
    classifier.mode,
    classifier.elevation_override
  )
  if (inputCalibration?.tight_calibrated) {
    overrideElevation = null
    defaults.elevation = 'none'
    defaults.injection_tier = 'minimal'
    defaults.graph_moves = []
    defaults.room = 'minimal'
    defaults.end_with_question = false
  }

  let maxTokens = defaults.max_tokens
  if (inputCalibration) {
    maxTokens = applyProportionalTokenCap(maxTokens, inputCalibration)
  }

  const engagementAdjust = applyEngagementLength(
    maxTokens,
    classifier.engagement,
    effectiveMode,
    resolvedShape,
    inputCalibration,
    substanceOverride
  )
  maxTokens = engagementAdjust.max_tokens

  if (engagementAdjust.force_tight_calibrated) {
    overrideElevation = null
    defaults.elevation = 'none'
    defaults.injection_tier = 'minimal'
    defaults.graph_moves = []
    defaults.room = 'minimal'
  }

  const elevation = overrideElevation ?? defaults.elevation

  if (classifier.user_requested_no_challenge) {
    defaults.end_with_question = false
    if (effectiveMode === 'challenge') {
      effectiveMode = 'converse'
    }
  }

  const abandonedTopics = (state.abandoned_threads ?? [])
    .filter((t) => !t.inline_used)
    .map((t) => t.topic)

  let endWithQuestion =
    state.user_requested_no_challenge === true
      ? false
      : defaults.end_with_question

  if (engagementAdjust.end_with_question_override != null) {
    endWithQuestion = engagementAdjust.end_with_question_override
  }

  const registerAdjust = applyRegisterBias(
    maxTokens,
    endWithQuestion,
    effectiveMode,
    thinkerProfile,
    inputCalibration,
    substanceOverride,
    engagementAdjust.end_with_question_override
  )
  maxTokens = registerAdjust.max_tokens
  if (registerAdjust.end_with_question_override != null) {
    endWithQuestion = registerAdjust.end_with_question_override
  }

  const requireInitiative =
    !longFormDeliverable &&
    !substanceOverride &&
    classifier.engagement !== 'non_answered' &&
    effectiveMode === 'converse' &&
    (artifactSelectionFollowUp ||
      (resolvedShape === 'calibrated_reply' &&
        (inputCalibration?.preference_pivot === true ||
          classifier.engagement === 'engaged')))

  maxTokens = applyInitiativeTokenCap(maxTokens, requireInitiative, inputCalibration)

  const calibratedWordLimit =
    requireInitiative &&
    (inputCalibration?.preference_pivot || artifactSelectionFollowUp)
      ? CALIBRATED_INITIATIVE_WORD_LIMIT
      : null

  const useInsightPrep =
    !longFormDeliverable &&
    !artifactSelectionFollowUp &&
    (analysisSynthesis ||
      artifactRoomRequest ||
      shouldUseInsightPrep({
      calibrated_word_limit: calibratedWordLimit,
      elevation,
      effective_mode: effectiveMode,
      require_initiative: requireInitiative,
      substance_override: substanceOverride,
    }))

  const bufferGeneration = shouldBufferGeneration({
    calibrated_word_limit: calibratedWordLimit,
    use_insight_prep: useInsightPrep,
  })

  const engagementInstruction = [engagementAdjust.instruction, registerAdjust.instruction]
    .filter(Boolean)
    .join(' ')

  let turnInstructions = buildModeInstructions(
    effectiveMode,
    resolvedShape,
    elevation,
    endWithQuestion,
    defaults.graph_moves,
    abandonedTopics,
    substanceOverride,
    state.user_requested_no_challenge === true || classifier.user_requested_no_challenge === true,
    engagementInstruction || null,
    requireInitiative,
    contentCreationTurn
  )

  if (useInsightPrep && !analysisSynthesis) {
    turnInstructions = `${turnInstructions}\n\n${ANALYST_RIGOR_INSTRUCTION}`
  }

  if (artifactRoomKind) {
    turnInstructions = `${turnInstructions}\n\n${artifactRoomInstruction(artifactRoomKind)}`
  }

  if (longFormDeliverable) {
    turnInstructions = `${turnInstructions}\n\n${LONG_FORM_DELIVER_INSTRUCTION}`
  }

  if (longFormRevision) {
    const isMultiPointEdit = userMessage != null && hasEditFeedbackList(userMessage)
    turnInstructions = `${turnInstructions}\n\n${
      isMultiPointEdit
        ? LONG_FORM_REVISION_INSTRUCTION
        : LONG_FORM_REVISION_INSTRUCTION_SINGLE_POINT
    }`
  }

  if (artifactSelectionFollowUp) {
    turnInstructions = `${turnInstructions}\n\n${ARTIFACT_SELECTION_FOLLOWUP_INSTRUCTION}`
  }

  if (contentCreationTurn) {
    const platform = resolveContentPlatform(userMessage!, recentMessages)
    turnInstructions = `${turnInstructions}\n\n${buildContentCreationInstructions(platform, {
      displayName: contentOptions?.displayName ?? null,
      sourceLocked: true,
    })}`
  }

  const injectWorld =
    !platformReformat &&
    !inputCalibration?.tight_calibrated &&
    !engagementAdjust.force_tight_calibrated &&
    (resolvedShape === 'artifact_synthesis' ||
      resolvedShape === 'connection_forward' ||
      resolvedShape === 'analysis_synthesis')

  // Matched output-agent personas need room for specialist-depth sections.
  // Stream by default — do not force buffer solely because a persona matched.
  if (classifier.matching_agent && !artifactSelectionFollowUp) {
    maxTokens = Math.max(maxTokens, 8000)
  }

  if (artifactSelectionFollowUp) {
    maxTokens = Math.min(maxTokens, 1200)
  }

  return {
    mode: classifier.mode,
    effective_mode: effectiveMode,
    room: defaults.room,
    max_tokens: maxTokens,
    elevation,
    format: defaults.format,
    format_instruction: FORMAT_INSTRUCTIONS[defaults.format],
    end_with_question: endWithQuestion,
    graph_moves: defaults.graph_moves,
    injection_tier: defaults.injection_tier,
    substance_override: substanceOverride,
    substance_summary: classifier.substance_hit?.summary ?? null,
    matching_agent: artifactSelectionFollowUp ? 'advisor' : classifier.matching_agent,
    turn_instructions: turnInstructions,
    inject_world_knowledge: injectWorld,
    personalization_shape: resolvedShape,
    personalization_anchors: [],
    world_frame: null,
    require_initiative: requireInitiative,
    calibrated_word_limit: calibratedWordLimit,
    use_insight_prep: useInsightPrep,
    buffer_generation: bufferGeneration,
    copy_ready: contentCreationTurn,
    skip_personalization_anchors: contentCreationTurn,
  }
}

/** Default plan for session openers (no user message yet). */
export function deriveOpenerTurnPlan(): TurnPlan {
  return deriveTurnPlan(
    {
      mode: 'explore',
      engagement: null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: null,
      user_requested_no_challenge: false,
      personalization_shape: 'connection_forward',
    },
    {
      current_focus: null,
      positions_taken: [],
      topics_circled: {},
      contradictions_flagged: [],
      world_graph_contradictions: [],
      connections_surfaced: [],
      key_conclusions: [],
      compressed_history: null,
      compression_turn: 0,
      last_explorer_question: null,
      explorer_question_ignored_count: 0,
      abandoned_threads: [],
      user_requested_no_challenge: false,
    }
  )
}
