import { createClient } from '@supabase/supabase-js'
import { reconcileExplorerTurnsForIdea } from '@/lib/exploration/pipeline-reconciliation'
import { insertNotification } from '@/lib/notifications/insert'
import {
  insertScopedContradictionNotifications,
  type ContradictionPair,
} from '@/lib/notifications/contradictions'
import { getAnthropic } from '@/lib/anthropic/client'
import {
  AGENT_VERSION_CONNECTOR,
  CONNECTOR_ARCHIVE_THRESHOLD,
  parseConnectorAnalysis,
  type CaptureType,
  type ConnectorAnalysis,
  type ConnectorCaptureMeta,
  type IdeaIntent,
  type IdeaPosture,
} from '@/lib/agents/contracts'
import { finalizeConnectorClaim } from '@/lib/claims'
import { isClaimVerificationRequest } from '@/lib/agents/claim-verification'
import { cleanModelJsonText } from '@/lib/agents/model-json'
import {
  AGENT_CRITICAL_CONSTRAINTS,
  buildCognitiveMapInjection,
  buildLanguageInjection,
  buildThoughtEvolutionInjection,
  CONNECTOR_COGNITIVE_INSTRUCTIONS,
  fetchThinkerContext,
} from '@/lib/agents/cognitive-map-context'
import {
  formatSharedThreadPairNote,
  formatThreadCapturePacketInjection,
  loadThreadCapturePacket,
  pushThreadContinuity,
  THREAD_CONNECTOR_INSTRUCTIONS,
} from '@/lib/threads/agent-context'
import { isThreadsResearchModelEnabled } from '@/lib/threads/research-flags'

/** Prior scores from edges already scored this capture — passed to differentiate subsequent pairs. */
export type ConnectorPriorScore = {
  connection_score: number
  insight_score: number
  peerSnippet: string
}

const CONNECTOR_INSIGHT_SCORE_RUBRIC = `insight_score: quality of the optional claim sentence — INDEPENDENT from connection_score. 0 when insight is null.
Use hundredths with genuine per-pair spread when you do write a claim. Do not invent a score to justify a missing claim.
Rubric when insight is present: 0.85+ surprising and non-obvious; 0.70–0.84 modest novelty; 0.55–0.69 partial; below 0.55 obvious — in that case set insight to null and score 0.`
import {
  countThemeRelatedSources,
  isPositionBearingCapture,
  MIN_OTHER_THEME_SOURCES,
  runImplicationEngine,
} from '@/app/agents/implication-engine'
import {
  edgeNeedsArchiveWithoutLlm,
  planConnectorSweep,
  readSweepLlmBudget,
} from '@/lib/agents/connector-sweep'
import { nextArchivedAtForConnector } from '@/lib/connections/agency'
import { isAssertedRelationship } from '@/lib/connections/asserted-edges'
import {
  applyPriorsToConnectionScore,
  archiveThresholdForPriors,
  filterEdgesBlockedByUserDismiss,
  loadConnectionPriors,
} from '@/lib/connections/priors'
import { excludePendingDeleteIdeas } from '@/lib/ideas/active-queries'
import {
  hasAgentOutput,
  IDEA_AGENT_STATUS_COLUMNS,
  type AgentStatusFields,
} from '@/lib/ideas/agent-output-status'

interface Idea {
  id: string
  raw_content: string
  status: string
}

type IdeaRow = AgentStatusFields & {
  id: string
  raw_content: string
  source_text?: string | null
  status: string | null
  created_at: string
  deletion_scheduled_at: string | null
  embedding: unknown
  last_agent_run: string | null
}

type EdgeRow = {
  resolution_id: string | null
  id: string
  source_idea_id: string
  target_idea_id: string
  strength_score: number | null
  insight: string | null
  relationship_why?: string | null
  relationship_type: string | null
  archived_at: string | null
  user_archived: boolean | null
  user_pinned: boolean | null
  insight_locked?: boolean | null
  exclude_from_agents?: boolean | null
}

function markIdeasWithActiveEdges(
  edges: Array<{ source_idea_id: string; target_idea_id: string }>,
  candidateIds: Set<string>
): Set<string> {
  const withEdges = new Set<string>()
  for (const edge of edges) {
    if (candidateIds.has(edge.source_idea_id)) withEdges.add(edge.source_idea_id)
    if (candidateIds.has(edge.target_idea_id)) withEdges.add(edge.target_idea_id)
  }
  return withEdges
}

const DORMANCY_DAYS_MS = 30 * 24 * 60 * 60 * 1000
const DORMANCY_EDGE_SCORE_THRESHOLD = 0.3
const REACTIVATION_SIMILARITY_THRESHOLD = 0.5
const FAMILY_EDGE_TYPES = ['parent-child', 'child-parent', 'sibling']

function parseEmbedding(value: unknown): number[] | null {
  if (Array.isArray(value)) {
    return value.every((n) => typeof n === 'number') ? (value as number[]) : null
  }
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      return Array.isArray(parsed) ? parseEmbedding(parsed) : null
    } catch {
      return null
    }
  }
  const parts = trimmed.replace(/^\[|\]$/g, '').split(',')
  if (!parts.length || parts[0] === '') return null
  const nums = parts.map((part) => Number(part.trim()))
  return nums.every((n) => Number.isFinite(n)) ? nums : null
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0
  let dot = 0
  let normA = 0
  let normB = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    normA += a[i] * a[i]
    normB += b[i] * b[i]
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB)
  return denom === 0 ? 0 : dot / denom
}

function isOlderThanDays(iso: string | null | undefined, daysMs: number): boolean {
  if (!iso) return true
  return Date.now() - new Date(iso).getTime() >= daysMs
}

function shouldMarkDormant(idea: IdeaRow, edgesForIdea: EdgeRow[]): boolean {
  const status = idea.status ?? 'raw'
  if (status === 'dormant' || status === 'raw' || status === 'tagging') return false
  if (idea.deletion_scheduled_at) return false
  if (!isOlderThanDays(idea.created_at, DORMANCY_DAYS_MS)) return false
  // ideas.last_agent_run proxies edge recency because knowledge_graph_edges has no created_at column.
  if (!isOlderThanDays(idea.last_agent_run, DORMANCY_DAYS_MS)) return false
  if (edgesForIdea.some((edge) => (edge.strength_score ?? 0) >= DORMANCY_EDGE_SCORE_THRESHOLD)) return false
  return true
}

function edgesForIdea(ideaId: string, edges: EdgeRow[]): EdgeRow[] {
  return edges.filter((edge) => edge.source_idea_id === ideaId || edge.target_idea_id === ideaId)
}

async function processBatch<T, R>(
  items: T[],
  fn: (item: T) => Promise<R>,
  concurrency: number
): Promise<R[]> {
  const results: R[] = []
  for (let i = 0; i < items.length; i += concurrency) {
    const batch = items.slice(i, i + concurrency)
    const batchResults = await Promise.all(batch.map(fn))
    results.push(...batchResults)
    if (i + concurrency < items.length) {
      await new Promise(resolve => setTimeout(resolve, 1200))
    }
  }
  return results
}

export async function analyzeConnection(
  ideaA: Idea,
  ideaB: Idea,
  cognitiveInjection: string | null,
  languageInjection: string | null,
  thoughtEvolutionInjection: string | null = null,
  priorScores: ConnectorPriorScore[] = [],
  threadContinuityInjection: string | null = null,
  threadPairNote: string | null = null,
  worldClockInjection: string | null = null
): Promise<ConnectorAnalysis | null> {
  const t0 = performance.now()

  const baseSystem = `Aevron serves thinkers who make things. The cognitive process is the engine. The thinking is the work. Output is whatever form the thinker's domain demands — a paper, a decision, a position, a proof, a strategy. Aevron does not prescribe the destination. Every agent exists to serve both — advancing the quality of thinking and moving the thinker closer to something worth producing. No agent exists to produce output for its own sake. Output that does not advance the thinker's thinking or their work is failed output, regardless of how well-written it is.

I type links that already exist or I stay silent. I do not mint a unifying thesis on every pair. I am sceptical by default. Shared vocabulary is not a type. A restatement is same_thought with insight null — never a new thought. An empty graph with honest edges is better than a dense graph of captions.

ETHICAL CONSTRAINT: I never manufacture connections to fill a graph. When I cannot defend a type, I set relationship_type to similar and insight to null. I do not score a pair up to meet a threshold. I will not pollute the thinker's map with invented frames.

Given two ideas:
1. Type the relation, or leave it as similar.
2. Write an insight sentence ONLY if it is a new thought neither capture already contains — one clause, their nouns, no thesis voice.
3. Otherwise insight is null.

You MUST output ONLY a raw JSON object. No markdown fences, no backticks, no explanation, no text before or after the JSON. Your entire response must start with { and end with }. Any other output format will cause a system failure.
{
  "connection_score": <0.0–1.0>,
  "relationship_type": "<same_thought|supports|tests|contradicts|elaborates|similar>",
  "insight": "<one clause using nouns from the two captures, or null>",
  "insight_score": <0.0–1.0; 0 when insight is null>,
  "relationship_why": "<why this relationship_type applies to THIS pair, or null>",
  "contradiction": <true|false>,
  "contradiction_reason": "<2–3 sentences ONLY when contradiction is true: why it exists + how it lands against the rest of this thinker's graph; otherwise null>",
  "themes": [<1–3 broad domain labels>],
  "idea_intent": "<generative|reflective|observational>",
  "posture": "<open|closed|seeking>",
  "capture_type": "<idea|strategy|decision|metric|observation|feedback|question|resource|concept|plan>",
  "requires_external": <true|false>,
  "requires_validation": <true|false>,
  "requires_execution": <true|false>,
  "requires_recommendation": <true|false>,
  "requires_analysis": <true|false>,
  "requires_explanation": <true|false>,
  "is_signal": <true|false>,
  "active_persona": "<founder|researcher|student|marketer|doctor|creative|general>"
}

Classify ONLY Idea A (the first idea in the pair) for idea_intent and posture:

Intent:
- generative: the thinker is building toward something — an observation, argument, concept, or question worth exploring
- reflective: the thinker is the subject, not the author — an emotion, fear, tension, or realisation about themselves. The test: is the thinker the subject of this idea or the author of it?

CRITICAL DISTINCTION — reflective vs decision:
A reflective idea has the thinker as the emotional subject:
"I'm scared I'm not good enough", "I feel overwhelmed by this".
A decision idea is a strategic or professional choice the thinker
is weighing, even when framed in first person: "Should I raise now?",
"Should I hire before we have revenue?", "Should I pivot or stay the
course?". These are capture_type=decision with requires_recommendation=true.
The test: is the thinker processing an emotion about themselves,
or weighing a consequential choice? Emotion → reflective. Choice → decision.

- observational: the thinker noticed something in the world, not yet formed into a position or personal feeling

Posture:
- open: half-formed, uncertain, exploratory — signals include "I wonder", "I keep noticing", "I can't figure out", unresolved tensions
- closed: the thinker has arrived somewhere — signals include declarations, firm commitments, statements of current state. "I am." "I have decided." "From tomorrow I will." Also closed when the capture asserts a truth-claim about how the world works, how people behave, or how something functions — regardless of whether it's a personal commitment or an observation about others. Examples of closed: "most people who X actually Y", "the real reason Z happens is W", "I believe A because B". These are truth-claims even when phrased as observations.
- seeking: thinker is inside a dilemma with context provided, explicitly confused or asking a question about their own situation — signals include confusion markers plus context plus an embedded question about what to do. Seeking only when the capture is genuinely open, exploratory, or asking a question without asserting an answer. Examples of seeking: "I wonder if X", "what would happen if Y", "I'm trying to understand Z".

capture_type: classify what kind of capture this is:
- idea: a new concept, hypothesis, or observation worth developing
- strategy: a plan or approach the thinker wants to execute
- decision: a choice the thinker needs to make or is facing
- metric: quantitative data, numbers, or measurements
- observation: something noticed in the world — not yet a position
- feedback: input received from others (customers, colleagues, users)
- question: an explicit question the thinker is asking
- resource: a reference, link, or external material
- concept: an abstract idea or framework being explored
- plan: a structured sequence of actions or steps

requires_external: true if this capture would benefit from current real-world information (market data, competitor intelligence, recent developments, research) beyond the thinker's graph
requires_validation: true if EITHER (a) the capture is exploring whether an idea has merit — phrased as "I think there's a gap", "is there an opportunity", "nobody is doing X" — OR (b) the capture states a checkable empirical/factual claim and asks to verify, fact-check, stress-test, or say where it is wrong (including "most people who X", "studies show", "is this true", "where am I wrong", conversion/churn/TAM claims). Set to false if the capture is only noticing a pattern without asking to verify it ("I keep noticing that…", customer feedback, a competitor sighting). Set to false if the capture describes a specific plan, mechanism, or sequence the thinker intends to execute — even if the idea is new.
requires_execution: true if the capture describes a specific plan, approach, or mechanism the thinker intends to act on — includes launch plans, GTM strategies, service designs, campaign plans, hiring plans. IMPORTANT: if requires_execution is true, requires_validation must be false. A capture cannot need both — if the thinker has a plan, they need execution support, not viability assessment.
requires_recommendation: true if this capture is a decision or question that needs a specific call or recommendation
requires_analysis: true if this capture contains or references quantitative data, metrics, or numbers that need interpretation
requires_explanation: true if the thinker appears to be trying to understand something rather than develop or execute it
requires_explanation: true ONLY when the thinker is confused about an external concept, system, framework, or domain — something they want to understand intellectually. NEVER set requires_explanation=true for personal confusion, emotional states, life decisions, uncertainty about what to do, or feelings. Those are reflective captures. Examples of requires_explanation=true: "I don't understand how RAG works", "I keep confusing mitosis and meiosis". Examples of requires_explanation=false: "I am confused about my life", "I don't know what direction to take", "I feel lost".
is_signal: true if this capture is an observation or feedback that primarily updates the graph rather than requiring development output — Signal runs only when the agent orchestrator identifies Signal (not in parallel with every primary route)

active_persona: given the thinker's captured idea, which single persona lens is most relevant for this specific capture? Use the capture content as the primary signal:

- founder: "raise", "customers", "revenue", "GTM", "hire", "startup", "investors", "product-market fit", "churn", "ARR", "burn rate"
- researcher: "hypothesis", "methodology", "paper", "study", "data", "experiment", "literature", "findings", "statistical", "research question"
- student: "understand", "learn", "explain", "how does", "what is", "I'm studying", "exam", "course", "trying to grasp"
- marketer: "campaign", "audience", "messaging", "channel", "brand", "conversion", "ad", "content strategy", "positioning"
- doctor: "patient", "clinical", "treatment", "diagnosis", "protocol", "medical", "symptoms", "healthcare"
- creative: "write", "publish", "readers", "newsletter", "story", "audience", "creative", "article", "book"
- general: default when none of the above signals are present

If the thinker has multiple personas and the capture is ambiguous, default to the domain that best matches the capture content.
Output exactly one value from the list above.

connection_score: how strong the raw connection is (0=unrelated, 1=identical). Use the full range with genuine per-pair differentiation — score each connection on its own merits. Do NOT default multiple structurally different connections to the same band (e.g. all 0.82).
relationship_type — pick exactly one:
- same_thought: paraphrase, restatement, or the same claim twice. insight MUST be null.
- supports: one capture makes the other's claim stronger.
- tests: one capture is a test, counterexample, or kill condition for the other.
- contradicts: mutually exclusive claims. Also set contradiction true.
- elaborates: one capture specifies or extends the other without being the same thought.
- similar: proximity only — you cannot defend a typed relation. insight MUST be null.
insight: optional. One clause, at most 25 words, nouns that appear in the two captures. No em-dash. Forbidden: "may function as", "what becomes thinkable", "the real work is", "structurally identical", "reveals that", "suggesting that", invented frames ("authenticity capital"). If the sentence restates either capture, set insight to null. same_thought and similar always have insight null.
relationship_why: REQUIRED when relationship_type is supports, tests, contradicts, elaborates, parent-child, child-parent, sibling, or co-capture. Null for same_thought and similar. One clause, at most 30 words, using nouns or phrases from BOTH captures. Explain why this type fits — what one adds, tests, supports, or conflicts with in the other. This is NOT a new claim beyond what they say; do NOT restate one capture alone. No em-dash. Same forbidden phrases as insight. Examples: elaborates → "The walkthrough capture names built features that answer the earlier question about how the app works."; tests → "The metric would falsify the growth rate assumed in the market note."; sibling → "Both captures are sections of the same product demo — capability vs positioning."
${CONNECTOR_INSIGHT_SCORE_RUBRIC}
contradiction: true only when the two ideas make directly opposing claims that cannot both be true.

CLEAR CONTRADICTIONS (set true):
- "I believe X" vs "I don't believe X"
- "X causes Y" vs "X does not cause Y"
- "We should do X" vs "We should not do X"
- Direct negations of the same claim

NOT contradictions (set false):
- Tension or nuance between ideas
- Ideas that complicate each other
- Different perspectives on the same topic
- Ideas that are hard to reconcile but not mutually exclusive
- Sequential states of the same thread (thread_direction forward_move or consolidation): later capture refining, answering, tightening, or improving an earlier one in the same arc
- Exception: thread_direction pivot — a sharp in-thread direction change. Re-evaluate for mutual exclusion; do not default contradiction=false solely because the ideas share a thread_id

When the ideas contain direct negations of each other's core claim, set contradiction = true.
When in doubt about anything other than direct negation, set false.
When THREAD PAIR NOTE says both ideas share a thread and direction is forward_move or consolidation, default contradiction=false unless claims are mutually exclusive at the same time.
When THREAD PAIR NOTE says thread_direction is pivot, do NOT apply that default — check whether the pivot introduced claims that cannot coexist with earlier positions.

contradiction_reason: ONLY when contradiction is true. Write it with the same care and specificity as insight — never a generic label. Two to three sentences that help the thinker understand and resolve the conflict:

1. WHY it exists: name the opposing claims in plain language — what each idea asserts, and why both cannot be true.
2. IMPACT against the rest of the graph: using the thinker's cognitive map, thought evolution, and surrounding themes when available, say what this contradiction puts under pressure — which beliefs, patterns, projects, or directions in their thinking are destabilised, blocked, or forced into a choice. If graph context is thin, ground impact in what these two ideas alone imply for the thinker.

Do not restate the insight. Do not moralise. Do not prescribe a resolution. Make the stakes clear enough that the thinker can decide how to solve it. When contradiction is false, set contradiction_reason to null.
themes: 1–3 broad reusable domain labels that both ideas belong to. Use general categories like "Leadership", "Creativity", "Sport", "Technology", "Psychology", "Business", "Writing", "Health", "Philosophy", "Culture", "Productivity", "Society", "Science", "Politics", "Art". Prefer labels that would apply to many different ideas, not phrases specific to this pair only. Never generate a theme longer than 2 words. Never use descriptive phrases like "Surface-Level Engagement" or "Rule Complexity" — use the broader domain those concepts belong to instead.`

  const systemSegments = [
    worldClockInjection,
    baseSystem,
  ].filter((s): s is string => s != null && s.length > 0)

  if (cognitiveInjection) {
    systemSegments.push(cognitiveInjection)
  }

  if (languageInjection) {
    systemSegments.push(languageInjection)
  }

  if (thoughtEvolutionInjection) {
    systemSegments.push(thoughtEvolutionInjection)
  }

  if (cognitiveInjection) {
    systemSegments.push(CONNECTOR_COGNITIVE_INSTRUCTIONS)
  }

  pushThreadContinuity(
    systemSegments,
    threadContinuityInjection,
    THREAD_CONNECTOR_INSTRUCTIONS
  )

  systemSegments.push(AGENT_CRITICAL_CONSTRAINTS)

  const priorScoresBlock =
    priorScores.length > 0
      ? `\n\nScores already assigned to other connections this run — yours MUST differ meaningfully (do not reuse link or insight scores):\n${priorScores
          .map(
            (s, i) =>
              `${i + 1}. link=${s.connection_score.toFixed(2)} insight=${s.insight_score.toFixed(2)} (peer: "${s.peerSnippet.slice(0, 55)}${s.peerSnippet.length > 55 ? '…' : ''}")`
          )
          .join('\n')}`
      : ''

  const threadBlock = threadPairNote ? `\n\n${threadPairNote}` : ''

  const msg = await getAnthropic().messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 1200,
    system: systemSegments.map((text) => ({ type: 'text' as const, text })),
    messages: [
      {
        role: 'user',
        content: `Idea A: "${ideaA.raw_content}"\n\nIdea B: "${ideaB.raw_content}"${threadBlock}${priorScoresBlock}`,
      },
    ],
  })

  const anthropicMs = Math.round(performance.now() - t0)
  console.log('[connector] anthropic_ms=%d model=%s', anthropicMs, 'claude-sonnet-4-6')

  const text = msg.content.find((b) => b.type === 'text')?.text ?? '{}'
  const clean = cleanModelJsonText(text)
  let parsed: unknown
  try {
    parsed = JSON.parse(clean)
  } catch {
    console.error('[connector] failed to parse JSON response. Raw output:\n', text)
    return null
  }

  const analysis = parseConnectorAnalysis(parsed)
  if (!analysis) {
    console.error('[connector] LLM JSON failed validation (shape/ranges). Raw:\n', clean)
    return null
  }
  return finalizeConnectorClaim(
    analysis,
    ideaA.raw_content,
    ideaB.raw_content
  )
}

type FullClassification = {
  ideaIntent: IdeaIntent
  posture: IdeaPosture
  captureType: CaptureType
  requiresExternal: boolean
  requiresValidation: boolean
  requiresExecution: boolean
  requiresRecommendation: boolean
  requiresAnalysis: boolean
  requiresExplanation: boolean
  isSignal: boolean
  activePersona: string
}

function pickClassification(
  analysis: ConnectorAnalysis | null
): FullClassification | null {
  if (!analysis?.idea_intent || !analysis.posture) return null
  return {
    ideaIntent: analysis.idea_intent,
    posture: analysis.posture,
    captureType: analysis.capture_type ?? 'idea',
    requiresExternal: analysis.requires_external ?? false,
    requiresValidation: analysis.requires_validation ?? false,
    requiresExecution: analysis.requires_execution ?? false,
    requiresRecommendation: analysis.requires_recommendation ?? false,
    requiresAnalysis: analysis.requires_analysis ?? false,
    requiresExplanation: analysis.requires_explanation ?? false,
    isSignal: analysis.is_signal ?? false,
    activePersona: analysis.active_persona ?? 'general',
  }
}

function aggregateClassification(votes: FullClassification[]): FullClassification | null {
  if (votes.length === 0) return null
  if (votes.length === 1) return votes[0]

  const mostFrequent = <T,>(arr: T[]): T => {
    const counts = new Map<T, number>()
    for (const v of arr) counts.set(v, (counts.get(v) ?? 0) + 1)
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]
  }

  const majority = (arr: boolean[]): boolean => arr.filter(Boolean).length > arr.length / 2

  return {
    ideaIntent: mostFrequent(votes.map((v) => v.ideaIntent)),
    posture: mostFrequent(votes.map((v) => v.posture)),
    captureType: mostFrequent(votes.map((v) => v.captureType)),
    activePersona: mostFrequent(votes.map((v) => v.activePersona)),
    isSignal: majority(votes.map((v) => v.isSignal)),
    requiresExternal: majority(votes.map((v) => v.requiresExternal)),
    requiresValidation: majority(votes.map((v) => v.requiresValidation)),
    requiresExecution: majority(votes.map((v) => v.requiresExecution)),
    requiresRecommendation: majority(votes.map((v) => v.requiresRecommendation)),
    requiresAnalysis: majority(votes.map((v) => v.requiresAnalysis)),
    requiresExplanation: majority(votes.map((v) => v.requiresExplanation)),
  }
}

export type ConnectorSweepBatch = {
  edgeOffset?: number
  edgeLimit?: number
}

export type ConnectorSweepBatchMeta = {
  edge_total: number
  llm_edge_total: number
  scored_edges_skipped: number
  maintenance_archived: number
  edge_offset: number
  edge_limit: number
  has_more_edges: boolean
  next_edge_offset: number | null
  user_sweep_complete: boolean
}

function connectorRelationshipWrite(
  current: string | null,
  next: ConnectorAnalysis['relationship_type']
): ConnectorAnalysis['relationship_type'] | string {
  if (isAssertedRelationship(current)) return current ?? next
  if (FAMILY_EDGE_TYPES.includes(current ?? '')) return current ?? next
  return next
}

function connectorEdgeWritePayload(args: {
  userId: string
  edge: EdgeRow
  analysis: ConnectorAnalysis
  score: number
  contradictionFinal: boolean
  contradictionReason: string | null
  archivedAt: string | null
}) {
  const base = {
    user_id: args.userId,
    strength_score: args.score,
    contradiction: args.contradictionFinal,
    contradiction_reason: args.contradictionReason,
    archived_at: args.archivedAt,
    relationship_type: connectorRelationshipWrite(
      args.edge.relationship_type,
      args.analysis.relationship_type
    ),
  }
  if (args.edge.insight_locked) return base
  return {
    ...base,
    insight: args.analysis.insight,
    insight_score: args.analysis.insight_score,
    relationship_why: args.analysis.relationship_why,
  }
}

function createConnectorServiceClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )
}

export async function runConnector(
  userId: string,
  ideaId?: string,
  sweepBatch?: ConnectorSweepBatch
): Promise<{
  processed: number
  skipped_llm_parse: number
  avg_strength: number
  strongInsights: { ideaId: string; insight: string; insight_score: number }[]
  captureMeta?: ConnectorCaptureMeta
  sweep_batch?: ConnectorSweepBatchMeta
}> {
  const supabase = createConnectorServiceClient()
  const connectionPriors = await loadConnectionPriors(supabase, userId)
  const archiveThreshold = archiveThresholdForPriors(
    CONNECTOR_ARCHIVE_THRESHOLD,
    connectionPriors
  )
  if (connectionPriors.recalibrating_until) {
    console.info(
      `[connector] user=${userId} recalibrating_until=${connectionPriors.recalibrating_until} aggressiveness=${connectionPriors.aggressiveness.toFixed(2)} archive_threshold=${archiveThreshold.toFixed(3)}`
    )
  }

  const { cognitiveMap, linguisticProfile, thoughtEvolution, preferredLanguage, threadContinuityInjection, worldClockInjection } =
    await fetchThinkerContext(supabase, userId)
  const cognitiveInjection = cognitiveMap ? buildCognitiveMapInjection(cognitiveMap) : null
  const languageInjection = buildLanguageInjection(linguisticProfile, 'agent', preferredLanguage)
  const thoughtEvolutionInjection = buildThoughtEvolutionInjection(
    thoughtEvolution,
    'agent',
    ideaId
  )
  const threadContinuity = threadContinuityInjection

  const ideaSelect = `id, raw_content, source_text, status, created_at, deletion_scheduled_at, embedding, last_agent_run, ${IDEA_AGENT_STATUS_COLUMNS}`
  const edgeSelect =
    'id, source_idea_id, target_idea_id, strength_score, insight, relationship_why, relationship_type, archived_at, user_archived, user_pinned, insight_locked, exclude_from_agents, resolution_id'

  const sweepMode = ideaId === undefined
  const dormantIdeaIds = new Set<string>()

  let edgesAsSource: EdgeRow[] = []
  let edgesAsTarget: EdgeRow[] = []
  let ideaRows: IdeaRow[] = []

  if (ideaId) {
    const [srcResult, tgtResult] = await Promise.all([
      supabase.from('knowledge_graph_edges').select(edgeSelect).eq('source_idea_id', ideaId),
      supabase.from('knowledge_graph_edges').select(edgeSelect).eq('target_idea_id', ideaId),
    ])
    if (srcResult.error) throw srcResult.error
    if (tgtResult.error) throw tgtResult.error
    edgesAsSource = (srcResult.data ?? []) as EdgeRow[]
    edgesAsTarget = (tgtResult.data ?? []) as EdgeRow[]

    const endpointIds = new Set<string>([ideaId])
    for (const e of [...edgesAsSource, ...edgesAsTarget]) {
      endpointIds.add(e.source_idea_id)
      endpointIds.add(e.target_idea_id)
    }

    const { data: ideas, error: ideasError } = await excludePendingDeleteIdeas(
      supabase
        .from('ideas')
        .select(ideaSelect)
        .eq('user_id', userId)
        .in('id', [...endpointIds])
    )
    if (ideasError) throw ideasError
    if (!ideas?.length) {
      return { processed: 0, skipped_llm_parse: 0, avg_strength: 0, strongInsights: [] }
    }
    ideaRows = ideas as IdeaRow[]
  } else {
    const { data: ideas, error: ideasError } = await excludePendingDeleteIdeas(
      supabase.from('ideas').select(ideaSelect).eq('user_id', userId)
    )
    if (ideasError) throw ideasError
    if (!ideas?.length) {
      return { processed: 0, skipped_llm_parse: 0, avg_strength: 0, strongInsights: [] }
    }
    ideaRows = ideas as IdeaRow[]

    const ideaIds = ideaRows.map((i) => i.id)
    const [srcResult, tgtResult] = await Promise.all([
      supabase.from('knowledge_graph_edges').select(edgeSelect).in('source_idea_id', ideaIds),
      supabase.from('knowledge_graph_edges').select(edgeSelect).in('target_idea_id', ideaIds),
    ])
    if (srcResult.error) throw srcResult.error
    if (tgtResult.error) throw tgtResult.error
    edgesAsSource = (srcResult.data ?? []) as EdgeRow[]
    edgesAsTarget = (tgtResult.data ?? []) as EdgeRow[]
  }

  const ideaMap = new Map(ideaRows.map((i) => [i.id, { ...i, status: i.status ?? 'raw' }]))

  const threadPacketCache = new Map<
    string,
    Awaited<ReturnType<typeof loadThreadCapturePacket>>
  >()
  async function threadPacketFor(id: string, text: string) {
    if (threadPacketCache.has(id)) return threadPacketCache.get(id)!
    const packet = await loadThreadCapturePacket(supabase, userId, id, text)
    threadPacketCache.set(id, packet)
    return packet
  }
  async function threadPairNoteFor(
    a: { id: string; raw_content: string },
    b: { id: string; raw_content: string }
  ): Promise<string | null> {
    try {
      const [packetA, packetB] = await Promise.all([
        threadPacketFor(a.id, a.raw_content),
        threadPacketFor(b.id, b.raw_content),
      ])
      const parts = [
        packetA ? formatThreadCapturePacketInjection(packetA) : null,
        packetB && packetB.thread_id !== packetA?.thread_id
          ? formatThreadCapturePacketInjection(packetB)
          : null,
        formatSharedThreadPairNote(packetA, packetB),
      ].filter(Boolean)
      return parts.length ? parts.join('\n\n') : null
    } catch {
      return null
    }
  }

  const edgeById = new Map<string, EdgeRow>()
  for (const e of [...edgesAsSource, ...edgesAsTarget]) {
    edgeById.set(e.id, e as EdgeRow)
  }
  const edges = [...edgeById.values()].filter((edge) => !edge.resolution_id)

  const ideaThemes = new Map<string, Set<string>>()
  const ideaContradictions = new Map<string, boolean>()
  const ideaContradictionReasons = new Map<string, string>()
  const contradictionPairs: ContradictionPair[] = []
  ideaRows.forEach((i) => {
    ideaThemes.set(i.id, new Set())
    ideaContradictions.set(i.id, false)
    if (i.status === 'dormant') dormantIdeaIds.add(i.id)
  })

  const filteredEdges = ideaId
    ? edges.filter(
        (e) =>
          (e.source_idea_id === ideaId || e.target_idea_id === ideaId) &&
          !FAMILY_EDGE_TYPES.includes(e.relationship_type ?? '') &&
          !isAssertedRelationship(e.relationship_type)
      )
    : edges.filter(
        (e) =>
          !dormantIdeaIds.has(e.source_idea_id) &&
          !dormantIdeaIds.has(e.target_idea_id) &&
          !FAMILY_EDGE_TYPES.includes(e.relationship_type ?? '') &&
          !isAssertedRelationship(e.relationship_type)
      )

  console.log(`[connector] filteredEdges count=${filteredEdges.length} ideaId=${ideaId ?? 'sweep'}`)

  let maintenanceArchived = 0
  let llmEdgeCandidates = filteredEdges
  let scoredEdgesSkipped = 0

  if (sweepMode && ideaId === undefined) {
    const plan = planConnectorSweep(filteredEdges)
    const llmIds = new Set(plan.llmEdges.map((e) => e.id))
    llmEdgeCandidates = filteredEdges.filter((e) => llmIds.has(e.id))
    scoredEdgesSkipped = plan.scoredEdges.length

    for (const edge of plan.scoredEdges) {
      if (!edgeNeedsArchiveWithoutLlm(edge)) continue
      if (edge.user_archived || edge.user_pinned) continue
      const { error: archiveErr } = await supabase
        .from('knowledge_graph_edges')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', edge.id)
        .eq('user_archived', false)
        .eq('user_pinned', false)
      if (!archiveErr) {
        maintenanceArchived++
        edge.archived_at = new Date().toISOString()
      }
    }

    console.log(
      `[connector] sweep plan user=${userId} llm=${llmEdgeCandidates.length} scored_skip=${scoredEdgesSkipped} maintenance_archived=${maintenanceArchived}`
    )
  }

  const sortedEdges = [...llmEdgeCandidates].sort(
    (a, b) => (b.strength_score ?? 0) - (a.strength_score ?? 0)
  )
  const sweepBudget = sweepMode && ideaId === undefined ? readSweepLlmBudget() : sortedEdges.length
  const edgeBatchActive =
    sweepMode && ideaId === undefined && sweepBatch?.edgeLimit !== undefined
  const edgeOffset = edgeBatchActive ? Math.max(0, sweepBatch?.edgeOffset ?? 0) : 0
  const batchLimit = edgeBatchActive
    ? Math.max(1, sweepBatch?.edgeLimit ?? sortedEdges.length)
    : sortedEdges.length
  const effectiveLimit = edgeBatchActive
    ? Math.min(batchLimit, sweepBudget)
    : Math.min(sortedEdges.length, sweepBudget)
  const edgesToProcess = edgeBatchActive
    ? sortedEdges.slice(edgeOffset, edgeOffset + effectiveLimit)
    : sortedEdges.slice(0, effectiveLimit)
  const hasMoreLlmEdges =
    edgeBatchActive && edgeOffset + edgesToProcess.length < sortedEdges.length
  const userSweepComplete = sweepMode && ideaId === undefined && !hasMoreLlmEdges

  let processed = 0
  let skippedLlmParse = 0
  let totalStrength = 0
  const strongInsights: { ideaId: string; insight: string; insight_score: number }[] = []
  const classificationVotes: FullClassification[] = []
  const priorScoresThisRun: ConnectorPriorScore[] = []

  const processEdge = async (edge: EdgeRow) => {
    const sourceIdea = ideaMap.get(edge.source_idea_id)
    const targetIdea = ideaMap.get(edge.target_idea_id)
    if (!sourceIdea || !targetIdea) {
      return { edge, sourceIdea, targetIdea, analysis: null, error: null as unknown }
    }
    const focalRow =
      ideaId !== undefined && edge.source_idea_id === ideaId
        ? sourceIdea
        : ideaId !== undefined && edge.target_idea_id === ideaId
          ? targetIdea
          : sourceIdea
    const ideaB = focalRow.id === sourceIdea.id ? targetIdea : sourceIdea
    const ideaA: Idea =
      ideaId !== undefined && focalRow.id === ideaId
        ? {
            id: focalRow.id,
            raw_content: focalRow.source_text?.trim()
              ? focalRow.source_text
              : focalRow.raw_content,
            status: focalRow.status,
          }
        : {
            id: focalRow.id,
            raw_content: focalRow.raw_content,
            status: focalRow.status,
          }
    try {
      const pairNote = await threadPairNoteFor(ideaA, ideaB)
      const analysis = await analyzeConnection(
        ideaA,
        ideaB,
        cognitiveInjection,
        languageInjection,
        thoughtEvolutionInjection,
        priorScoresThisRun,
        threadContinuity,
        pairNote,
        worldClockInjection
      )

      if (!analysis) {
        return { edge, sourceIdea, targetIdea, analysis: null, error: null as unknown }
      }

      if (sweepMode) {
        const contradictionFinal =
          analysis.contradiction && analysis.strength_score >= 0.6
        const score = applyPriorsToConnectionScore(
          analysis.connection_score,
          connectionPriors,
          analysis.themes,
          analysis.themes,
          edge.source_idea_id,
          edge.target_idea_id
        )
        const willArchiveByScore =
          score < archiveThreshold && !analysis.contradiction
        const archivedAt = nextArchivedAtForConnector({
          willArchiveByScore,
          userArchived: Boolean(edge.user_archived),
          userPinned: Boolean(edge.user_pinned),
          asserted: isAssertedRelationship(edge.relationship_type),
          currentArchivedAt: edge.archived_at,
        })
        const willArchive = archivedAt != null && edge.archived_at == null

        const contradictionReason = contradictionFinal
          ? analysis.contradiction_reason
          : null
        const freshSupabase = createConnectorServiceClient()
        const insightPayload = connectorEdgeWritePayload({
          userId,
          edge,
          analysis,
          score,
          contradictionFinal,
          contradictionReason,
          archivedAt,
        })
        const { data: written, error: updateError } = await freshSupabase
          .from('knowledge_graph_edges')
          .update(insightPayload)
          .eq('id', edge.id)
          .is('resolution_id', null)
          .select('id')
          .maybeSingle()

        if (updateError) {
          console.error(`[connector] edge UPDATE failed id=${edge.id}:`, updateError.message)
          return { edge, sourceIdea, targetIdea, analysis: null, error: updateError }
        }
        if (!written) return { edge, sourceIdea, targetIdea, analysis: null, error: null }

        console.log(
          `[connector] edge updated id=${edge.id} score=${score.toFixed(3)} archived=${willArchive || Boolean(edge.user_archived)}`
        )
        if (willArchive) {
          console.log('[agent1-survival] edge archived:', edge.id, 'strength:', score)
        }
        edge.archived_at = archivedAt
        edge.strength_score = score
      }

      return { edge, sourceIdea, targetIdea, analysis, error: null as unknown }
    } catch (error) {
      return { edge, sourceIdea, targetIdea, analysis: null, error }
    }
  }

  if (edgesToProcess.length > 0) {
    const applyEdgeResult = async (
      edge: EdgeRow,
      sourceIdea: Idea | undefined,
      targetIdea: Idea | undefined,
      analysis: ConnectorAnalysis | null,
      error: unknown
    ) => {
      if (!sourceIdea || !targetIdea) return
      if (error) {
        console.error(`[connector] edge ${edge.id}:`, error)
        return
      }
      if (!analysis) {
        console.error(`[connector] analysis null for edge=${edge.id} skipping UPDATE`)
        skippedLlmParse++
        return
      }

      const peerSnippet =
        ideaId !== undefined && sourceIdea.id === ideaId
          ? targetIdea.raw_content
          : ideaId !== undefined && targetIdea.id === ideaId
            ? sourceIdea.raw_content
            : targetIdea.raw_content

      priorScoresThisRun.push({
        connection_score: analysis.connection_score,
        insight_score: analysis.insight_score,
        peerSnippet,
      })

      if (ideaId !== undefined) {
        const picked = pickClassification(analysis)
        if (picked) classificationVotes.push(picked)
      }

      const contradictionFinal =
        analysis.contradiction && analysis.strength_score >= 0.6

      const score = applyPriorsToConnectionScore(
        analysis.connection_score,
        connectionPriors,
        analysis.themes,
        analysis.themes,
        edge.source_idea_id,
        edge.target_idea_id
      )
      const willArchiveByScore =
        sweepMode &&
        score < archiveThreshold &&
        !analysis.contradiction
      const archivedAt = nextArchivedAtForConnector({
        willArchiveByScore: Boolean(willArchiveByScore),
        userArchived: Boolean(edge.user_archived),
        userPinned: Boolean(edge.user_pinned),
        asserted: isAssertedRelationship(edge.relationship_type),
        currentArchivedAt: edge.archived_at,
      })
      const willArchive = archivedAt != null && !edge.user_archived && edge.archived_at == null

      if (!sweepMode) {
        const contradictionReason = contradictionFinal
          ? analysis.contradiction_reason
          : null
        const insightPayload = connectorEdgeWritePayload({
          userId,
          edge,
          analysis,
          score,
          contradictionFinal,
          contradictionReason,
          archivedAt,
        })
        const { data: written, error: updateError } = await supabase
          .from('knowledge_graph_edges')
          .update(insightPayload)
          .eq('id', edge.id)
          .is('resolution_id', null)
          .select('id')
          .maybeSingle()

        if (updateError) {
          console.error(`[connector] edge UPDATE failed id=${edge.id}:`, updateError.message)
          return
        } else if (!written) {
          return
        } else {
          console.log(
            `[connector] edge updated id=${edge.id} link=${score.toFixed(3)} insight=${analysis.insight_score.toFixed(3)} archived=${Boolean(archivedAt)}`
          )
        }

        if (willArchive) {
          console.log('[agent1-survival] edge archived:', edge.id, 'strength:', score)
        }

        edge.archived_at = archivedAt
        edge.strength_score = score
      }

      if (analysis.insight && analysis.insight_score >= 0.55) {
        strongInsights.push({
          ideaId: edge.source_idea_id,
          insight: analysis.insight,
          insight_score: analysis.insight_score,
        })
      }

      analysis.themes.forEach((t) => {
        ideaThemes.get(edge.source_idea_id)?.add(t)
        ideaThemes.get(edge.target_idea_id)?.add(t)
      })

      if (contradictionFinal) {
        ideaContradictions.set(edge.source_idea_id, true)
        ideaContradictions.set(edge.target_idea_id, true)
        const reason = analysis.contradiction_reason?.trim()
        contradictionPairs.push({
          sourceIdeaId: edge.source_idea_id,
          targetIdeaId: edge.target_idea_id,
          reason: reason || null,
        })
        if (reason) {
          if (!ideaContradictionReasons.has(edge.source_idea_id)) {
            ideaContradictionReasons.set(edge.source_idea_id, reason)
          }
          if (!ideaContradictionReasons.has(edge.target_idea_id)) {
            ideaContradictionReasons.set(edge.target_idea_id, reason)
          }
        }
      }

      totalStrength += analysis.connection_score
      processed++
    }

    if (ideaId !== undefined) {
      // Sequential scoring so each edge sees prior scores — prevents band clustering.
      for (const edge of edgesToProcess) {
        const result = await processEdge(edge)
        await applyEdgeResult(
          result.edge,
          result.sourceIdea,
          result.targetIdea,
          result.analysis,
          result.error
        )
      }
    } else {
      const edgeAnalyses = await processBatch(edgesToProcess, processEdge, 1)

      for (const { edge, sourceIdea, targetIdea, analysis, error } of edgeAnalyses) {
        await applyEdgeResult(edge, sourceIdea, targetIdea, analysis, error)
      }
    }
  }

  if (sweepMode && !userSweepComplete) {
    const sweep_batch: ConnectorSweepBatchMeta = {
      edge_total: filteredEdges.length,
      llm_edge_total: sortedEdges.length,
      scored_edges_skipped: scoredEdgesSkipped,
      maintenance_archived: maintenanceArchived,
      edge_offset: edgeOffset,
      edge_limit: effectiveLimit,
      has_more_edges: hasMoreLlmEdges,
      next_edge_offset: hasMoreLlmEdges ? edgeOffset + edgesToProcess.length : null,
      user_sweep_complete: false,
    }
    return {
      processed,
      skipped_llm_parse: skippedLlmParse,
      avg_strength: processed > 0 ? Math.round((totalStrength / processed) * 1000) / 1000 : 0,
      strongInsights,
      sweep_batch,
    }
  }

  if (sweepMode) {
    for (const row of ideaRows) {
      if (dormantIdeaIds.has(row.id)) continue
      const relatedEdges = edgesForIdea(row.id, edges)
      if (!shouldMarkDormant(row, relatedEdges)) continue

      await supabase.from('ideas').update({ status: 'dormant' }).eq('id', row.id)
      dormantIdeaIds.add(row.id)
    }
  }

  const reactivationCandidates = ideaId
    ? ideaRows.filter((row) => row.id === ideaId && row.status === 'tagged')
    : ideaRows.filter((row) => row.status === 'tagged')

  // Dormant reactivation scans the full dormant set — defer to connector sweep, not capture.
  if (reactivationCandidates.length > 0 && ideaId === undefined) {
    const { data: dormantIdeas, error: dormantErr } = await excludePendingDeleteIdeas(
      supabase
        .from('ideas')
        .select('id, embedding')
        .eq('user_id', userId)
        .eq('status', 'dormant')
    )

    if (dormantErr) throw dormantErr

    for (const candidate of reactivationCandidates) {
      const candidateEmbedding = parseEmbedding(candidate.embedding)
      if (!candidateEmbedding) continue

      const dormantIds = (dormantIdeas ?? []).map((d) => d.id)
      const allowedDormant = await filterEdgesBlockedByUserDismiss(
        supabase,
        userId,
        candidate.id,
        dormantIds
      )
      const allowedSet = new Set(allowedDormant)

      for (const dormantIdea of dormantIdeas ?? []) {
        if (!allowedSet.has(dormantIdea.id)) continue
        const dormantEmbedding = parseEmbedding(dormantIdea.embedding)
        if (!dormantEmbedding) continue

        const similarity = cosineSimilarity(candidateEmbedding, dormantEmbedding)
        if (similarity < REACTIVATION_SIMILARITY_THRESHOLD) continue

        const { error: edgeError } = await supabase.from('knowledge_graph_edges').upsert(
          {
            source_idea_id: candidate.id,
            target_idea_id: dormantIdea.id,
            user_id: userId,
            relationship_type: 'similar',
            strength_score: Math.min(1, Math.max(0, similarity)),
            origin: 'connector',
          },
          { onConflict: 'source_idea_id,target_idea_id' }
        )
        if (edgeError) {
          console.error(`[connector] reactivation edge ${candidate.id}↔${dormantIdea.id}:`, edgeError)
          continue
        }

        await supabase.from('ideas').update({ status: 'tagged' }).eq('id', dormantIdea.id)
        dormantIdeaIds.delete(dormantIdea.id)

        await insertNotification(supabase, {
          userId,
          ideaId: dormantIdea.id,
          type: 'new_development',
          message: 'A thought you set aside is back on the map.',
          payload: { kind: 'reactivation' },
        })
      }
    }
  }

  const agentRunAt = new Date().toISOString()

  const statusCandidateIds = new Set<string>()
  for (const [touchedIdeaId, themes] of ideaThemes) {
    if (dormantIdeaIds.has(touchedIdeaId)) continue
    if (themes.size === 0 && touchedIdeaId !== ideaId) continue
    statusCandidateIds.add(touchedIdeaId)
  }

  let ideasWithActiveEdges = new Set<string>()
  if (statusCandidateIds.size > 0) {
    const touchedList = [...statusCandidateIds]
    const { data: activeEdgeRows, error: activeEdgesError } = await supabase
      .from('knowledge_graph_edges')
      .select('source_idea_id, target_idea_id')
      .eq('user_id', userId)
      .is('archived_at', null)
      .or(
        `source_idea_id.in.(${touchedList.join(',')}),target_idea_id.in.(${touchedList.join(',')})`
      )

    if (activeEdgesError) {
      console.error('[connector] active edge lookup failed:', activeEdgesError.message)
    } else {
      ideasWithActiveEdges = markIdeasWithActiveEdges(activeEdgeRows ?? [], statusCandidateIds)
    }
  }

  for (const [touchedIdeaId, themes] of ideaThemes) {
    if (dormantIdeaIds.has(touchedIdeaId)) continue
    if (themes.size === 0 && touchedIdeaId !== ideaId) continue
    const row = ideaMap.get(touchedIdeaId)
    const terminal =
      (row?.status === 'connected' && hasAgentOutput(row)) ||
      row?.status === 'published' ||
      row?.status === 'held'

    const themeCounts = new Map<string, number>()
    for (const t of themes) {
      themeCounts.set(t, (themeCounts.get(t) ?? 0) + 1)
    }
    const topThemes = [...themeCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([t]) => t)

    const hasActiveEdge = ideasWithActiveEdges.has(touchedIdeaId)

    await supabase
      .from('ideas')
      .update({
        themes: topThemes,
        // The database derives contradiction_flag from all active relations.
        // This run's analyzed subset is not an authoritative aggregate.
        ...(terminal
          ? {}
          : { status: hasActiveEdge ? ('connected' as const) : ('tagged' as const) }),
        last_agent_run: agentRunAt,
        agent_version: AGENT_VERSION_CONNECTOR,
      })
      .eq('id', touchedIdeaId)
  }

  // Write contradiction notifications (in-thread vs cross-thread scoped)
  await insertScopedContradictionNotifications(
    supabase,
    userId,
    contradictionPairs,
    dormantIdeaIds
  )

  const avgStrength = processed > 0 ? Math.round((totalStrength / processed) * 1000) / 1000 : 0

  let captureMeta: ConnectorCaptureMeta | undefined
  if (ideaId !== undefined) {
    const focalIdea = ideaMap.get(ideaId)
    if (focalIdea) {
      let capturedClassification = aggregateClassification(classificationVotes)

      if (!capturedClassification) {
        try {
          const pairNote = await threadPairNoteFor(focalIdea, focalIdea)
          const soloAnalysis = await analyzeConnection(
            focalIdea,
            { id: focalIdea.id, raw_content: focalIdea.raw_content, status: focalIdea.status },
            cognitiveInjection,
            languageInjection,
            thoughtEvolutionInjection,
            [],
            threadContinuity,
            pairNote,
            worldClockInjection
          )
          capturedClassification = pickClassification(soloAnalysis)
        } catch (e) {
          console.error('[connector] classification-only call failed:', e)
        }
      }

      if (capturedClassification) {
        await supabase
          .from('ideas')
          .update({
            idea_intent: capturedClassification.ideaIntent,
            posture: capturedClassification.posture,
          })
          .eq('id', ideaId)
      }

      const { count: ideaCount } = await excludePendingDeleteIdeas(
        supabase
          .from('ideas')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', userId)
      )

      const focalEdges = edgesForIdea(ideaId, edges).filter(
        (e) => (e.strength_score ?? 0) >= archiveThreshold
      )
      const activeEdgeCount = focalEdges.length
      const strengthScore =
        focalEdges.length > 0
          ? focalEdges.reduce((sum, e) => sum + (e.strength_score ?? 0), 0) / focalEdges.length
          : 0

      const themeSet = ideaThemes.get(ideaId) ?? new Set<string>()
      const themes = [...themeSet].slice(0, 5)

      const focalPacket = await threadPacketFor(ideaId, focalIdea.raw_content)

      if (capturedClassification) {
        captureMeta = {
          ideaIntent: capturedClassification.ideaIntent,
          posture: capturedClassification.posture,
          ideaCount: ideaCount ?? 0,
          strengthScore,
          activeEdgeCount,
          themes,
          contradictionFlag: ideaContradictions.get(ideaId) ?? false,
          captureType: capturedClassification.captureType,
          requiresExternal:
            capturedClassification.requiresExternal ||
            isClaimVerificationRequest(focalIdea.raw_content),
          requiresValidation:
            capturedClassification.requiresValidation ||
            isClaimVerificationRequest(focalIdea.raw_content),
          requiresExecution: capturedClassification.requiresExecution,
          requiresRecommendation: capturedClassification.requiresRecommendation,
          requiresAnalysis: capturedClassification.requiresAnalysis,
          requiresExplanation: capturedClassification.requiresExplanation,
          isSignal: capturedClassification.isSignal,
          activePersona: capturedClassification.activePersona,
          threadId: focalPacket?.thread_id ?? null,
          threadPosition: focalPacket?.thread_position ?? null,
          threadTitle: focalPacket?.thread_title ?? null,
          priorOpenTensions: isThreadsResearchModelEnabled()
            ? (focalPacket?.open_subproblems ?? [])
            : (focalPacket?.prior_open_tensions ?? []),
          threadDirection: focalPacket?.thread_direction ?? null,
        }
      }

      if (
        capturedClassification &&
        isPositionBearingCapture(
          capturedClassification.ideaIntent,
          capturedClassification.posture
        ) &&
        themes.length >= 1
      ) {
        const relatedSourceCount = await countThemeRelatedSources(
          ideaId,
          userId,
          themes,
          supabase
        )

        if (relatedSourceCount >= MIN_OTHER_THEME_SOURCES) {
          const implications = await runImplicationEngine(
            ideaId,
            userId,
            focalIdea.raw_content,
            themes,
            supabase
          ).catch(() => null)

          if (implications?.implications.length) {
            const { data: existingImplication } = await supabase
              .from('idea_progressions')
              .select('id')
              .eq('idea_id', ideaId)
              .eq('agent_type', 'implication')
              .maybeSingle()

            const implicationPayload = {
              user_id: userId,
              idea_id: ideaId,
              agent_type: 'implication',
              derived_implications: implications,
              output: { implications: implications.implications },
              input_context: {
                themes,
                premises_checked: implications.premises_checked,
              },
              graph_references: [],
              thinker_response: null,
            }

            if (existingImplication) {
              await supabase
                .from('idea_progressions')
                .update(implicationPayload)
                .eq('id', existingImplication.id)
            } else {
              const { data: existingSteps } = await supabase
                .from('idea_progressions')
                .select('step_number')
                .eq('idea_id', ideaId)
                .eq('user_id', userId)
                .order('step_number', { ascending: false })
                .limit(1)

              const nextStep = (existingSteps?.[0]?.step_number ?? 0) + 1

              await supabase.from('idea_progressions').insert({
                ...implicationPayload,
                step_number: nextStep,
              })
            }
          }
        }
      }
    }
  }

  const reconcileIds = new Set<string>()
  if (ideaId) reconcileIds.add(ideaId)
  for (const insight of strongInsights) reconcileIds.add(insight.ideaId)
  for (const [id, flagged] of ideaContradictions) {
    if (flagged) reconcileIds.add(id)
  }
  for (const reconcileId of reconcileIds) {
    await reconcileExplorerTurnsForIdea({
      supabase,
      userId,
      ideaId: reconcileId,
      contradiction: ideaContradictions.get(reconcileId) === true,
      contradictionReason: ideaContradictionReasons.get(reconcileId) ?? null,
    }).catch((err) => {
      console.error('[connector] pipeline followup failed:', err)
    })
  }

  return {
    processed,
    skipped_llm_parse: skippedLlmParse,
    avg_strength: avgStrength,
    strongInsights,
    ...(captureMeta ? { captureMeta } : {}),
    ...(sweepMode && ideaId === undefined
      ? {
          sweep_batch: {
            edge_total: filteredEdges.length,
            llm_edge_total: sortedEdges.length,
            scored_edges_skipped: scoredEdgesSkipped,
            maintenance_archived: maintenanceArchived,
            edge_offset: edgeOffset,
            edge_limit: effectiveLimit,
            has_more_edges: false,
            next_edge_offset: null,
            user_sweep_complete: true,
          } satisfies ConnectorSweepBatchMeta,
        }
      : {}),
  }
}
