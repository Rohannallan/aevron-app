import { getAnthropic } from '@/lib/anthropic/client'
import { collectTextBlocks, extractJsonObject } from '@/app/agents/explorer-json-parse'
import { detectArtifactRoom } from '@/app/agents/explorer-input-calibration'
import { normalizeSessionTensions, serializeArgumentLedger } from '@/lib/exploration/argument-ledger'
import type {
  PriorAgentOutput,
  RetrievedIdea,
  SearchResult,
  SessionState,
  StaticContextBlock,
} from '@/app/agents/explorer-types'
import type {
  ElevationLevel,
  PersonalizationAnchor,
  TurnMode,
  TurnPlan,
  WorldFrame,
} from '@/app/agents/explorer-turn-types'

const HAIKU_MODEL = 'claude-haiku-4-5-20251001'

export type InsightMoveType =
  | 'develop_thread'
  | 'stress_test'
  | 'deliver_artifact'
  | 'reframe_pivot'
  | 'name_contradiction'
  | 'build_on_answer'

export type InsightBrief = {
  move_type: InsightMoveType
  turn_move: string
  non_obvious_angle: string
  load_bearing_graph: string[]
  load_bearing_assumptions: string[]
  world_sharpen: string | null
  falsifiers: string[]
  forward_hook: string
  /** Inject the closing suggestion only when the thinker asked what to do next. */
  surface_forward_hook?: boolean
  prior_work_to_build_on: string | null
  cluster_thesis_hook: string | null
  /** Server-supplied lifecycle context, never a proposed angle or graph claim. */
  argument_context?: string | null
}

export const INSIGHT_PREP_EXECUTION = `INSIGHT PREP: This brief proposes candidates. Independently check their premises, scope, relevance, and prior resolution against the current conversation. Discard unsupported or unnecessary suggestions. Precise reflection and conclusion are valid; a new angle, graph callback, falsifier, or forward hook is never mandatory.`

export function userRequestedNextStep(message: string): boolean {
  return /\b(what should i do next|next step|what(?:'s| is) (?:the )?fork|help me decide|what do i decide|where do i go from here)\b/i.test(
    message
  )
}

const VALID_MOVE_TYPES = new Set<InsightMoveType>([
  'develop_thread',
  'stress_test',
  'deliver_artifact',
  'reframe_pivot',
  'name_contradiction',
  'build_on_answer',
])

function moveTypeForMode(
  effectiveMode: TurnMode,
  substanceOverride: boolean,
  engagement: string | null
): InsightMoveType {
  if (substanceOverride) return 'name_contradiction'
  if (effectiveMode === 'deliver') return 'deliver_artifact'
  if (effectiveMode === 'challenge') return 'stress_test'
  if (effectiveMode === 'reframe') return 'reframe_pivot'
  if (effectiveMode === 'explore') return 'develop_thread'
  if (engagement === 'engaged') return 'build_on_answer'
  return 'develop_thread'
}

/** Elevation turns skip calibrated length gate — prep insight before Sonnet writes. */
export function shouldUseInsightPrep(
  plan: Pick<
    TurnPlan,
    | 'calibrated_word_limit'
    | 'elevation'
    | 'effective_mode'
    | 'require_initiative'
    | 'substance_override'
  >
): boolean {
  if (plan.calibrated_word_limit != null) return false
  if (plan.substance_override) return true
  if (plan.elevation === 'full') return true
  if (
    plan.effective_mode === 'deliver' ||
    plan.effective_mode === 'explore' ||
    plan.effective_mode === 'challenge' ||
    plan.effective_mode === 'reframe'
  ) {
    return true
  }
  if (plan.require_initiative && plan.elevation !== 'none') return true
  return false
}

export function shouldBufferGeneration(
  plan: Pick<TurnPlan, 'calibrated_word_limit' | 'use_insight_prep'>
): boolean {
  // Only buffer when the calibrated length gate may retry — insight prep alone
  // should stream so the connection stays alive during long analysis turns.
  return plan.calibrated_word_limit != null
}

function parseStringArray(raw: unknown, max: number): string[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((s) => s.trim())
    .slice(0, max)
}

export function parseInsightBrief(raw: unknown, fallbackMove: InsightMoveType): InsightBrief | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  const moveType =
    typeof row.move_type === 'string' && VALID_MOVE_TYPES.has(row.move_type as InsightMoveType)
      ? (row.move_type as InsightMoveType)
      : fallbackMove
  const turnMove = typeof row.turn_move === 'string' ? row.turn_move.trim() : ''
  const angle = typeof row.non_obvious_angle === 'string' ? row.non_obvious_angle.trim() : ''
  const forwardHook = typeof row.forward_hook === 'string' ? row.forward_hook.trim() : ''
  if (!turnMove) return null

  const graph = parseStringArray(row.load_bearing_graph, 3)

  const worldSharpen =
    typeof row.world_sharpen === 'string' && row.world_sharpen.trim()
      ? row.world_sharpen.trim()
      : null
  const priorWork =
    typeof row.prior_work_to_build_on === 'string' && row.prior_work_to_build_on.trim()
      ? row.prior_work_to_build_on.trim()
      : null
  const clusterHook =
    typeof row.cluster_thesis_hook === 'string' && row.cluster_thesis_hook.trim()
      ? row.cluster_thesis_hook.trim()
      : null

  return {
    move_type: moveType,
    turn_move: turnMove,
    non_obvious_angle: angle,
    load_bearing_graph: graph,
    load_bearing_assumptions: parseStringArray(row.load_bearing_assumptions, 2),
    world_sharpen: worldSharpen,
    falsifiers: parseStringArray(row.falsifiers, 2),
    forward_hook: forwardHook,
    prior_work_to_build_on: priorWork,
    cluster_thesis_hook: clusterHook,
  }
}

function formatPriorAgents(outputs: PriorAgentOutput[]): string {
  if (outputs.length === 0) return '(none)'
  return outputs
    .slice(0, 6)
    .map((o) => `- [${o.agent_type}] ${o.label}: ${o.summary}`)
    .join('\n')
}

function formatAnchors(anchors: PersonalizationAnchor[]): string {
  if (anchors.length === 0) return '(none)'
  return anchors.map((a) => `- [${a.kind}] ${a.label}: ${a.detail}`).join('\n')
}

function formatSearch(results: SearchResult[] | null): string {
  if (!results?.length) return '(none)'
  return results
    .slice(0, 5)
    .map((r, i) => `${i + 1}. ${r.title}: ${r.excerpt.slice(0, 200)}`)
    .join('\n')
}

function formatConnectedIdeas(staticContext: StaticContextBlock): string {
  if (!staticContext.connected_ideas.length) return '(none)'
  return staticContext.connected_ideas
    .slice(0, 4)
    .map((idea, i) => `${i + 1}. "${idea.content}"${idea.contradiction ? ' [contradiction]' : ''}`)
    .join('\n')
}

function formatDeepEvidence(params: {
  staticContext: StaticContextBlock
  searchResults: SearchResult[] | null
  deep: boolean
}): string {
  if (!params.deep) return ''

  const lines = [
    'DEEP EVIDENCE PASS:',
    '',
    `CONNECTED IDEAS:\n${formatConnectedIdeas(params.staticContext)}`,
    '',
    `CLUSTER IDEAS:\n${
      params.staticContext.synthesis?.cluster_ideas?.length
        ? params.staticContext.synthesis.cluster_ideas
            .slice(0, 4)
            .map((idea, i) => `${i + 1}. ${idea}`)
            .join('\n')
        : '(none)'
    }`,
    '',
    `PRIOR AGENT OUTPUTS (extended):\n${formatPriorAgents(params.staticContext.prior_agent_outputs)}`,
    '',
    `SEARCH RESULTS (extended):\n${formatSearch(params.searchResults)}`,
  ]

  return lines.join('\n')
}

const INSIGHT_BRIEF_SYSTEM = `You prepare an InsightBrief before Aevron writes a high-elevation reply. Output ONLY raw JSON — no markdown.

{
  "move_type": "develop_thread" | "stress_test" | "deliver_artifact" | "reframe_pivot" | "name_contradiction" | "build_on_answer",
  "turn_move": "one sentence: what this turn must accomplish",
  "non_obvious_angle": "one supported, relevant frame; empty when none is useful",
  "load_bearing_graph": ["0-3 specific, relevant context items; empty when none applies"],
  "load_bearing_assumptions": ["0-2 assumptions: if wrong, the reply collapses"],
  "world_sharpen": "one sentence external lens/method/precedent that changes a decision — or null",
  "falsifiers": ["0-2 concrete signals that would prove this frame wrong"],
  "forward_hook": "optional useful conclusion or next step; empty when none is needed",
  "prior_work_to_build_on": "one sentence: what prior agent output to extend — or null",
  "cluster_thesis_hook": "one sentence: how cluster thesis reframes this — or null"
}

Rules:
- load_bearing_graph must cite SPECIFIC material from inputs — never invent captures.
- non_obvious_angle, when useful, must fit the present inquiry. Do not invent novelty or use the argument ledger itself as the angle.
- forward_hook is optional. Empty is correct when the contribution is complete.
- Use prior_work_to_build_on or cluster_thesis_hook only when relevant to this turn; otherwise null.
- world_sharpen uses SEARCH RESULTS or world_frame when present; null otherwise.
- If the user message is comparative (multiple professions/options/horizons, supply vs need, trajectories), turn_move MUST require an in-body markdown table or matrix as the spine of the reply — never a verbal offer to build one later. forward_hook is optional; do not manufacture a decision after a complete artifact.`

const INSIGHT_BRIEF_RETRY_SUFFIX =
  '\n\nCRITICAL: Your prior response was not valid JSON. Output ONLY one raw JSON object matching the schema. No markdown fences. No commentary before or after.'

async function requestInsightBriefJson(
  userBlock: string,
  strict: boolean
): Promise<string> {
  const response = await getAnthropic().messages.create({
    model: HAIKU_MODEL,
    max_tokens: 900,
    system: strict ? `${INSIGHT_BRIEF_SYSTEM}${INSIGHT_BRIEF_RETRY_SUFFIX}` : INSIGHT_BRIEF_SYSTEM,
    messages: [{ role: 'user', content: userBlock }],
  })

  return collectTextBlocks(response.content as Array<{ type: string; text?: string }>)
}

export function deriveInsightBriefHeuristic(params: {
  message: string
  effectiveMode: TurnMode
  elevation: ElevationLevel
  substanceOverride: boolean
  engagement: string | null
  state: SessionState
  staticContext: StaticContextBlock
  retrievedIdeas: RetrievedIdea[]
  anchors: PersonalizationAnchor[]
  worldFrame: WorldFrame | null
}): InsightBrief {
  const moveType = moveTypeForMode(
    params.effectiveMode,
    params.substanceOverride,
    params.engagement
  )

  const artifactKind = detectArtifactRoom(params.message)

  const graphItems: string[] = []
  for (const anchor of params.anchors.slice(0, 2)) {
    graphItems.push(`${anchor.label}: ${anchor.detail}`)
  }
  const argumentContext = serializeArgumentLedger(normalizeSessionTensions(
    params.state.tensions, params.state.contradictions_flagged
  ))
  if (graphItems.length === 0 && params.retrievedIdeas[0]) {
    graphItems.push(`Retrieved capture: ${params.retrievedIdeas[0].content.slice(0, 120)}`)
  }
  if (graphItems.length === 0 && params.staticContext.idea_content.trim()) {
    graphItems.push(`Entry idea: ${params.staticContext.idea_content.slice(0, 120)}`)
  }

  const prior = params.staticContext.prior_agent_outputs[0]
  const clusterThesis = params.staticContext.synthesis?.cluster_thesis ?? null

  const artifactTurnMove =
    artifactKind === 'comparison'
      ? 'Emit an in-body comparative markdown table or matrix as the spine of this reply, then interpret what it means for THIS thinker.'
      : artifactKind === 'tradeoffs'
        ? 'Emit an in-body tradeoff board (table or two-column structure) as the spine, then recommend from THIS thinker\'s constraints.'
        : artifactKind === 'timeline'
          ? 'Emit an in-body phased timeline or roadmap as the spine, then name the load-bearing assumption between phases.'
          : artifactKind === 'ranking'
            ? 'Emit an in-body ranked list or priority table with the ranking criterion explicit, then defend the top choice against their graph.'
            : artifactKind === 'inventory'
              ? 'Emit an in-body inventory / catalogue of what exists vs what is missing, then name the sharpest gap for THIS thinker.'
              : artifactKind === 'process'
                ? 'Emit an in-body numbered process or playbook as the spine, with graph-authored decisions inside the steps.'
                : artifactKind === 'framework'
                  ? 'Emit an in-body named framework, taxonomy, or scorecard as the spine — not a vague verbal sketch.'
                  : artifactKind === 'general'
                    ? 'Emit the densest readable in-body artifact (table, outline, scorecard, or phased list) that answers the ask — do not only offer to build one later.'
                    : null

  return {
    move_type: moveType,
    turn_move:
      artifactTurnMove ??
      (moveType === 'deliver_artifact'
        ? 'Produce the requested deliverable with graph-authored decisions inside each section.'
        : moveType === 'stress_test'
          ? 'Test the claim against relevant evidence and explain when it survives the test.'
          : moveType === 'name_contradiction'
            ? 'Validate the proposed conflict against exact premises and prior resolutions; abstain when it is not a contradiction.'
            : 'Choose a supported clarification, extension, synthesis, or conclusion that serves the current inquiry.'),
    non_obvious_angle:
      params.worldFrame?.framework != null
        ? `${params.worldFrame.framework} — ${params.worldFrame.rationale}`
        : '',
    argument_context: argumentContext,
    load_bearing_graph: graphItems,
    load_bearing_assumptions: [],
    world_sharpen: params.worldFrame?.framework ?? null,
    falsifiers: [],
    forward_hook:
      artifactKind != null
        ? 'Finish the requested artifact; add a decision only if the request calls for one.'
        : moveType === 'deliver_artifact'
          ? 'End on the deliverable itself — no meta-instructions.'
          : 'Conclude when the contribution is complete; a next step is optional.',
    surface_forward_hook: userRequestedNextStep(params.message),
    prior_work_to_build_on: prior ? `${prior.label}: ${prior.summary}` : null,
    cluster_thesis_hook: clusterThesis,
  }
}

export async function deriveInsightBrief(params: {
  message: string
  effectiveMode: TurnMode
  elevation: ElevationLevel
  substanceOverride: boolean
  engagement: string | null
  state: SessionState
  staticContext: StaticContextBlock
  retrievedIdeas: RetrievedIdea[]
  anchors: PersonalizationAnchor[]
  worldFrame: WorldFrame | null
  searchResults: SearchResult[] | null
  deepEvidence?: boolean
}): Promise<InsightBrief> {
  const fallbackMove = moveTypeForMode(
    params.effectiveMode,
    params.substanceOverride,
    params.engagement
  )

  const userBlock = [
    `MESSAGE:\n${params.message}`,
    `MODE: ${params.effectiveMode} | ELEVATION: ${params.elevation}`,
    '',
    `ENTRY IDEA:\n${params.staticContext.idea_content || '(free exploration)'}`,
    '',
    `CLUSTER THESIS:\n${params.staticContext.synthesis?.cluster_thesis ?? '(none)'}`,
    '',
    `PRIOR AGENT OUTPUTS:\n${formatPriorAgents(params.staticContext.prior_agent_outputs)}`,
    '',
    `PERSONALIZATION ANCHORS:\n${formatAnchors(params.anchors)}`,
    '',
    `WORLD FRAME:\n${
      params.worldFrame
        ? `${params.worldFrame.framework} — ${params.worldFrame.rationale}`
        : '(none)'
    }`,
    '',
    `SEARCH RESULTS:\n${formatSearch(params.searchResults)}`,
    '',
    serializeArgumentLedger(normalizeSessionTensions(
      params.state.tensions, params.state.contradictions_flagged
    )) ?? 'SESSION ARGUMENT LEDGER: no recorded issues. Do not invent a conflict.',
    '',
    `RETRIEVED IDEAS:\n${
      params.retrievedIdeas.length > 0
        ? params.retrievedIdeas.map((idea, i) => `${i + 1}. "${idea.content}"`).join('\n')
        : '(none)'
    }`,
    '',
    `THOUGHT EVOLUTION:\n${params.staticContext.thought_evolution_injection ?? '(none)'}`,
    formatDeepEvidence({
      staticContext: params.staticContext,
      searchResults: params.searchResults,
      deep: params.deepEvidence === true,
    }),
  ]
    .filter((section) => section.length > 0)
    .join('\n')

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = await requestInsightBriefJson(userBlock, attempt > 0)
      const parsed = parseInsightBrief(extractJsonObject(text), fallbackMove)
      if (parsed) {
        if (attempt > 0) {
          console.log('[explorer-insight-brief] parsed on strict JSON retry')
        }
        return {
          ...parsed,
          surface_forward_hook: userRequestedNextStep(params.message),
          argument_context: serializeArgumentLedger(normalizeSessionTensions(
            params.state.tensions, params.state.contradictions_flagged
          )),
        }
      }
      console.warn('[explorer-insight-brief] parse returned null — retrying strict JSON')
    } catch (error) {
      console.warn(
        `[explorer-insight-brief] attempt ${attempt + 1} failed:`,
        error instanceof Error ? error.message : error
      )
    }
  }

  console.warn('[explorer-insight-brief] falling back to heuristic brief')
  return deriveInsightBriefHeuristic(params)
}

export function serializeInsightBrief(brief: InsightBrief): string {
  const lines = [
    'INSIGHT BRIEF (candidate reasoning — independently reassess relevance and support)',
    `Move type: ${brief.move_type}`,
    `Turn move: ${brief.turn_move}`,
  ]
  if (brief.argument_context) lines.push(brief.argument_context)
  if (brief.non_obvious_angle) lines.push(`Candidate angle (discard if unsupported or unnecessary): ${brief.non_obvious_angle}`)
  if (brief.load_bearing_graph.length) {
    lines.push('Candidate graph context (use only relevant, supported items):')
    lines.push(...brief.load_bearing_graph.map((g) => `- ${g}`))
  }

  if (brief.load_bearing_assumptions.length > 0) {
    lines.push('Load-bearing assumptions:')
    lines.push(...brief.load_bearing_assumptions.map((a) => `- ${a}`))
  }
  if (brief.world_sharpen) {
    lines.push(`World sharpen: ${brief.world_sharpen}`)
  }
  if (brief.falsifiers.length > 0) {
    lines.push('Falsifiers:')
    lines.push(...brief.falsifiers.map((f) => `- ${f}`))
  }
  if (brief.prior_work_to_build_on) {
    lines.push(`Prior work to build on: ${brief.prior_work_to_build_on}`)
  }
  if (brief.cluster_thesis_hook) {
    lines.push(`Cluster thesis hook: ${brief.cluster_thesis_hook}`)
  }
  if (brief.surface_forward_hook && brief.forward_hook) {
    lines.push(`Optional closing suggestion: ${brief.forward_hook}`)
  }
  lines.push(INSIGHT_PREP_EXECUTION)

  return lines.join('\n')
}

export function appendInsightBriefToTurnPlan(
  turnInstructions: string,
  brief: InsightBrief
): string {
  return `${turnInstructions}\n\n${serializeInsightBrief(brief)}`
}
