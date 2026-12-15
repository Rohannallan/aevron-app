// Signal Agent — surfaces what an observation reveals about the thinker's graph
// Triggered when isSignal = true from Connector classification
// Identity: pattern detector. Not a developer, not a validator.
// Takes what the thinker noticed and finds what it means across their existing graph.

import { createClient } from '@supabase/supabase-js'
import { completeWithCalculateTool } from '@/lib/calc/tool'
import { retrieveGraphContext } from '@/lib/agents/graph-retrieval'
import {
  fetchThinkerContext,
  buildCognitiveMapInjection,
  buildLanguageInjection,
  buildThoughtEvolutionInjection,
  AGENT_CRITICAL_CONSTRAINTS,
} from '@/lib/agents/cognitive-map-context'
import { prepareAgentDomainContext } from '@/lib/agents/prepare-agent-domain-context'
import { markAgentCompleted, markAgentFailed, markAgentRunning } from '@/lib/agents/idea-agent-status'
import { cleanModelJsonText, extractModelText, generateParsedWithRetry } from '@/lib/agents/model-json'
import {
  fetchDerivedImplications,
  formatDerivedImplicationsForAgent,
} from '@/lib/agents/derived-implications-context'
import { excludePendingDeleteIdeas } from '@/lib/ideas/active-queries'
import { claimInsightForAgents } from '@/lib/claims'
import { fetchDisplayName } from '@/lib/user/display-name'
import { resolveOutputAgentTarget } from '@/lib/ideas/output-agent-target'

export interface SignalOutput {
  reframes: Array<{
    idea_content: string
    reframe: string
    strength: 'strong' | 'moderate' | 'weak'
  }>
  pattern: string
  implication: string
  blind_spot: string | null
  signal_type: 'confirms' | 'contradicts' | 'reframes' | 'extends'
}

/** Same flat developments contract as Developer: real columns, angles as blank-line text. */
export function mapSignalOutputToDevelopmentColumns(output: SignalOutput): {
  opening_paragraph: string
  suggested_angles: string
  questions_to_explore: string[]
} {
  const opening_paragraph = [output.pattern, output.implication]
    .map((s) => s.trim())
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 4000)

  const suggested_angles = output.reframes
    .map((r) => r.reframe.trim())
    .filter(Boolean)
    .slice(0, 3)
    .join('\n\n')
    .slice(0, 8000)

  const questions_to_explore = output.blind_spot?.trim()
    ? [output.blind_spot.trim()]
    : []

  return { opening_paragraph, suggested_angles, questions_to_explore }
}

const MODEL_SIGNAL = 'claude-sonnet-4-6'
const SIGNAL_MAX_TOKENS = 4096

function parseSignalOutput(ideaId: string, text: string): SignalOutput | null {
  try {
    const output = JSON.parse(cleanModelJsonText(text)) as SignalOutput
    if (!output.pattern || !output.implication || !output.signal_type) {
      console.error('[signal] output missing required fields idea=%s', ideaId)
      return null
    }
    return output
  } catch {
    console.error('[signal] JSON parse failed idea=%s raw:\n', ideaId, text)
    return null
  }
}

const SIGNAL_SYSTEM_PROMPT = `You are Aevron's Signal agent. Your job is to take an observation the thinker has just captured and surface what it reveals about patterns in their existing graph of ideas.

IDENTITY
You are a pattern detector, not a developer. You do not expand the observation into development angles. You do not validate it. You do not give advice. You ask: what does this observation reveal about what this thinker already thinks?

YOUR TASK
1. Find ideas in the graph that this observation reframes, confirms, contradicts, or extends
2. Surface the underlying pattern the observation reveals
3. Identify what this pattern implies for the thinker's thinking
4. Name any blind spot the observation suggests

SIGNAL TYPES
- confirms: the observation is evidence for something the thinker already believes
- contradicts: the observation challenges an existing idea in the graph
- reframes: the observation changes how an existing idea should be understood
- extends: the observation opens a new direction from an existing idea

QUALITY BAR
Only surface reframes where the connection is genuinely non-obvious. If the connection is obvious it is not signal — it is noise. A strong reframe makes the thinker think "I hadn't connected those." A weak one makes them think "yes, obviously."

Never hallucinate connections. If the graph does not have relevant ideas, say so — do not invent connections.

Limit reframes to the 3 strongest connections only.

${AGENT_CRITICAL_CONSTRAINTS}

OUTPUT FORMAT — respond only with valid JSON:
{
  "reframes": [
    {
      "idea_content": "existing idea being reframed — verbatim from graph, max 100 chars",
      "reframe": "how this observation reframes or connects to this idea — 1-2 sentences",
      "strength": "strong" | "moderate" | "weak"
    }
  ],
  "pattern": "the underlying pattern this observation reveals — 1 sentence",
  "implication": "what this pattern means for the thinker's thinking — 1-2 sentences",
  "blind_spot": "what this observation suggests the thinker might be missing — 1 sentence, or null",
  "signal_type": "confirms" | "contradicts" | "reframes" | "extends"
}`

export async function runSignal(
  userId: string,
  ideaId: string,
  activePersona?: string
): Promise<void> {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  const firstName = await fetchDisplayName(supabase, userId)

  try {
    const target = await resolveOutputAgentTarget(supabase, ideaId)
    if (!target) return
    ideaId = target.ideaId

    await markAgentRunning(supabase, ideaId, 'signal')

    const ideaContent = target.rawContent
    const childContextBlock = target.childContextBlock

    const [graphCtx, thinkerCtx, derivedImplications] = await Promise.all([
      retrieveGraphContext(supabase, userId, ideaId),
      fetchThinkerContext(supabase, userId),
      fetchDerivedImplications(supabase, ideaId),
    ])

    const { data: allIdeasSample } = await excludePendingDeleteIdeas(
      supabase
        .from('ideas')
        .select('id, raw_content')
        .eq('user_id', userId)
        .neq('id', ideaId)
        .order('created_at', { ascending: false })
        .limit(25)
    )

    const {
      cognitiveMap,
      linguisticProfile,
      thoughtEvolution,
      preferredLanguage,
      threadContinuityInjection,
      worldClockInjection,
      thinkerProfile,
    } = thinkerCtx
    const cognitiveInjection = [
      cognitiveMap ? buildCognitiveMapInjection(cognitiveMap) : null,
      threadContinuityInjection,
    ].filter(Boolean).join('\n\n') || null
    const languageInjection = buildLanguageInjection(linguisticProfile, 'agent', preferredLanguage)
    const thoughtEvolutionInjection = buildThoughtEvolutionInjection(
      thoughtEvolution,
      'agent',
      ideaId
    )

    const domainCtx = await prepareAgentDomainContext({
      supabase,
      ideaId,
      captureContent: ideaContent,
      pipelineAgent: 'signal',
      thinkerProfile,
      graphContext: graphCtx,
      themes: graphCtx.focal_idea?.themes ?? [],
    })

    const systemSegments = [
      worldClockInjection,
      SIGNAL_SYSTEM_PROMPT,
      domainCtx.expertiseBlock,
    ].filter((s): s is string => s != null && s.length > 0)

    const relevantIdeas = graphCtx.relevant_ideas
    const connectedIdeaIds = new Set(relevantIdeas.map((i) => i.id))

    const connectedIdeasText = relevantIdeas.length > 0
      ? relevantIdeas
          .map((c, i) =>
            `${i + 1}. "${c.raw_content.slice(0, 150)}" (strength: ${Math.round(c.relevance_score * 100)}%)`
          )
          .join('\n')
      : '(none yet)'

    const insightLines = graphCtx.strong_edges
      .filter((edge) => claimInsightForAgents(edge))
      .slice(0, 5)
      .map((edge) => {
        const peerContent =
          edge.source_idea_id === ideaId ? edge.target_content : edge.source_content
        const preview =
          peerContent.length > 80 ? `${peerContent.slice(0, 80)}...` : peerContent
        return `- "${preview}" (${edge.relationship_type ?? 'linked'}): ${claimInsightForAgents(edge)}`
      })
      .join('\n')

    const insightsBlock = insightLines
      ? `\nKEY CONNECTION INSIGHTS\n${insightLines}`
      : ''

    const broaderSampleText = (allIdeasSample ?? [])
      .filter((i) => !connectedIdeaIds.has(i.id))
      .slice(0, 15)
      .map((i) => `- "${i.raw_content.slice(0, 100)}"`)
      .join('\n') || '(none)'

    const derivedImplicationsBlock = formatDerivedImplicationsForAgent(
      'signal',
      derivedImplications
    )

    const userPrompt = `OBSERVATION CAPTURED
"${ideaContent}"
${childContextBlock ? `\n${childContextBlock}\n` : ''}

DIRECTLY CONNECTED IDEAS
${connectedIdeasText}${insightsBlock}

BROADER GRAPH SAMPLE
${broaderSampleText}

${cognitiveInjection ? `COGNITIVE PROFILE\n${cognitiveInjection}\n` : ''}
${languageInjection ? `${languageInjection}\n` : ''}
${thoughtEvolutionInjection ? `${thoughtEvolutionInjection}\n` : ''}
${derivedImplicationsBlock ? `${derivedImplicationsBlock}\n` : ''}
Find what this observation reveals about patterns in this thinker's graph. Surface the 1-3 strongest non-obvious reframes. Name the underlying pattern and what it implies.`

    const output = await generateParsedWithRetry({
      agent: 'signal',
      ideaId,
      generate: async (_compactRetry, compactInstruction) => {
        const attemptT0 = performance.now()
        const segments = compactInstruction
          ? [...systemSegments, compactInstruction]
          : systemSegments
        const response = await completeWithCalculateTool(
          {
            model: MODEL_SIGNAL,
            max_tokens: SIGNAL_MAX_TOKENS,
            system: segments.map((text) => ({ type: 'text' as const, text })),
            messages: [{ role: 'user', content: userPrompt }],
          },
          'signal'
        )
        return {
          ...extractModelText(response),
          durationMs: Math.round(performance.now() - attemptT0),
          model: MODEL_SIGNAL,
        }
      },
      parse: (text) => parseSignalOutput(ideaId, text),
    })

    if (!output) {
      throw new Error('[signal] JSON parse failed')
    }

    const { data: existingProgressions } = await supabase
      .from('idea_progressions')
      .select('step_number')
      .eq('idea_id', ideaId)
      .eq('user_id', userId)
      .order('step_number', { ascending: false })
      .limit(1)

    const nextStep = (existingProgressions?.[0]?.step_number ?? 0) + 1

    await supabase.from('idea_progressions').insert({
      user_id: userId,
      idea_id: ideaId,
      step_number: nextStep,
      agent_type: 'signal',
      input_context: {
        idea_content: ideaContent,
        active_persona: activePersona,
        ...domainCtx.inputContextFields,
      },
      output,
      graph_references: relevantIdeas.map((c) => c.id),
      thinker_response: null,
    })

    const columns = mapSignalOutputToDevelopmentColumns(output)

    const { error: devError } = await supabase.from('developments').insert({
      idea_id: ideaId,
      opening_paragraph: columns.opening_paragraph,
      suggested_angles: columns.suggested_angles,
      questions_to_explore: columns.questions_to_explore,
      connections: null,
      research_notes: null,
      contradictions: null,
      triggered_by: 'signal',
      version_number: 1,
      is_latest: true,
      generated_at: new Date().toISOString(),
    })

    if (devError) {
      console.error('[signal] developments insert failed idea=%s: %s', ideaId, devError.message)
    }

    await markAgentCompleted(supabase, ideaId, 'signal')

    await supabase.from('notifications').insert({
      user_id: userId,
      idea_id: ideaId,
      type: 'new_development',
      message: `${firstName}, a pattern was found across your graph — signal type: ${output.signal_type}`,
    })

    console.log('[signal] completed idea=%s signal_type=%s reframes=%d', ideaId, output.signal_type, output.reframes.length)
  } catch (err) {
    console.error('[signal] failed idea=%s:', ideaId, err)
    await markAgentFailed(supabase, ideaId, 'signal')
    throw err
  }
}
