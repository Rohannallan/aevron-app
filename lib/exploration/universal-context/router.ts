import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  ArtifactMatch,
  ExplorerIntent,
  AgentOutputMatch,
  NamedPlanMatch,
  RecentIdeaMatch,
  SessionSearchMatch,
  UniversalContextBundle,
  DevelopmentMatch,
  SynthesisMatch,
} from '@/lib/exploration/universal-context/types'
import {
  DEFAULT_IDEA_LIMIT,
  GRAPH_IDEA_LIMIT,
  RECALL_IDEA_LIMIT,
} from '@/lib/exploration/universal-context/types'
import type { RetrievedIdea, StaticContextBlock } from '@/app/agents/explorer-types'
import type { ExplorationSession } from '@/app/agents/explorer-types'
import { detectExplorerIntents, extractRecallSignals } from '@/lib/exploration/universal-context/intent'
import { isFilingsOrEarningsIntent } from '@/lib/agents/tier3-force'
import {
  detectFinanceMode,
  filterGraphContextForFinanceDecisionImpact,
} from '@/lib/agents/finance-domain'
import {
  fetchSessionTranscript,
  fetchSessionTranscriptExcerpt,
  fetchSessionsByIds,
  searchExplorationSessions,
} from '@/lib/exploration/universal-context/session-search'
import {
  fetchIdeasSince,
  fetchNewConnectionsSince,
  fetchRecentIdeas,
} from '@/lib/exploration/universal-context/recency'
import {
  fetchAgentOutputs,
  fetchRecentAgentOutputs,
  resolveNamedPlan,
} from '@/lib/exploration/universal-context/named-lookup'
import {
  fetchRecentDevelopments,
  fetchRecentSyntheses,
  mergeAgentOutputs,
  mergeUniqueById,
} from '@/lib/exploration/universal-context/cross-feature'
import { resolveArtifactRecall } from '@/lib/exploration/universal-context/artifacts'
import {
  retrieveGraphContext,
  formatGraphContextForAgent,
} from '@/lib/agents/graph-retrieval'
import { getOpenAI } from '@/lib/openai/client'

type ResolveParams = {
  userId: string
  message: string
  session: ExplorationSession
  staticContext: StaticContextBlock
  supabase: SupabaseClient
  sinceLastVisit?: string | null
}

function truncate(text: string, max: number): string {
  const trimmed = text.trim()
  if (trimmed.length <= max) return trimmed
  return `${trimmed.slice(0, max)}…`
}

async function resolveFocalIdeaId(
  supabase: SupabaseClient,
  userId: string,
  message: string,
  session: ExplorationSession,
  staticContext: StaticContextBlock
): Promise<string | null> {
  if (session.idea_id) return session.idea_id
  if (staticContext.idea_id) return staticContext.idea_id

  try {
    const response = await getOpenAI().embeddings.create({
      model: 'text-embedding-3-small',
      input: message.slice(0, 8000),
    })
    const embedding = response.data[0]?.embedding
    if (!embedding?.length) return null

    const { data: results } = await supabase.rpc('find_similar_ideas', {
      query_embedding: embedding,
      match_user_id: userId,
      match_count: 1,
    })

    const top = (results as Array<{ id: string; similarity: number }> | null)?.[0]
    if (top && top.similarity >= 0.28) return top.id
  } catch {
    // fall through
  }

  const recent = await fetchRecentIdeas(supabase, userId, 1)
  return recent[0]?.id ?? null
}

function graphToRetrievedIdeas(
  relevant: Array<{ id: string; raw_content: string; themes: string[] }>
): RetrievedIdea[] {
  return relevant.map((idea) => ({
    id: idea.id,
    content: idea.raw_content,
    themes: idea.themes ?? [],
    insight: null,
  }))
}

function collectLinkedIdeaIds(
  session: ExplorationSession,
  staticContext: StaticContextBlock,
  focalIdeaId: string | null
): string[] {
  const ids = new Set<string>()
  if (session.idea_id) ids.add(session.idea_id)
  if (staticContext.idea_id) ids.add(staticContext.idea_id)
  if (focalIdeaId) ids.add(focalIdeaId)
  return [...ids]
}

function serializeUniversalContext(parts: {
  intents: ExplorerIntent[]
  sessions: SessionSearchMatch[]
  sessionTranscripts: Map<string, string>
  artifacts: ArtifactMatch[]
  recentIdeas: RecentIdeaMatch[]
  sinceIdeas: RecentIdeaMatch[]
  sinceConnections: Array<{ insight: string | null; source: string; target: string }>
  graphBlock: string | null
  namedPlan: NamedPlanMatch | null
  agentOutputs: AgentOutputMatch[]
  developments: DevelopmentMatch[]
  syntheses: SynthesisMatch[]
  recallArtifact?: boolean
  primarySessionId?: string | null
}): string {
  const deepRecall = Boolean(parts.recallArtifact)
  const sections: string[] = [
    'UNIVERSAL CONTEXT (Aevron global layer — use this before asking the thinker to repeat themselves)',
    `Detected intents: ${parts.intents.join(', ')}`,
  ]

  if (parts.sessions.length > 0) {
    sections.push(
      '',
      deepRecall
        ? 'PRIOR EXPLORATION SESSIONS (full thread context for the matched work):'
        : 'PRIOR EXPLORATION SESSIONS (matched this request):'
    )
    for (const match of parts.sessions) {
      const isPrimary = parts.primarySessionId === match.session_id
      sections.push(
        `- [${match.status}${isPrimary ? ' · PRIMARY MATCH' : ''}] "${match.entry_angle}" (${match.turn_count} exchanges, ${match.started_at.slice(0, 10)})`
      )
      if (match.session_summary) {
        sections.push(
          `  Summary: ${truncate(match.session_summary, deepRecall ? 800 : 280)}`
        )
      }
      if (match.excerpt) {
        sections.push(`  Match: ${truncate(match.excerpt, 240)}`)
      }
      const transcript = parts.sessionTranscripts.get(match.session_id)
      if (transcript) {
        const transcriptCap = isPrimary && deepRecall ? 24_000 : deepRecall ? 8_000 : 1_200
        sections.push(
          isPrimary && deepRecall
            ? `  FULL SESSION TRANSCRIPT:\n${truncate(transcript, transcriptCap)}`
            : `  Transcript excerpt:\n${truncate(transcript, transcriptCap)}`
        )
      }
    }
  }

  if (parts.artifacts.length > 0) {
    sections.push('', 'SAVED ARTIFACTS (posts, drafts, plans — from any prior session):')
    for (const artifact of parts.artifacts) {
      sections.push(
        `- [${artifact.artifact_type}${artifact.platform ? ` · ${artifact.platform}` : ''}] ${artifact.title ?? 'Untitled'} (${artifact.created_at.slice(0, 10)})`
      )
      const excerptLimit = deepRecall ? 12_000 : 500
      sections.push(`  ${truncate(artifact.content, excerptLimit)}`)
    }
    if (deepRecall) {
      sections.push(
        '',
        'RECALL INSTRUCTION: The thinker is asking about prior work. You have the full draft and the session transcript above. Treat this as living context — continue, revise, or quote from it as if you were still in that session. Do not claim nothing was saved when artifact or transcript text is present. Do not ask them to re-explain what the transcript already contains.'
      )
    }
  }

  if (parts.recentIdeas.length > 0) {
    sections.push('', 'RECENT CAPTURES:')
    for (const idea of parts.recentIdeas) {
      sections.push(
        `- "${truncate(idea.content, 160)}" (${idea.connection_count} connections, ${idea.created_at.slice(0, 10)})`
      )
      if (idea.themes.length) sections.push(`  Themes: ${idea.themes.join(', ')}`)
    }
  }

  if (parts.sinceIdeas.length > 0 || parts.sinceConnections.length > 0) {
    sections.push('', 'SINCE LAST VISIT:')
    for (const idea of parts.sinceIdeas) {
      sections.push(`- New capture: "${truncate(idea.content, 160)}"`)
    }
    for (const edge of parts.sinceConnections) {
      sections.push(
        `- New connection: "${truncate(edge.source, 80)}" ↔ "${truncate(edge.target, 80)}"${edge.insight ? ` — ${truncate(edge.insight, 120)}` : ''}`
      )
    }
  }

  if (parts.graphBlock) {
    sections.push('', parts.graphBlock)
  }

  if (parts.namedPlan) {
    sections.push(
      '',
      'NAMED PLAN / STRATEGY MATCH:',
      `Idea: "${truncate(parts.namedPlan.idea_content, 200)}"`,
      parts.namedPlan.summary
        ? `Executor summary: ${parts.namedPlan.summary}`
        : '(No executor output yet on this idea.)'
    )
  }

  if (parts.agentOutputs.length > 0) {
    sections.push('', 'PRIOR AGENT OUTPUTS (matched this request):')
    for (const output of parts.agentOutputs) {
      sections.push(
        `- ${output.agent_type} on "${truncate(output.idea_content, 120)}" (${output.created_at.slice(0, 10)}): ${output.summary}`
      )
    }
  }

  const crossFeatureDeep = parts.intents.includes('cross_feature')
  if (
    parts.developments.length > 0 ||
    parts.syntheses.length > 0 ||
    (parts.agentOutputs.length > 0 && !parts.intents.includes('agent_output'))
  ) {
    sections.push(
      '',
      crossFeatureDeep
        ? 'AEVRON WORK ELSEWHERE (developments, syntheses, agent outputs — use as living memory):'
        : 'AEVRON WORK ELSEWHERE (ambient — only surface when directly relevant):'
    )

    if (parts.developments.length > 0) {
      sections.push('', 'Developments:')
      for (const dev of parts.developments) {
        sections.push(
          `- [${dev.development_mode ?? 'develop'}] on "${truncate(dev.idea_content, 120)}" (${dev.created_at.slice(0, 10)}): ${truncate(dev.summary, crossFeatureDeep ? 320 : 180)}`
        )
      }
    }

    if (parts.syntheses.length > 0) {
      sections.push('', 'Syntheses:')
      for (const synthesis of parts.syntheses) {
        const label = synthesis.title?.trim() || 'Hidden thesis'
        sections.push(
          `- ${label} (${synthesis.created_at.slice(0, 10)}): ${truncate(synthesis.hidden_thesis, crossFeatureDeep ? 360 : 200)}`
        )
        if (crossFeatureDeep && synthesis.development_angle?.trim()) {
          sections.push(`  Angle: ${truncate(synthesis.development_angle, 200)}`)
        }
      }
    }

    if (
      parts.agentOutputs.length > 0 &&
      !parts.intents.includes('agent_output')
    ) {
      sections.push('', 'Recent agent outputs:')
      for (const output of parts.agentOutputs.slice(0, crossFeatureDeep ? 4 : 2)) {
        sections.push(
          `- ${output.agent_type} on "${truncate(output.idea_content, 100)}" (${output.created_at.slice(0, 10)}): ${output.summary}`
        )
      }
    }
  }

  sections.push(
    '',
    'INSTRUCTION: You have persistent memory across Aevron. Use the material above. Never claim sessions start clean or that you cannot remember prior work.'
  )

  return sections.join('\n')
}

export async function resolveUniversalContext(
  params: ResolveParams
): Promise<UniversalContextBundle> {
  const { userId, message, session, staticContext, supabase, sinceLastVisit } = params
  const intents = detectExplorerIntents(message)

  const needsRecall =
    intents.includes('recall_session') || intents.includes('recall_artifact')
  const recallSignals = extractRecallSignals(message)
  const sessionSearchQuery = recallSignals.platform ?? recallSignals.searchTerms

  const linkedIdeaIds = collectLinkedIdeaIds(session, staticContext, null)

  const [
    sessionsRaw,
    artifacts,
    recentIdeas,
    namedPlan,
    intentAgentOutputs,
    ambientDevelopments,
    ambientSyntheses,
    ambientAgentOutputs,
  ] = await Promise.all([
    needsRecall
      ? searchExplorationSessions(supabase, userId, sessionSearchQuery, 3)
      : Promise.resolve([]),
    intents.includes('recall_artifact') || intents.includes('recall_session')
      ? resolveArtifactRecall(supabase, userId, recallSignals)
      : Promise.resolve([]),
    intents.includes('recency')
      ? fetchRecentIdeas(supabase, userId, 5)
      : Promise.resolve([]),
    intents.includes('named_plan')
      ? resolveNamedPlan(supabase, userId, message)
      : Promise.resolve(null),
    intents.includes('agent_output')
      ? fetchAgentOutputs(supabase, userId, message, 4)
      : Promise.resolve([]),
    fetchRecentDevelopments(supabase, userId, 2),
    fetchRecentSyntheses(supabase, userId, 2),
    intents.includes('agent_output')
      ? Promise.resolve([])
      : fetchRecentAgentOutputs(supabase, userId, 2),
  ])

  let agentOutputs: AgentOutputMatch[] = intents.includes('agent_output')
    ? intentAgentOutputs
    : ambientAgentOutputs

  let developments = ambientDevelopments
  let syntheses = ambientSyntheses

  const wantsLinkedCrossFeature =
    intents.includes('cross_feature') ||
    intents.includes('named_plan') ||
    linkedIdeaIds.length > 0

  if (wantsLinkedCrossFeature && linkedIdeaIds.length > 0) {
    const [linkedDev, linkedSyn, linkedAgents] = await Promise.all([
      fetchRecentDevelopments(supabase, userId, 4, linkedIdeaIds),
      fetchRecentSyntheses(supabase, userId, 4, linkedIdeaIds),
      fetchRecentAgentOutputs(supabase, userId, 4, linkedIdeaIds),
    ])

    const cap = intents.includes('cross_feature') ? 4 : 3
    developments = mergeUniqueById(linkedDev, developments).slice(0, cap)
    syntheses = mergeUniqueById(linkedSyn, syntheses).slice(0, cap)

    if (!intents.includes('agent_output')) {
      agentOutputs = mergeAgentOutputs(linkedAgents, agentOutputs).slice(
        0,
        cap
      ) as AgentOutputMatch[]
    }
  }

  const primarySessionId =
    artifacts.find((artifact) => artifact.session_id)?.session_id ??
    sessionsRaw[0]?.session_id ??
    null

  let sessions = sessionsRaw
  if (intents.includes('recall_artifact') && artifacts.length > 0) {
    const artifactSessionIds = [
      ...new Set(
        artifacts
          .map((artifact) => artifact.session_id)
          .filter((id): id is string => Boolean(id))
      ),
    ]
    const missingIds = artifactSessionIds.filter(
      (id) => !sessions.some((match) => match.session_id === id)
    )
    if (missingIds.length) {
      const linked = await fetchSessionsByIds(supabase, userId, missingIds)
      sessions = [...linked, ...sessions]
    }
    // Put the primary artifact session first so transcript budget prefers it
    if (primarySessionId) {
      sessions = [
        ...sessions.filter((match) => match.session_id === primarySessionId),
        ...sessions.filter((match) => match.session_id !== primarySessionId),
      ].slice(0, 4)
    }
  }

  const sessionTranscripts = new Map<string, string>()
  const deepRecall = intents.includes('recall_artifact') && artifacts.length > 0

  if (needsRecall || deepRecall) {
    const transcriptTargets = sessions.slice(0, deepRecall ? 3 : 2)
    await Promise.all(
      transcriptTargets.map(async (match) => {
        const isPrimary = match.session_id === primarySessionId
        const transcript =
          deepRecall && isPrimary
            ? await fetchSessionTranscript(supabase, match.session_id, {
                full: true,
                maxChars: 24_000,
              })
            : deepRecall
              ? await fetchSessionTranscript(supabase, match.session_id, {
                  maxMessages: 40,
                  maxChars: 8_000,
                })
              : await fetchSessionTranscriptExcerpt(supabase, match.session_id, 8)
        if (transcript) sessionTranscripts.set(match.session_id, transcript)
      })
    )
  }

  // Ensure artifact-linked sessions always get a transcript even if search missed them
  if (deepRecall && primarySessionId && !sessionTranscripts.has(primarySessionId)) {
    const transcript = await fetchSessionTranscript(supabase, primarySessionId, {
      full: true,
      maxChars: 24_000,
    })
    if (transcript) sessionTranscripts.set(primarySessionId, transcript)
  }

  let sinceIdeas: RecentIdeaMatch[] = []
  let sinceConnections: Array<{ insight: string | null; source: string; target: string }> =
    []
  if (intents.includes('since_last_visit') && sinceLastVisit) {
    ;[sinceIdeas, sinceConnections] = await Promise.all([
      fetchIdeasSince(supabase, userId, sinceLastVisit, 6),
      fetchNewConnectionsSince(supabase, userId, sinceLastVisit, 5),
    ])
  }

  let graphBlock: string | null = null
  let supplementalIdeas: RetrievedIdea[] = []
  let focalIdeaId: string | null = null

  if (
    intents.includes('graph_lookup') ||
    intents.includes('recency') ||
    intents.includes('named_plan') ||
    intents.includes('cross_feature')
  ) {
    focalIdeaId =
      namedPlan?.idea_id ??
      recentIdeas[0]?.id ??
      (await resolveFocalIdeaId(supabase, userId, message, session, staticContext))

    if (
      focalIdeaId &&
      !linkedIdeaIds.includes(focalIdeaId) &&
      wantsLinkedCrossFeature
    ) {
      const focalIds = collectLinkedIdeaIds(session, staticContext, focalIdeaId)
      const [linkedDev, linkedSyn, linkedAgents] = await Promise.all([
        fetchRecentDevelopments(supabase, userId, 4, focalIds),
        fetchRecentSyntheses(supabase, userId, 4, focalIds),
        fetchRecentAgentOutputs(supabase, userId, 4, focalIds),
      ])
      const cap = intents.includes('cross_feature') ? 4 : 3
      developments = mergeUniqueById(linkedDev, developments).slice(0, cap)
      syntheses = mergeUniqueById(linkedSyn, syntheses).slice(0, cap)
      if (!intents.includes('agent_output')) {
        agentOutputs = mergeAgentOutputs(linkedAgents, agentOutputs).slice(
          0,
          cap
        ) as AgentOutputMatch[]
      }
    }

    if (focalIdeaId) {
      const graphCtx = await retrieveGraphContext(supabase, userId, focalIdeaId)
      const financeProbe = detectFinanceMode(message)
      graphBlock = formatGraphContextForAgent(graphCtx, {
        narrativeConnectionFloor: 0.45,
        financeDecisionImpact: financeProbe.isFinanceDomainAsk,
        financeMessage: message,
      })
      const ideasForSupp = financeProbe.isFinanceDomainAsk
        ? filterGraphContextForFinanceDecisionImpact(graphCtx, {
            message,
            maxIdeas: GRAPH_IDEA_LIMIT,
            maxEdges: 2,
          }).relevant_ideas
        : graphCtx.relevant_ideas
      supplementalIdeas = graphToRetrievedIdeas(ideasForSupp.slice(0, GRAPH_IDEA_LIMIT))
    }
  }

  const financeAsk = detectFinanceMode(message)
  const force_web_search =
    intents.includes('market_synthesis') ||
    isFilingsOrEarningsIntent(message) ||
    financeAsk.forceSearch ||
    (intents.includes('named_plan') &&
      /\b(market|competition|competitor|economy|landscape)\b/i.test(message))

  let idea_retrieval_limit = DEFAULT_IDEA_LIMIT
  if (intents.includes('graph_lookup') || intents.includes('recency')) {
    idea_retrieval_limit = GRAPH_IDEA_LIMIT
  } else if (needsRecall) {
    idea_retrieval_limit = RECALL_IDEA_LIMIT
  }

  const injection = serializeUniversalContext({
    intents,
    sessions,
    sessionTranscripts,
    artifacts,
    recentIdeas,
    sinceIdeas,
    sinceConnections,
    graphBlock,
    namedPlan,
    agentOutputs,
    developments,
    syntheses,
    recallArtifact: intents.includes('recall_artifact'),
    primarySessionId,
  })

  const hasRichContext =
    sessions.length > 0 ||
    artifacts.length > 0 ||
    recentIdeas.length > 0 ||
    graphBlock != null ||
    namedPlan != null ||
    agentOutputs.length > 0 ||
    developments.length > 0 ||
    syntheses.length > 0 ||
    sinceIdeas.length > 0

  return {
    intents,
    injection: hasRichContext ? injection : '',
    force_web_search,
    idea_retrieval_limit,
    supplemental_ideas: supplementalIdeas,
    focal_idea_id: focalIdeaId,
  }
}

export async function buildAmbientExplorerContext(
  supabase: SupabaseClient,
  userId: string,
  sinceLastVisit: string | null
): Promise<string | null> {
  const { buildAmbientDigest, serializeAmbientDigest } = await import(
    '@/lib/exploration/ambient-intelligence'
  )

  if (!sinceLastVisit) return null

  const digest = await buildAmbientDigest(supabase, userId, sinceLastVisit)
  return serializeAmbientDigest(digest)
}
