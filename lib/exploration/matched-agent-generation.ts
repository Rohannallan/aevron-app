/**
 * Invoke the matched output agent's existing generation path, using Explorer
 * session content as additional reasoning material — not as text to parse.
 *
 * Column values come from that agent's own structured output (the same fields
 * Developer already writes; Executor/Advisor/Analyst/Explainer native fields
 * projected onto the developments table). Triggered_by stays explorer_live.
 */

import { generateDeveloperOutputForIdea } from '@/app/agents/developer'
import { runExecutor } from '@/app/agents/executor'
import { runAdvisor, type AdvisorOutput } from '@/app/agents/advisor'
import { runAnalyst, type AnalystOutput } from '@/app/agents/analyst'
import { runExplainer, type ExplainerOutput } from '@/app/agents/explainer'
import {
  artifactToMarkdown,
  type CampaignBriefArtifact,
  type ExecutorOutput,
  type GenericExecutionPlan,
  type GTMArtifact,
  type HiringBriefArtifact,
  type PitchNarrativeArtifact,
  type ProductRoadmapArtifact,
} from '@/app/agents/executor-output'

const SESSION_CONTEXT_CAP = 24_000

const SONNET_46_INPUT_USD_PER_M = 3
const SONNET_46_OUTPUT_USD_PER_M = 15

export const ARTIFACT_GENERATION_AGENTS = new Set([
  'executor',
  'advisor',
  'analyst',
  'explainer',
  'developer',
])

export type MatchedAgentDevelopmentPayload = {
  opening_paragraph: string
  suggested_angles: string
  questions_to_explore: string[]
  development_mode: 'generative' | 'analytical' | 'conceptual'
  matching_agent: string
  generation_ms: number
  input_tokens: number | null
  output_tokens: number | null
  estimated_usd: number | null
  agent_output: Record<string, unknown>
}

export function estimateSonnet46Usd(
  inputTokens: number | null | undefined,
  outputTokens: number | null | undefined
): number | null {
  if (inputTokens == null || outputTokens == null) return null
  return (
    (inputTokens / 1_000_000) * SONNET_46_INPUT_USD_PER_M +
    (outputTokens / 1_000_000) * SONNET_46_OUTPUT_USD_PER_M
  )
}

export function formatExplorerSessionContext(
  messages: Array<{ role: string; content: string; turn_number: number | null }>
): string {
  const body = messages
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => {
      const who = m.role === 'user' ? 'Thinker' : 'Explorer'
      const turn = m.turn_number != null ? `Turn ${m.turn_number} — ` : ''
      return `${turn}${who}:\n${m.content.trim()}`
    })
    .filter((block) => block.trim().length > 0)
    .join('\n\n')

  const wrapped = `EXPLORER SESSION CONTEXT
The thinker already explored this live. Treat the transcript below as additional reasoning material alongside the idea's existing graph context. Produce your usual output in your usual schema. Do not copy the Explorer's wording, and do not treat the session as a draft of your artifact.

${body}`

  if (wrapped.length <= SESSION_CONTEXT_CAP) return wrapped
  return `${wrapped.slice(0, SESSION_CONTEXT_CAP)}\n\n[session context truncated]`
}

function joinAngles(parts: string[]): string {
  return parts
    .map((p) => p.trim())
    .filter(Boolean)
    .slice(0, 3)
    .join('\n\n')
}

function takeQuestions(parts: string[]): string[] {
  return parts.map((p) => p.trim()).filter(Boolean).slice(0, 5)
}

function payloadFromExecutorOutput(
  output: ExecutorOutput
): Pick<
  MatchedAgentDevelopmentPayload,
  'opening_paragraph' | 'suggested_angles' | 'questions_to_explore' | 'development_mode'
> {
  const artifact = output.artifact
  const markdown = artifactToMarkdown(output)

  if (artifact.artifact_type === 'gtm_outreach_sequence') {
    const a = artifact as GTMArtifact
    return {
      opening_paragraph: a.first_action.slice(0, 4000),
      suggested_angles: joinAngles([
        a.leverage_point.what_it_is,
        a.channel.audience_channel_fit,
        a.quality_throughput.craft_approach,
      ]).slice(0, 8000),
      questions_to_explore: takeQuestions([
        a.channel.validation_test,
        `${a.success_signal.metric} (${a.success_signal.timeframe})`,
        a.success_signal.validation_floor,
      ]),
      development_mode: 'generative',
    }
  }

  if (artifact.artifact_type === 'pitch_narrative') {
    const a = artifact as PitchNarrativeArtifact
    return {
      opening_paragraph: a.elevator_pitch.slice(0, 4000),
      suggested_angles: joinAngles([
        a.problem.statement,
        a.solution.what_it_does,
        a.ask.what,
      ]).slice(0, 8000),
      questions_to_explore: takeQuestions([
        a.problem.why_now,
        a.traction.metric,
        a.first_action,
      ]),
      development_mode: 'generative',
    }
  }

  if (artifact.artifact_type === 'campaign_brief') {
    const a = artifact as CampaignBriefArtifact
    return {
      opening_paragraph: `${a.core_message.headline}\n\n${a.first_action}`.slice(0, 4000),
      suggested_angles: joinAngles(
        a.channels.map((c) => `${c.channel}: ${c.why}`)
      ).slice(0, 8000),
      questions_to_explore: takeQuestions(
        a.success_metrics.map((m) => `${m.metric}: ${m.baseline} → ${m.target}`)
      ),
      development_mode: 'generative',
    }
  }

  if (artifact.artifact_type === 'product_roadmap') {
    const a = artifact as ProductRoadmapArtifact
    return {
      opening_paragraph: a.north_star.outcome.slice(0, 4000),
      suggested_angles: joinAngles([
        `${a.now.label}: ${a.now.focus}`,
        `${a.next.label}: ${a.next.focus}`,
        `Later: ${a.later.unlock_condition}`,
      ]).slice(0, 8000),
      questions_to_explore: takeQuestions([a.now.gate, a.next.gate, a.first_action]),
      development_mode: 'generative',
    }
  }

  if (artifact.artifact_type === 'hiring_brief') {
    const a = artifact as HiringBriefArtifact
    return {
      opening_paragraph: `${a.role.title} — ${a.role.why_now}`.slice(0, 4000),
      suggested_angles: joinAngles([
        a.success_profile.what_great_looks_like,
        a.sourcing.where_to_find_them,
        a.evaluation.work_sample,
      ]).slice(0, 8000),
      questions_to_explore: takeQuestions([
        a.evaluation.final_signal,
        a.first_action,
        ...a.success_profile.must_haves,
      ]),
      development_mode: 'generative',
    }
  }

  const a = artifact as GenericExecutionPlan
  const phaseAngles = a.phases.slice(0, 3).map((phase) => {
    const actions = phase.actions.map((step) => step.action).join('\n')
    return `**${phase.label}** (${phase.duration})\n${actions}`
  })
  return {
    opening_paragraph: [a.objective, a.context].filter(Boolean).join('\n\n').slice(0, 4000) ||
      markdown.slice(0, 4000),
    suggested_angles: (joinAngles(phaseAngles) || markdown).slice(0, 8000),
    questions_to_explore: takeQuestions([
      ...a.phases.map((phase) => phase.success_criteria),
      a.primary_risk,
      a.first_action,
    ]),
    development_mode: 'generative',
  }
}

function payloadFromAdvisorOutput(
  output: AdvisorOutput
): Pick<
  MatchedAgentDevelopmentPayload,
  'opening_paragraph' | 'suggested_angles' | 'questions_to_explore' | 'development_mode'
> {
  return {
    opening_paragraph: output.recommendation_reasoning.slice(0, 4000),
    suggested_angles: joinAngles(
      output.context_from_thinking.competing_explanations.length
        ? output.context_from_thinking.competing_explanations
        : output.context_from_thinking.relevant_captures
    ).slice(0, 8000),
    questions_to_explore: takeQuestions([
      output.what_to_find_out_first,
      output.context_from_thinking.contradiction ?? '',
      output.tension ?? '',
    ]),
    development_mode: 'generative',
  }
}

function payloadFromAnalystOutput(
  output: AnalystOutput
): Pick<
  MatchedAgentDevelopmentPayload,
  'opening_paragraph' | 'suggested_angles' | 'questions_to_explore' | 'development_mode'
> {
  return {
    opening_paragraph: output.what_numbers_say.slice(0, 4000),
    suggested_angles: joinAngles([
      output.hidden_signal,
      output.qualitative_gap,
      output.how_you_compare.your_position,
    ]).slice(0, 8000),
    questions_to_explore: takeQuestions([output.what_to_measure_next]),
    development_mode: 'analytical',
  }
}

function payloadFromExplainerOutput(
  output: ExplainerOutput
): Pick<
  MatchedAgentDevelopmentPayload,
  'opening_paragraph' | 'suggested_angles' | 'questions_to_explore' | 'development_mode'
> {
  return {
    opening_paragraph: output.explanation.slice(0, 4000),
    suggested_angles: joinAngles(
      output.existing_knowledge_bridge.from_graph.length
        ? output.existing_knowledge_bridge.from_graph
        : [output.understanding_gap, output.concrete_application]
    ).slice(0, 8000),
    questions_to_explore: takeQuestions([output.test_question]),
    development_mode: 'conceptual',
  }
}

export async function generateMatchedAgentDevelopment(args: {
  userId: string
  ideaId: string
  matchingAgent: string
  sessionContext: string
}): Promise<MatchedAgentDevelopmentPayload | null> {
  const options = {
    sessionContext: args.sessionContext,
    persist: false as const,
  }

  if (args.matchingAgent === 'executor') {
    const result = await runExecutor(args.userId, args.ideaId, options)
    if (!result.executed || !result.output) return null
    return {
      ...payloadFromExecutorOutput(result.output as unknown as ExecutorOutput),
      matching_agent: 'executor',
      generation_ms: result.generationMs ?? 0,
      input_tokens: result.inputTokens ?? null,
      output_tokens: result.outputTokens ?? null,
      estimated_usd: estimateSonnet46Usd(result.inputTokens, result.outputTokens),
      agent_output: result.output as unknown as Record<string, unknown>,
    }
  }

  if (args.matchingAgent === 'developer') {
    const result = await generateDeveloperOutputForIdea(
      args.userId,
      args.ideaId,
      args.sessionContext
    )
    if (!result) return null
    return {
      opening_paragraph: result.output.opening_paragraph,
      suggested_angles: result.output.suggested_angles.join('\n\n'),
      questions_to_explore: result.output.questions_to_explore,
      development_mode: result.output.development_mode,
      matching_agent: 'developer',
      generation_ms: result.generationMs,
      input_tokens: null,
      output_tokens: null,
      estimated_usd: null,
      agent_output: {
        suggested_angles: result.output.suggested_angles,
        mode_output: result.output.mode_output,
      },
    }
  }

  if (args.matchingAgent === 'advisor') {
    const result = await runAdvisor(args.userId, args.ideaId, options)
    if (!result.advised || !result.output) return null
    return {
      ...payloadFromAdvisorOutput(result.output),
      matching_agent: 'advisor',
      generation_ms: result.generationMs ?? 0,
      input_tokens: null,
      output_tokens: null,
      estimated_usd: null,
      agent_output: result.output as unknown as Record<string, unknown>,
    }
  }

  if (args.matchingAgent === 'analyst') {
    const result = await runAnalyst(args.userId, args.ideaId, options)
    if (!result.analysed || !result.output) return null
    return {
      ...payloadFromAnalystOutput(result.output),
      matching_agent: 'analyst',
      generation_ms: result.generationMs ?? 0,
      input_tokens: null,
      output_tokens: null,
      estimated_usd: null,
      agent_output: result.output as unknown as Record<string, unknown>,
    }
  }

  if (args.matchingAgent === 'explainer') {
    const result = await runExplainer(args.userId, args.ideaId, undefined, options)
    if (!result.explained || !result.output) return null
    return {
      ...payloadFromExplainerOutput(result.output),
      matching_agent: 'explainer',
      generation_ms: result.generationMs ?? 0,
      input_tokens: null,
      output_tokens: null,
      estimated_usd: null,
      agent_output: result.output as unknown as Record<string, unknown>,
    }
  }

  return null
}
