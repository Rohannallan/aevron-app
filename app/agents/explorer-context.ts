import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  AgentThreeOutput,
  ConnectedIdeaContext,
  PriorAgentOutput,
  StaticContextBlock,
  SynthesisContext,
  ThinkerGraphProfile,
} from '@/app/agents/explorer-types'
import { getStaticThinkerProfile } from '@/app/agents/explorer-types'
import {
  buildCognitiveMapInjection,
  buildLanguageInjection,
  buildThoughtEvolutionInjection,
  EXPLORATION_COGNITIVE_INSTRUCTIONS,
  fetchThinkerContext,
} from '@/lib/agents/cognitive-map-context'
import {
  buildThinkerProfileContext,
  formatThinkerProfileForAgent,
} from '@/lib/types/thinker-profile'
import { excludePendingDeleteIdeas } from '@/lib/ideas/active-queries'
import { buildContentVoiceInjection } from '@/lib/exploration/content-voice'
import {
  retrieveGraphContext,
  formatGraphContextForAgent,
  GRAPH_NARRATIVE_CONNECTION_FLOOR,
  type GraphContext,
} from '@/lib/agents/graph-retrieval'
import {
  fetchDerivedImplications,
  formatDerivedImplicationsForAgent,
} from '@/lib/agents/derived-implications-context'

function pct(score: number | null | undefined): string {
  return `${Math.round((score ?? 0) * 100)}`
}

/**
 * Adapts retrieveGraphContext's return shape onto the existing
 * ConnectedIdeaContext[] shape serializeStaticContext() already expects, so
 * the prompt-serialization code for CONNECTED IDEAS doesn't need to change.
 * relevant_ideas carries the ranked idea list; strong_edges carries the
 * insight/contradiction detail for the subset of those ideas with a strong
 * edge back to the focal idea — matched here by peer id.
 */
function mapGraphContextToConnectedIdeas(ctx: GraphContext): ConnectedIdeaContext[] {
  const focalId = ctx.focal_idea?.id
  const edgeByPeerId = new Map<string, (typeof ctx.strong_edges)[number]>()
  for (const edge of ctx.strong_edges) {
    const peerId = edge.source_idea_id === focalId ? edge.target_idea_id : edge.source_idea_id
    const existing = edgeByPeerId.get(peerId)
    if (!existing || edge.strength_score > existing.strength_score) {
      edgeByPeerId.set(peerId, edge)
    }
  }

  return ctx.relevant_ideas.map((idea) => {
    const edge = edgeByPeerId.get(idea.id)
    return {
      id: idea.id,
      content: idea.raw_content,
      strength_score: edge?.strength_score ?? idea.relevance_score,
      insight: edge?.insight ?? null,
      insight_score: edge?.insight_score ?? null,
      contradiction: edge?.contradiction ?? false,
      contradiction_reason: edge?.contradiction_reason ?? null,
    }
  })
}

export async function buildStaticContext(
  userId: string,
  ideaId: string,
  supabase: SupabaseClient,
  priorExplorationInjection?: string | null
): Promise<StaticContextBlock> {
  try {
    const [
      { data: idea },
      { data: development },
      { data: profile },
      { data: progressions },
    ] = await Promise.all([
      supabase
        .from('ideas')
        .select(
          'id, raw_content, themes, contradiction_flag, is_parent, is_child, parent_idea_id, project_name'
        )
        .eq('id', ideaId)
        .eq('user_id', userId)
        .single(),
      supabase
        .from('developments')
        .select('suggested_angles, opening_paragraph, questions_to_explore, development_mode, mode_output')
        .eq('idea_id', ideaId)
        .eq('is_latest', true)
        .maybeSingle(),
      supabase
        .from('user_profiles')
        .select(`
          persona, primary_domain, output_type, thinking_phase,
          depth_preference, evidence_preference,
          founder_stage, founder_primary_goal, founder_constraint,
          style_fingerprint,
          expression_samples,
          research_depth, evidence_type, piece_length, audience
        `)
        .eq('user_id', userId)
        .maybeSingle(),
      supabase
        .from('idea_progressions')
        .select('agent_type, output, created_at')
        .eq('idea_id', ideaId)
        .eq('user_id', userId)
        .order('created_at', { ascending: true }),
    ])

    function summariseProgressionOutput(agentType: string, output: Record<string, unknown>): string {
      switch (agentType) {
        case 'validator': {
          const verdict = output.verdict as string ?? 'unknown'
          const reasoning = output.verdict_reasoning as string ?? ''
          return `Verdict: ${verdict}. ${reasoning.slice(0, 200)}${reasoning.length > 200 ? '...' : ''}`
        }
        case 'advisor': {
          const rec = output.recommendation as string ?? 'unknown'
          const reasoning = output.recommendation_reasoning as string ?? ''
          return `Recommendation: ${rec}. ${reasoning.slice(0, 200)}${reasoning.length > 200 ? '...' : ''}`
        }
        case 'analyst': {
          const signal = (output.how_you_compare as Record<string, unknown>)?.signal as string ?? 'unclear'
          const hidden = output.hidden_signal as string ?? ''
          return `Signal: ${signal}. ${hidden.slice(0, 200)}${hidden.length > 200 ? '...' : ''}`
        }
        case 'executor': {
          const artifactType = output.artifact_type as string ?? 'plan'
          const artifact = output.artifact as Record<string, unknown> ?? {}
          const firstAction = artifact.first_action as string ?? ''
          return `Artifact: ${artifactType}. First action: ${firstAction.slice(0, 150)}${firstAction.length > 150 ? '...' : ''}`
        }
        case 'explainer': {
          const gap = output.understanding_gap as string ?? ''
          return `Explained. Key gap identified: ${gap.slice(0, 200)}${gap.length > 200 ? '...' : ''}`
        }
        case 'developer': {
          const opening = output.opening_paragraph as string ?? ''
          return `Developed. ${opening.slice(0, 200)}${opening.length > 200 ? '...' : ''}`
        }
        case 'signal': {
          const pattern = output.pattern as string ?? ''
          const signalType = output.signal_type as string ?? 'unknown'
          return `Signal type: ${signalType}. Pattern: ${pattern.slice(0, 200)}${pattern.length > 200 ? '...' : ''}`
        }
        case 'implication': {
          const implications = (output.implications as Array<{ implication: string; confidence: number }>) ?? []
          if (implications.length === 0) return 'No implications derived.'
          const top = implications[0]
          const more = implications.length > 1 ? ` (+${implications.length - 1} more)` : ''
          return `Derived: "${top.implication.slice(0, 150)}${top.implication.length > 150 ? '...' : ''}" (confidence: ${top.confidence.toFixed(2)})${more}`
        }
        default:
          return `${agentType} output available.`
      }
    }

    const AGENT_ABBREVIATIONS: Record<string, string> = {
      developer: 'D', validator: 'V', advisor: 'Ad',
      analyst: 'An', executor: 'E', explainer: 'Ex', signal: 'S',
    }

    const agentCounts: Record<string, number> = {}
    const prior_agent_outputs: PriorAgentOutput[] = (progressions ?? []).map((p) => {
      const abbr = AGENT_ABBREVIATIONS[p.agent_type] ?? p.agent_type.slice(0, 2).toUpperCase()
      agentCounts[p.agent_type] = (agentCounts[p.agent_type] ?? 0) + 1
      return {
        agent_type: p.agent_type,
        label: `${abbr}${agentCounts[p.agent_type]}`,
        summary: summariseProgressionOutput(p.agent_type, (p.output ?? {}) as Record<string, unknown>),
        created_at: p.created_at ?? '',
      }
    })

    if (!idea) {
      throw new Error('[explorer-context] idea not found')
    }

    const clusterIdeas: Array<{
      id: string
      raw_content: string
      dimension_label: string | null
      is_parent: boolean
      decomposition_order: number | null
    }> = []

    if (idea.is_parent) {
      const { data: children } = await supabase
        .from('ideas')
        .select('id, raw_content, dimension_label, is_parent, decomposition_order')
        .eq('parent_idea_id', idea.id)
        .eq('user_id', userId)
        .order('decomposition_order', { ascending: true })

      if (children) {
        clusterIdeas.push(
          ...children.map((c) => ({ ...c, is_parent: false }))
        )
      }
    }

    if (idea.is_child && idea.parent_idea_id) {
      const { data: parent } = await supabase
        .from('ideas')
        .select('id, raw_content, dimension_label, is_parent, decomposition_order')
        .eq('id', idea.parent_idea_id)
        .single()

      const { data: siblings } = await supabase
        .from('ideas')
        .select('id, raw_content, dimension_label, is_parent, decomposition_order')
        .eq('parent_idea_id', idea.parent_idea_id)
        .eq('user_id', userId)
        .neq('id', ideaId)
        .order('decomposition_order', { ascending: true })

      if (parent) {
        clusterIdeas.push({ ...parent, is_parent: true })
      }
      if (siblings) {
        clusterIdeas.push(
          ...siblings.map((s) => ({ ...s, is_parent: false }))
        )
      }
    }

    const agentThreeOutput: AgentThreeOutput = {
      suggested_angles: development?.development_mode === 'analytical' || development?.development_mode === 'conceptual'
        ? development?.mode_output?.pressure_question ? [development.mode_output.pressure_question] : []
        : development?.suggested_angles?.split('\n\n').filter(Boolean) ?? [],
      opening_paragraph: development?.development_mode === 'analytical' && development?.mode_output
        ? [
            development.mode_output.unexplored_implication,
            development.mode_output.methodological_gap,
            development.mode_output.structural_analogy,
            development.mode_output.pressure_question,
          ].filter(Boolean).join(' | ')
        : development?.development_mode === 'conceptual' && development?.mode_output
        ? [
            development.mode_output.counterposition,
            development.mode_output.stress_test,
            development.mode_output.hidden_assumption,
            development.mode_output.pressure_question,
          ].filter(Boolean).join(' | ')
        : development?.opening_paragraph ?? null,
      questions_to_explore: development?.questions_to_explore ?? [],
    }

    // Mandatory first step every output agent already takes — see graph-retrieval.ts.
    // Retrieves the connected-idea context that used to come from a bespoke
    // top-10-source + top-10-target raw-strength query sliced to 5.
    const graphContext = await retrieveGraphContext(supabase, userId, ideaId)
    const graphContextNarrative = formatGraphContextForAgent(graphContext, {
      narrativeConnectionFloor: GRAPH_NARRATIVE_CONNECTION_FLOOR,
      agent: 'explorer',
    })
    console.log(
      '[explorer-context] graph context idea=%s relevant_ideas=%d strong_edges=%d narrative_floor=%s narrative_chars=%d',
      ideaId,
      graphContext.relevant_ideas.length,
      graphContext.strong_edges.length,
      GRAPH_NARRATIVE_CONNECTION_FLOOR,
      graphContextNarrative.length
    )

    const connectedIdeas: ConnectedIdeaContext[] = mapGraphContextToConnectedIdeas(graphContext)
      .filter((entry) => entry.content.length > 0)

    const derivedImplications = await fetchDerivedImplications(supabase, ideaId)
    const derivedImplicationsInjection = formatDerivedImplicationsForAgent(
      'explorer',
      derivedImplications
    )

    const { data: synthesis } = await supabase
      .from('syntheses')
      .select('title, cluster_idea_ids')
      .eq('user_id', userId)
      .contains('cluster_idea_ids', [ideaId])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    let synthesisContext: SynthesisContext | null = null
    if (synthesis) {
      const otherIds = (synthesis.cluster_idea_ids ?? [])
        .filter((id: string) => id !== ideaId)
        .slice(0, 3)

      let clusterIdeas: string[] = []
      if (otherIds.length > 0) {
        const { data: clusterIdeaRows } = await excludePendingDeleteIdeas(
          supabase
            .from('ideas')
            .select('raw_content')
            .in('id', otherIds)
            .eq('user_id', userId)
        )
        clusterIdeas = (clusterIdeaRows ?? []).map((row) => row.raw_content)
      }

      synthesisContext = {
        cluster_thesis: synthesis.title ?? null,
        cluster_ideas: clusterIdeas,
      }
    }

    const { data: allIdeas } = await excludePendingDeleteIdeas(
      supabase.from('ideas').select('themes').eq('user_id', userId)
    )

    const themeCounts = new Map<string, number>()
    for (const row of allIdeas ?? []) {
      for (const theme of row.themes ?? []) {
        themeCounts.set(theme, (themeCounts.get(theme) ?? 0) + 1)
      }
    }
    const topThemes = [...themeCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([theme]) => theme)

    const { data: userIdeas } = await excludePendingDeleteIdeas(
      supabase.from('ideas').select('id').eq('user_id', userId)
    )
    const userIdeaIds = (userIdeas ?? []).map((row) => row.id)

    const connectionCounts = new Map<string, number>()
    if (userIdeaIds.length > 0) {
      const [{ data: allSourceEdges }, { data: allTargetEdges }] = await Promise.all([
        supabase
          .from('knowledge_graph_edges')
          .select('source_idea_id, target_idea_id')
          .in('source_idea_id', userIdeaIds)
          .is('archived_at', null),
        supabase
          .from('knowledge_graph_edges')
          .select('source_idea_id, target_idea_id')
          .in('target_idea_id', userIdeaIds)
          .is('archived_at', null),
      ])

      for (const edge of [...(allSourceEdges ?? []), ...(allTargetEdges ?? [])]) {
        if (userIdeaIds.includes(edge.source_idea_id)) {
          connectionCounts.set(
            edge.source_idea_id,
            (connectionCounts.get(edge.source_idea_id) ?? 0) + 1
          )
        }
        if (userIdeaIds.includes(edge.target_idea_id)) {
          connectionCounts.set(
            edge.target_idea_id,
            (connectionCounts.get(edge.target_idea_id) ?? 0) + 1
          )
        }
      }
    }

    const topConnectedIds = [...connectionCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id]) => id)

    let topConnectedContents: string[] = []
    if (topConnectedIds.length > 0) {
      const { data: connectedIdeaRows } = await excludePendingDeleteIdeas(
        supabase
          .from('ideas')
          .select('raw_content')
          .in('id', topConnectedIds)
          .eq('user_id', userId)
      )
      topConnectedContents = (connectedIdeaRows ?? []).map((row) => row.raw_content)
    }

    const styleFingerprint =
      profile?.style_fingerprint && typeof profile.style_fingerprint === 'object'
        ? (profile.style_fingerprint as Record<string, string>)
        : null

    const thinkerProfile: ThinkerGraphProfile = {
      persona: profile?.persona ?? null,
      primary_domain: profile?.primary_domain ?? null,
      output_type: profile?.output_type ?? null,
      thinking_phase: profile?.thinking_phase ?? null,
      depth_preference: profile?.depth_preference ?? null,
      evidence_preference: profile?.evidence_preference ?? null,
      founder_stage: profile?.founder_stage ?? null,
      founder_primary_goal: profile?.founder_primary_goal ?? null,
      founder_constraint: profile?.founder_constraint ?? null,
      style_fingerprint: styleFingerprint,
      // Legacy fallbacks
      research_depth: profile?.research_depth ?? null,
      evidence_type: profile?.evidence_type ?? null,
      piece_length: profile?.piece_length ?? null,
      audience: profile?.audience ?? null,
      top_themes: topThemes,
      most_connected_ideas: topConnectedContents,
    }

    const { cognitiveMap, linguisticProfile, thoughtEvolution, preferredLanguage, threadContinuityInjection } =
      await fetchThinkerContext(supabase, userId)
    const cognitive_map_injection = cognitiveMap
      ? buildCognitiveMapInjection(cognitiveMap)
      : null
    const language_injection = buildLanguageInjection(
      linguisticProfile,
      'exploration',
      preferredLanguage
    )
    const thought_evolution_injection = buildThoughtEvolutionInjection(
      thoughtEvolution,
      'explorer',
      ideaId
    )
    const expressionSamples = Array.isArray(profile?.expression_samples)
      ? (profile.expression_samples as string[])
      : []
    const content_voice_injection = buildContentVoiceInjection(
      linguisticProfile,
      styleFingerprint,
      expressionSamples,
      preferredLanguage,
      cognitive_map_injection
    )

    return {
      idea_id: ideaId,
      idea_content: idea.raw_content,
      agent_three_output: agentThreeOutput,
      connected_ideas: connectedIdeas,
      synthesis: synthesisContext,
      cluster:
        clusterIdeas.length > 0
          ? {
              project_name: idea.project_name ?? null,
              is_parent: idea.is_parent ?? false,
              is_child: idea.is_child ?? false,
              ideas: clusterIdeas,
            }
          : null,
      thinker_profile: thinkerProfile,
      cognitive_map_injection,
      language_injection,
      thought_evolution_injection,
      prior_exploration_injection: priorExplorationInjection ?? null,
      content_voice_injection,
      thread_activity_injection: threadContinuityInjection,
      prior_agent_outputs,
      derived_implications_injection: derivedImplicationsInjection,
    }
  } catch (error) {
    console.error('[explorer-context] failed to build static context:', error)
    throw error
  }
}

async function buildGraphThinkerProfile(
  userId: string,
  supabase: SupabaseClient,
  profile: {
    persona: string | null
    primary_domain: string | null
    output_type: string | null
    thinking_phase: string | null
    depth_preference: string | null
    evidence_preference: string | null
    founder_stage: string | null
    founder_primary_goal: string | null
    founder_constraint: string | null
    style_fingerprint: unknown
    // Legacy — kept during transition
    research_depth: string | null
    evidence_type: string | null
    piece_length: string | null
    audience: string | null
  } | null
): Promise<ThinkerGraphProfile> {
  const { data: allIdeas } = await excludePendingDeleteIdeas(
    supabase.from('ideas').select('themes').eq('user_id', userId)
  )

  const themeCounts = new Map<string, number>()
  for (const row of allIdeas ?? []) {
    for (const theme of row.themes ?? []) {
      themeCounts.set(theme, (themeCounts.get(theme) ?? 0) + 1)
    }
  }
  const topThemes = [...themeCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([theme]) => theme)

  const { data: userIdeas } = await excludePendingDeleteIdeas(
    supabase.from('ideas').select('id').eq('user_id', userId)
  )
  const userIdeaIds = (userIdeas ?? []).map((row) => row.id)

  const connectionCounts = new Map<string, number>()
  if (userIdeaIds.length > 0) {
    const [{ data: allSourceEdges }, { data: allTargetEdges }] = await Promise.all([
      supabase
        .from('knowledge_graph_edges')
        .select('source_idea_id, target_idea_id')
        .in('source_idea_id', userIdeaIds)
        .is('archived_at', null),
      supabase
        .from('knowledge_graph_edges')
        .select('source_idea_id, target_idea_id')
        .in('target_idea_id', userIdeaIds)
        .is('archived_at', null),
    ])

    for (const edge of [...(allSourceEdges ?? []), ...(allTargetEdges ?? [])]) {
      if (userIdeaIds.includes(edge.source_idea_id)) {
        connectionCounts.set(
          edge.source_idea_id,
          (connectionCounts.get(edge.source_idea_id) ?? 0) + 1
        )
      }
      if (userIdeaIds.includes(edge.target_idea_id)) {
        connectionCounts.set(
          edge.target_idea_id,
          (connectionCounts.get(edge.target_idea_id) ?? 0) + 1
        )
      }
    }
  }

  const topConnectedIds = [...connectionCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([id]) => id)

  let topConnectedContents: string[] = []
  if (topConnectedIds.length > 0) {
    const { data: connectedIdeaRows } = await excludePendingDeleteIdeas(
      supabase
        .from('ideas')
        .select('raw_content')
        .in('id', topConnectedIds)
        .eq('user_id', userId)
    )
    topConnectedContents = (connectedIdeaRows ?? []).map((row) => row.raw_content)
  }

  const styleFingerprint =
    profile?.style_fingerprint && typeof profile.style_fingerprint === 'object'
      ? (profile.style_fingerprint as Record<string, string>)
      : null

  return {
    persona: profile?.persona ?? null,
    primary_domain: profile?.primary_domain ?? null,
    output_type: profile?.output_type ?? null,
    thinking_phase: profile?.thinking_phase ?? null,
    depth_preference: profile?.depth_preference ?? null,
    evidence_preference: profile?.evidence_preference ?? null,
    founder_stage: profile?.founder_stage ?? null,
    founder_primary_goal: profile?.founder_primary_goal ?? null,
    founder_constraint: profile?.founder_constraint ?? null,
    style_fingerprint: styleFingerprint,
    // Legacy fallbacks
    research_depth: profile?.research_depth ?? null,
    evidence_type: profile?.evidence_type ?? null,
    piece_length: profile?.piece_length ?? null,
    audience: profile?.audience ?? null,
    top_themes: topThemes,
    most_connected_ideas: topConnectedContents,
  }
}

export async function buildFreeStaticContext(
  userId: string,
  entryAngle: string,
  supabase: SupabaseClient,
  previousSessionSummary?: string | null
): Promise<StaticContextBlock> {
  const { data: profile } = await supabase
    .from('user_profiles')
    .select(`
      persona, primary_domain, output_type, thinking_phase,
      depth_preference, evidence_preference,
      founder_stage, founder_primary_goal, founder_constraint,
      style_fingerprint,
      expression_samples,
      research_depth, evidence_type, piece_length, audience
    `)
    .eq('user_id', userId)
    .maybeSingle()

  const thinkerProfile = await buildGraphThinkerProfile(userId, supabase, profile)
  const { cognitiveMap, linguisticProfile, thoughtEvolution, preferredLanguage, threadContinuityInjection } =
    await fetchThinkerContext(supabase, userId)

  const styleFingerprint =
    profile?.style_fingerprint && typeof profile.style_fingerprint === 'object'
      ? (profile.style_fingerprint as Record<string, string>)
      : null
  const expressionSamples = Array.isArray(profile?.expression_samples)
    ? (profile.expression_samples as string[])
    : []

  const cognitiveInjection = cognitiveMap
    ? buildCognitiveMapInjection(cognitiveMap)
    : null
  const thoughtEvolutionInjection = buildThoughtEvolutionInjection(thoughtEvolution, 'explorer')
  const content_voice_injection = buildContentVoiceInjection(
    linguisticProfile,
    styleFingerprint,
    expressionSamples,
    preferredLanguage,
    cognitiveInjection
  )

  const staticContext: StaticContextBlock = {
    idea_id: '',
    idea_content: entryAngle,
    agent_three_output: {
      suggested_angles: [],
      opening_paragraph: null,
      questions_to_explore: [],
    },
    connected_ideas: [],
    synthesis: null,
    cluster: null,
    thinker_profile: thinkerProfile,
    cognitive_map_injection: cognitiveInjection,
    language_injection: buildLanguageInjection(
      linguisticProfile,
      'exploration',
      preferredLanguage
    ),
    thought_evolution_injection: thoughtEvolutionInjection,
    prior_exploration_injection: previousSessionSummary ?? null,
    content_voice_injection,
    thread_activity_injection: threadContinuityInjection,
    prior_agent_outputs: [],
  }

  return staticContext
}

export function serializeStaticContext(block: StaticContextBlock): string {
  const thinkerProfile = getStaticThinkerProfile(block)

  const lines: string[] = []
  const isFreeExploration = !block.idea_id

  if (isFreeExploration) {
    lines.push('OPENING THOUGHT (free exploration — no single core idea in the graph)')
    lines.push(`"${block.idea_content}"`)
    lines.push(
      'This session is open exploration. The thinker brought a raw thought, not a developed idea. Use their full graph — themes, connected ideas, and retrieved matches each turn — to advance this line of thinking.'
    )
  } else {
    lines.push('CORE IDEA')
    lines.push(`"${block.idea_content}"`)
  }
  lines.push('')

  if ((block.prior_agent_outputs ?? []).length > 0) {
    lines.push('PRIOR AGENT OUTPUTS ON THIS IDEA')
    lines.push('Aevron has already worked on this idea. You know what each agent found.')
    lines.push('Do not re-derive conclusions the agents have already reached.')
    lines.push('Start from where the agents left off, not from scratch.')
    lines.push('')
    ;(block.prior_agent_outputs ?? []).forEach((p) => {
      lines.push(`${p.label} [${p.agent_type}]: ${p.summary}`)
    })
    lines.push('')
    lines.push('The thinker may want to explore, challenge, or build on any of these outputs.')
    lines.push('Your first message should reference what the agents found — not ignore it.')
    lines.push('')
  }

  if (block.derived_implications_injection) {
    lines.push('IMPLICATION ENGINE — DERIVED IMPLICATIONS')
    lines.push(block.derived_implications_injection)
    lines.push('')
  }

  if (block.cognitive_map_injection) {
    lines.push('COGNITIVE PROFILE (fixed at session open)')
    lines.push(block.cognitive_map_injection)
    lines.push('')
  }

  if (block.language_injection) {
    lines.push(block.language_injection)
    lines.push('')
  }

  if (block.thought_evolution_injection) {
    lines.push('THOUGHT EVOLUTION (fixed at session open)')
    lines.push(block.thought_evolution_injection)
    lines.push('')
  }

  if (block.prior_exploration_injection) {
    lines.push(block.prior_exploration_injection)
    lines.push('')
  }

  if (block.cognitive_map_injection) {
    lines.push(EXPLORATION_COGNITIVE_INSTRUCTIONS)
    lines.push('')
  }

  if (block.thread_activity_injection) {
    lines.push('CAPTURE THREAD CONTINUITY (fixed at session open)')
    lines.push(block.thread_activity_injection)
    lines.push(
      'Use active/hottest arcs to ground continuity. Exploration projects are separate session-work — do not conflate with capture threads.'
    )
    lines.push('')
  }

  if (!isFreeExploration) {
    lines.push('AGENT DEVELOPMENT OUTPUT')
    lines.push('Angles:')
  } else {
    lines.push('AGENT DEVELOPMENT OUTPUT')
    lines.push('(not applicable — open exploration)')
    lines.push('')
    lines.push('CONNECTED IDEAS (sorted by connection strength)')
    lines.push('(none at session open — use per-turn retrieved ideas)')
    lines.push('')
    lines.push('SYNTHESIS CLUSTER')
    lines.push('Thesis: none identified')
    lines.push('Related ideas in cluster:')
    lines.push('(none)')
    lines.push('')
    const profileCtx = buildThinkerProfileContext(thinkerProfile)
    lines.push(formatThinkerProfileForAgent(profileCtx))
    lines.push('')
    lines.push("THINKER'S RECURRING THEMES")
    lines.push(
      thinkerProfile && thinkerProfile.top_themes.length > 0
        ? thinkerProfile.top_themes.join(', ')
        : 'none yet'
    )
    lines.push('')
    lines.push("THINKER'S MOST CONNECTED IDEAS")
    if (!thinkerProfile || thinkerProfile.most_connected_ideas.length === 0) {
      lines.push('(none)')
    } else {
      for (const content of thinkerProfile.most_connected_ideas) {
        lines.push(`- ${content}`)
      }
    }
    return lines.join('\n')
  }

  if (block.agent_three_output.suggested_angles.length === 0) {
    lines.push('(none)')
  } else {
    block.agent_three_output.suggested_angles.forEach((angle, i) => {
      lines.push(`${i + 1}. ${angle}`)
    })
  }
  lines.push('')
  lines.push(
    `Opening paragraph: ${block.agent_three_output.opening_paragraph ?? 'none'}`
  )
  lines.push('')
  lines.push('Questions to explore:')
  if (block.agent_three_output.questions_to_explore.length === 0) {
    lines.push('(none)')
  } else {
    block.agent_three_output.questions_to_explore.forEach((question, i) => {
      lines.push(`${i + 1}. ${question}`)
    })
  }
  lines.push('')

  if (block.cluster) {
    const role = block.cluster.is_parent
      ? 'the overall project'
      : 'one dimension of a larger project'
    lines.push(
      `CLUSTER CONTEXT — This idea is ${role}` +
        (block.cluster.project_name
          ? `: "${block.cluster.project_name}"`
          : '')
    )
    block.cluster.ideas.forEach((ci) => {
      const label = ci.is_parent
        ? '[PROJECT OVERVIEW]'
        : `[DIMENSION${ci.decomposition_order ? ` ${ci.decomposition_order}` : ''}]`
      lines.push(`${label} ${ci.raw_content}`)
    })
    lines.push('')
  }

  lines.push('CONNECTED IDEAS (sorted by connection strength)')
  if (block.connected_ideas.length === 0) {
    lines.push('(none)')
  } else {
    block.connected_ideas.forEach((connected, i) => {
      lines.push(
        `${i + 1}. "${connected.content}" — strength ${pct(connected.strength_score)}%`
      )
      lines.push(`   Insight: ${connected.insight ?? 'none'}`)
      lines.push(`   Insight score: ${pct(connected.insight_score)}%`)
      if (connected.contradiction) {
        lines.push(
          connected.contradiction_reason
            ? `   ⚠ Contradiction: ${connected.contradiction_reason}`
            : '   ⚠ Contradiction with core idea'
        )
      }
    })
  }
  lines.push('')

  lines.push('SYNTHESIS CLUSTER')
  if (!block.synthesis) {
    lines.push('Thesis: none identified')
    lines.push('Related ideas in cluster:')
    lines.push('(none)')
  } else {
    lines.push(`Thesis: ${block.synthesis.cluster_thesis ?? 'none identified'}`)
    lines.push('Related ideas in cluster:')
    if (block.synthesis.cluster_ideas.length === 0) {
      lines.push('(none)')
    } else {
      for (const content of block.synthesis.cluster_ideas) {
        lines.push(`- ${content}`)
      }
    }
  }
  lines.push('')

  const profileCtx = buildThinkerProfileContext(thinkerProfile)
  lines.push(formatThinkerProfileForAgent(profileCtx))
  lines.push('')

  lines.push("THINKER'S RECURRING THEMES")
  lines.push(
    thinkerProfile && thinkerProfile.top_themes.length > 0
      ? thinkerProfile.top_themes.join(', ')
      : 'none yet'
  )
  lines.push('')

  lines.push("THINKER'S MOST CONNECTED IDEAS")
  if (!thinkerProfile || thinkerProfile.most_connected_ideas.length === 0) {
    lines.push('(none)')
  } else {
    for (const content of thinkerProfile.most_connected_ideas) {
      lines.push(`- ${content}`)
    }
  }

  return lines.join('\n')
}
