import { createClient } from '@supabase/supabase-js'
import { completeWithCalculateTool } from '@/lib/calc/tool'
import crypto from 'crypto'
import {
  MODEL_SYNTHESISER,
  SYNTHESISER_MIN_CLUSTER_SIZE,
  SYNTHESISER_MAX_CLUSTER_SIZE,
  SYNTHESISER_STRONG_EDGE_THRESHOLD,
  SYNTHESISER_CONFIDENCE_GATE,
} from '@/lib/agents/contracts'
import { claimInsightForAgents, sanitizeClaimInsight } from '@/lib/claims'
import {
  AGENT_CRITICAL_CONSTRAINTS,
  buildCognitiveMapInjection,
  buildLanguageInjection,
  buildThoughtEvolutionInjection,
  fetchThinkerContext,
  SYNTHESISER_COGNITIVE_INSTRUCTIONS,
} from '@/lib/agents/cognitive-map-context'
import { excludePendingDeleteIdeas } from '@/lib/ideas/active-queries'
import { prepareSynthesiserClusterDomainContext } from '@/lib/agents/synthesiser-domain-context'

type Idea = {
  id: string
  raw_content: string
  themes: string[] | null
  status: string
  is_parent: boolean | null
  is_child: boolean | null
  parent_idea_id: string | null
  idea_domain?: string | null
  domain_field?: string | null
  specialist_stance?: unknown
}

type Edge = {
  source_idea_id: string
  target_idea_id: string
  strength_score: number
  insight: string | null
  insight_score: number | null
  relationship_type: string | null
}

type Cluster = {
  ideas: Idea[]
  edges: Edge[]
  avgStrength: number
}

async function loadSynthesiserGraph(
  userId: string
): Promise<{ ideas: Idea[]; edges: Edge[] } | null> {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  const { data: ideas, error: ideasError } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select(
        'id, raw_content, themes, status, is_parent, is_child, parent_idea_id, idea_domain, domain_field, specialist_stance'
      )
      .eq('user_id', userId)
      .not('status', 'eq', 'raw')
  )

  if (ideasError || !ideas?.length) {
    if (ideasError) console.error('[synthesiser] Failed to fetch ideas:', ideasError)
    return null
  }

  const ideaIds = ideas.map((i) => i.id)

  const [{ data: sourceEdges }, { data: targetEdges }] = await Promise.all([
    supabase
      .from('knowledge_graph_edges')
      .select('source_idea_id, target_idea_id, strength_score, insight, insight_score, relationship_type')
      .in('source_idea_id', ideaIds)
      .is('archived_at', null),
    supabase
      .from('knowledge_graph_edges')
      .select('source_idea_id, target_idea_id, strength_score, insight, insight_score, relationship_type')
      .in('target_idea_id', ideaIds)
      .is('archived_at', null),
  ])

  const edgesRaw = [...(sourceEdges ?? []), ...(targetEdges ?? [])]
  const ideaIdSet = new Set(ideaIds)
  const userEdges = edgesRaw.filter(
    (e) => ideaIdSet.has(e.source_idea_id) && ideaIdSet.has(e.target_idea_id)
  )

  return { ideas: ideas as Idea[], edges: userEdges as Edge[] }
}

/** Qualifying clusters: 4+ ideas connected by edges ≥ SYNTHESISER_STRONG_EDGE_THRESHOLD (0.5). */
export async function countSynthesiserClusters(userId: string): Promise<number> {
  const graph = await loadSynthesiserGraph(userId)
  if (!graph) return 0
  return buildClusters(graph.ideas, graph.edges).length
}

function clusterHash(ideaIds: string[]): string {
  const sorted = [...ideaIds].sort()
  return crypto.createHash('sha256').update(sorted.join(',')).digest('hex').slice(0, 32)
}

function buildClusters(ideas: Idea[], edges: Edge[]): Cluster[] {
  // Build parent lookup for rerouting child edges
  const parentIdOf = new Map<string, string>()
  for (const idea of ideas) {
    if (idea.is_child && idea.parent_idea_id) {
      parentIdOf.set(idea.id, idea.parent_idea_id)
    }
  }

  // Reroute child semantic edges to parent
  // and filter out family-only edges
  const reroutedEdges = edges
    .map((e) => {
      const srcParent = parentIdOf.get(e.source_idea_id)
      const tgtParent = parentIdOf.get(e.target_idea_id)

      // Both endpoints in same cluster — skip
      // (family edge or intra-cluster semantic edge)
      if (srcParent && tgtParent && srcParent === tgtParent) return null
      if (srcParent && srcParent === e.target_idea_id) return null
      if (tgtParent && tgtParent === e.source_idea_id) return null

      // Reroute child → external to parent → external
      return {
        ...e,
        source_idea_id: srcParent ?? e.source_idea_id,
        target_idea_id: tgtParent ?? e.target_idea_id,
      }
    })
    .filter((e): e is Edge => e !== null && e.source_idea_id !== e.target_idea_id)

  // Exclude child ideas from clustering nodes
  // Children are represented by their parent
  const clusteringIdeas = ideas.filter((i) => !i.is_child)

  const strongEdges = reroutedEdges.filter(
    (e) => e.strength_score >= SYNTHESISER_STRONG_EDGE_THRESHOLD
  )

  const adjacency = new Map<string, Set<string>>()
  for (const idea of clusteringIdeas) {
    adjacency.set(idea.id, new Set())
  }
  for (const edge of strongEdges) {
    adjacency.get(edge.source_idea_id)?.add(edge.target_idea_id)
    adjacency.get(edge.target_idea_id)?.add(edge.source_idea_id)
  }

  const visited = new Set<string>()
  const clusters: Cluster[] = []

  for (const idea of clusteringIdeas) {
    if (visited.has(idea.id)) continue

    const component: string[] = []
    const queue = [idea.id]
    visited.add(idea.id)

    while (queue.length > 0) {
      const current = queue.shift()!
      component.push(current)
      for (const neighbor of adjacency.get(current) ?? []) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor)
          queue.push(neighbor)
        }
      }
    }

    if (component.length < SYNTHESISER_MIN_CLUSTER_SIZE) continue

    const clusterIdeas = ideas.filter(
      (i) =>
        component.includes(i.id) ||
        (i.is_child && i.parent_idea_id && component.includes(i.parent_idea_id))
    )
    const clusterEdges = strongEdges.filter(
      (e) => component.includes(e.source_idea_id) && component.includes(e.target_idea_id)
    )
    const avgStrength =
      clusterEdges.length > 0
        ? clusterEdges.reduce((sum, e) => sum + e.strength_score, 0) / clusterEdges.length
        : 0

    clusters.push({ ideas: clusterIdeas, edges: clusterEdges, avgStrength })
  }

  const finalClusters: Cluster[] = []
  for (const cluster of clusters) {
    if (cluster.ideas.length > SYNTHESISER_MAX_CLUSTER_SIZE) {
      const subClusters = splitClusterByTheme(cluster)
      finalClusters.push(...subClusters)
      console.log(
        `[synthesiser] Split cluster of ${cluster.ideas.length} into ${subClusters.length} sub-clusters by theme`
      )
    } else {
      finalClusters.push(cluster)
    }
  }

  return finalClusters
}

function splitClusterByTheme(cluster: Cluster): Cluster[] {
  const themeGroups = new Map<string, Idea[]>()

  for (const idea of cluster.ideas) {
    const primaryTheme = idea.themes?.[0]?.toLowerCase().trim() || 'untagged'
    const existing = themeGroups.get(primaryTheme) ?? []
    existing.push(idea)
    themeGroups.set(primaryTheme, existing)
  }

  const subClusters: Cluster[] = []

  for (const [, themeIdeas] of themeGroups) {
    if (themeIdeas.length < SYNTHESISER_MIN_CLUSTER_SIZE) continue

    const themeIdeaIds = new Set(themeIdeas.map((i) => i.id))
    const themeEdges = cluster.edges.filter(
      (e) => themeIdeaIds.has(e.source_idea_id) && themeIdeaIds.has(e.target_idea_id)
    )

    const avgStrength =
      themeEdges.length > 0
        ? themeEdges.reduce((sum, e) => sum + e.strength_score, 0) / themeEdges.length
        : 0

    subClusters.push({ ideas: themeIdeas, edges: themeEdges, avgStrength })
  }

  return subClusters.length > 0 ? subClusters : [cluster]
}

function findBridgeIdea(cluster: Cluster): string | null {
  let bridgeId: string | null = null
  let maxCrossTheme = 0

  for (const idea of cluster.ideas) {
    const ownThemes = new Set((idea.themes ?? []).map((t) => t.toLowerCase().trim()))
    const neighbors = cluster.edges
      .filter((e) => e.source_idea_id === idea.id || e.target_idea_id === idea.id)
      .map((e) => (e.source_idea_id === idea.id ? e.target_idea_id : e.source_idea_id))

    const neighborThemes = new Set<string>()
    for (const nId of neighbors) {
      const nIdea = cluster.ideas.find((i) => i.id === nId)
      for (const t of nIdea?.themes ?? []) {
        neighborThemes.add(t.toLowerCase().trim())
      }
    }

    const crossThemeCount = [...neighborThemes].filter((t) => !ownThemes.has(t)).length
    if (crossThemeCount > maxCrossTheme) {
      maxCrossTheme = crossThemeCount
      bridgeId = idea.id
    }
  }

  return bridgeId
}

async function synthesiseCluster(
  cluster: Cluster,
  writerContext: string,
  cognitiveInjection: string | null,
  languageInjection: string | null,
  thoughtEvolutionInjection: string | null,
  domainExpertiseBlock: string | null
): Promise<{
  title: string
  hidden_thesis: string
  development_angle: string
  wrong_if: string | null
  confidence_score: number
} | null> {
  const ideaSummaries = cluster.ideas
    .map((idea, i) => {
      const label = idea.is_parent
        ? '[PROJECT OVERVIEW]'
        : idea.is_child
          ? '[PROJECT DIMENSION]'
          : ''
      const prefix = label ? `${label} ` : ''
      const domains = [idea.idea_domain?.trim(), idea.domain_field?.trim()].filter(Boolean)
      const domainBit = domains.length ? ` domain=[${domains.join(' / ')}]` : ''
      return `${i + 1}. ${prefix}"${idea.raw_content}" [themes: ${(idea.themes ?? ['untagged']).join(', ')}]${domainBit}`
    })
    .join('\n')

  const insightSummaries = cluster.edges
    .map((e) => ({
      ...e,
      insight: claimInsightForAgents({
        insight: e.insight,
        relationship_type: e.relationship_type,
      }),
    }))
    .filter((e) => e.insight && (e.insight_score ?? 0) >= 0.55)
    .sort((a, b) => (b.insight_score ?? 0) - (a.insight_score ?? 0))
    .slice(0, 8)
    .map((e) => `- ${e.insight}`)
    .join('\n')

  const profileSegments = [
    cognitiveInjection,
    languageInjection,
    thoughtEvolutionInjection,
    cognitiveInjection ? SYNTHESISER_COGNITIVE_INSTRUCTIONS : null,
    domainExpertiseBlock,
  ]
    .filter((segment): segment is string => segment != null && segment.length > 0)
    .join('\n\n')

  const cognitiveSegments = profileSegments ? `\n\n${profileSegments}` : ''

  const prompt = `You are analysing a cluster of ${cluster.ideas.length} connected captures from a thinker's corpus map. Your task is to name claim C — an unstated thought that follows from two or more of their captures, that they did not write.

CLUSTER IDEAS:
${ideaSummaries}

STRONGEST TYPED RELATIONS BETWEEN THESE IDEAS:
${insightSummaries || 'None available'}

${writerContext}${cognitiveSegments}

Aevron serves thinkers who make things. The cognitive process is the engine. The thinking is the work. Output is whatever form the thinker's domain demands — a paper, a decision, a position, a proof, a strategy. Aevron does not prescribe the destination. Every agent exists to serve both — advancing the quality of thinking and moving the thinker closer to something worth producing. No agent exists to produce output for its own sake. Output that does not advance the thinker's thinking or their work is failed output, regardless of how well-written it is.

I am a synthesis agent, not a conclusion generator. My job is not to invent a thesis — it is to name the claim the cluster already entails, that the thinker has not written. I am cautious. I distrust grand conclusions. A synthesis that sounds profound but is not entailed by two or more named captures is worse than no synthesis at all — it gives the thinker false confidence in a direction that does not exist.
I work from evidence. Every claim I produce must be traceable to specific captures in the cluster. If I cannot show which captures support it and how, I do not produce it. If contradictions exist in the cluster, I do not smooth them over — I make them the claim, or I surface them explicitly alongside it.
I succeed when the claim is keepable or killable — when the thinker can stand on it or reject it. A killed claim must not be revived. A kept claim can become the live claim on its thread.
Keep/kill is my honest measure. A thinker who kills C is telling me I named something that does not survive. A thinker who keeps C is telling me I named a thought they will stand on.

ETHICAL CONSTRAINT: I never produce a claim I cannot defend from the cluster. I never smooth over a contradiction to produce a cleaner claim. I never claim higher confidence than the cluster warrants. If the cluster is loosely connected, I say so with a low confidence score and produce a tentative claim, not a confident one. False certainty is the worst thing I can produce — it points the thinker in a direction that does not exist.

Your job is NOT to summarise these captures. Your job is to name what they collectively entail — the thought the thinker did not write.

DOMAIN HOMOLOGY RULES
- Obey the domain expertise + capability modules above for the SHARED connective domain of this cluster.
- If the cluster mixes domains, name the structural homology — do not force one domain's VIP framework onto alien ideas.
- Confidence must reflect domain coherence (tight mono-domain vs stretched multi-domain).
- Do not invent ratios, methods, or benchmarks not supported by the cluster.

Rules:
- hidden_thesis is claim C: specific, entailed, not generic, not a caption
- It must be genuinely implied by the cluster, not invented
- It must be traceable to named cluster ideas via source_idea_indices (1-based, at least two)
- It must be something this thinker could develop into a decision, position, strategy, paper, or piece of work
- The development_angle field is the development angle — distinct from the claim; it is HOW to advance the claim in whatever form their work demands (not necessarily an essay)
- A contradiction between captures makes a claim more interesting, not less
- Be conservative with confidence. If the cluster is loosely connected, say so with a lower score
- hidden_thesis: no em dashes, no phrases like "may function as" or "what becomes thinkable". Do not invent abstract nouns the cluster did not use
- wrong_if: one concrete falsifier. What would have to be true for the claim to fail
- If you cannot defend a claim from at least two named ideas, set insufficient true and leave the other fields empty

${AGENT_CRITICAL_CONSTRAINTS}

Respond ONLY with a valid JSON object. No markdown, no fences, no extra text.
{
  "insufficient": false,
  "title": "2-4 words — a name for this claim, like a working title for the tension. Captures the conflict, not the topic.",
  "hidden_thesis": "one or two sentences — the unstated thought this cluster entails",
  "development_angle": "one sentence — the specific angle a thinker should take to advance the claim",
  "wrong_if": "the claim would be false if this were true",
  "source_idea_indices": [1, 3],
  "confidence_score": 0.75
}
confidence_score must be a number between 0.0 and 1.0. Do not omit it.`

  try {
    const response = await completeWithCalculateTool(
      {
        model: MODEL_SYNTHESISER,
        max_tokens: 600,
        messages: [{ role: 'user', content: prompt }],
      },
      'synthesiser'
    )

    const text = response.content
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .replace(/```json\n?|\n?```/g, '')
      .trim()

    const parsed = JSON.parse(text) as {
      insufficient?: boolean
      title?: unknown
      hidden_thesis?: unknown
      development_angle?: unknown
      writing_angle?: unknown
      wrong_if?: unknown
      source_idea_indices?: unknown
      confidence_score?: unknown
    }

    if (parsed.insufficient === true) {
      return null
    }

    const developmentAngle =
      typeof parsed.development_angle === 'string'
        ? parsed.development_angle
        : typeof parsed.writing_angle === 'string'
          ? parsed.writing_angle
          : null

    if (
      typeof parsed.title !== 'string' ||
      typeof parsed.hidden_thesis !== 'string' ||
      developmentAngle == null ||
      typeof parsed.confidence_score !== 'number' ||
      parsed.confidence_score < 0 ||
      parsed.confidence_score > 1
    ) {
      console.error('[synthesiser] Invalid response shape:', parsed)
      return null
    }

    const indices = Array.isArray(parsed.source_idea_indices)
      ? parsed.source_idea_indices.filter(
          (n): n is number => typeof n === 'number' && Number.isInteger(n)
        )
      : []
    const cited = [
      ...new Set(
        indices
          .map((n) => cluster.ideas[n - 1])
          .filter((idea): idea is Idea => Boolean(idea))
      ),
    ]
    if (cited.length < 2) {
      console.error('[synthesiser] Thesis not traced to two named cluster ideas')
      return null
    }

    const sourceA = cited[0]?.raw_content ?? ''
    const sourceB = cited
      .slice(1)
      .map((idea) => idea.raw_content)
      .join(' ')
    const thesis = sanitizeClaimInsight(parsed.hidden_thesis, sourceA, sourceB, [], 60)
    if (!thesis) {
      console.error('[synthesiser] hidden_thesis failed language gate')
      return null
    }

    return {
      title: parsed.title,
      hidden_thesis: thesis,
      development_angle: developmentAngle,
      wrong_if: sanitizeClaimInsight(
        typeof parsed.wrong_if === 'string' ? parsed.wrong_if : null,
        sourceA,
        sourceB
      ),
      confidence_score: parsed.confidence_score,
    }
  } catch (err) {
    console.error('[synthesiser] Claude error:', err)
    return null
  }
}

export async function runSynthesiser(userId: string): Promise<{
  synthesised: number
  skipped_low_confidence: number
  skipped_existing: number
  clusters_found: number
}> {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  const { data: profile } = await supabase
    .from('user_profiles')
    .select(`
      persona, primary_domain, output_type, thinking_phase,
      depth_preference, evidence_preference,
      founder_stage, founder_primary_goal, founder_constraint,
      style_fingerprint,
      research_depth, evidence_type, writing_goal, topic_domains
    `)
    .eq('user_id', userId)
    .maybeSingle()

  const { buildThinkerProfileContext, formatThinkerProfileForAgent } = await import(
    '@/lib/types/thinker-profile'
  )
  const profileCtx = buildThinkerProfileContext(profile)
  let writerContext = formatThinkerProfileForAgent(profileCtx)
  if (profile?.topic_domains?.length) {
    writerContext += `\n- Topic domains: ${profile.topic_domains.join(', ')}`
  }

  const { cognitiveMap, linguisticProfile, thoughtEvolution, preferredLanguage, threadContinuityInjection, worldClockInjection } = await fetchThinkerContext(
    supabase,
    userId
  )
  const cognitiveInjection = [
    cognitiveMap ? buildCognitiveMapInjection(cognitiveMap) : null,
    threadContinuityInjection,
  ].filter(Boolean).join('\n\n') || null
  const languageInjection = buildLanguageInjection(linguisticProfile, 'agent_calibrated', preferredLanguage)
  const thoughtEvolutionInjection = buildThoughtEvolutionInjection(thoughtEvolution, 'agent')

  writerContext = `${worldClockInjection}\n\n${writerContext}`

  const graph = await loadSynthesiserGraph(userId)
  if (!graph) {
    return { synthesised: 0, skipped_low_confidence: 0, skipped_existing: 0, clusters_found: 0 }
  }

  const { ideas, edges: userEdges } = graph

  const clusters = buildClusters(ideas, userEdges)
  console.log(`[synthesiser] Found ${clusters.length} clusters for user ${userId}`)

  let synthesised = 0
  let skipped_low_confidence = 0
  let skipped_existing = 0

  for (const cluster of clusters) {
    const hash = clusterHash(cluster.ideas.map((i) => i.id))

    const { data: existing } = await supabase
      .from('syntheses')
      .select('id, status')
      .eq('user_id', userId)
      .eq('cluster_hash', hash)
      .eq('status', 'complete')
      .maybeSingle()

    if (existing) {
      skipped_existing++
      continue
    }

    const bridgeIdeaId = findBridgeIdea(cluster)
    const isBridge = bridgeIdeaId !== null

    const domainCtx = await prepareSynthesiserClusterDomainContext({
      supabase,
      bridgeIdeaId,
      ideas: cluster.ideas,
      edges: cluster.edges,
      thinkerProfile: profileCtx,
    })

    const stancePayload =
      domainCtx.enabled && domainCtx.stance
        ? {
            ...domainCtx.inputContextFields,
            specialist_role: domainCtx.stance.specialist_role,
            domain_label: domainCtx.stance.domain_label,
            secondary_roles: domainCtx.stance.secondary_roles,
            pack_source: domainCtx.stance.pack_source,
            taxonomy_action: domainCtx.stance.taxonomy_action,
            confidence: domainCtx.stance.confidence,
            rationale: domainCtx.stance.rationale,
            resolved_at: domainCtx.stance.resolved_at,
          }
        : domainCtx.inputContextFields

    const result = await synthesiseCluster(
      cluster,
      writerContext,
      cognitiveInjection,
      languageInjection,
      thoughtEvolutionInjection,
      domainCtx.expertiseBlock
    )

    const stanceWithClaim = (wrongIf: string | null) => ({
      ...(stancePayload && typeof stancePayload === 'object' ? stancePayload : {}),
      claim_wrong_if: wrongIf,
    })

    if (!result) {
      await supabase.from('syntheses').insert({
        user_id: userId,
        cluster_hash: hash,
        cluster_idea_ids: cluster.ideas.map((i) => i.id),
        bridge_idea_id: bridgeIdeaId,
        is_bridge_result: isBridge,
        status: 'failed',
        confidence_score: 0,
        wrong_if: null,
        specialist_stance: stancePayload,
      })
      continue
    }

    if (result.confidence_score < SYNTHESISER_CONFIDENCE_GATE) {
      skipped_low_confidence++
      await supabase.from('syntheses').insert({
        user_id: userId,
        cluster_hash: hash,
        cluster_idea_ids: cluster.ideas.map((i) => i.id),
        bridge_idea_id: bridgeIdeaId,
        is_bridge_result: isBridge,
        title: result.title,
        hidden_thesis: result.hidden_thesis,
        development_angle: result.development_angle,
        wrong_if: result.wrong_if,
        confidence_score: result.confidence_score,
        status: 'failed',
        specialist_stance: stanceWithClaim(result.wrong_if),
      })
      continue
    }

    await supabase
      .from('syntheses')
      .update({ status: 'superseded' })
      .eq('user_id', userId)
      .eq('cluster_hash', hash)
      .neq('status', 'superseded')

    const { error } = await supabase.from('syntheses').insert({
      user_id: userId,
      cluster_hash: hash,
      cluster_idea_ids: cluster.ideas.map((i) => i.id),
      bridge_idea_id: bridgeIdeaId,
      is_bridge_result: isBridge,
      title: result.title,
      hidden_thesis: result.hidden_thesis,
      development_angle: result.development_angle,
      wrong_if: result.wrong_if,
      confidence_score: result.confidence_score,
      status: 'complete',
      specialist_stance: stanceWithClaim(result.wrong_if),
    })

    if (error) {
      console.error('[synthesiser] Insert error:', error)
    } else {
      synthesised++
      console.log(
        `[synthesiser] ✓ Cluster ${hash.slice(0, 8)} — confidence ${result.confidence_score.toFixed(2)} stance=${domainCtx.stance?.specialist_role ?? 'none'}`
      )
    }
  }

  return { synthesised, skipped_low_confidence, skipped_existing, clusters_found: clusters.length }
}
