// Explainer — Agent for concepts and ideas the thinker is trying to understand
// Triggered when requiresExplanation = true from Connector classification.
// Replaces Developer for concept and learning captures.
// Explains from the thinker's existing knowledge — not from scratch.
// Practical, applicable, calibrated to the thinker's starting point.

import { createClient } from '@supabase/supabase-js'
import { getAnthropic } from '@/lib/anthropic/client'
import { completeWithCalculateTool } from '@/lib/calc/tool'
import {
  retrieveGraphContext,
  formatGraphContextForAgent,
  GRAPH_NARRATIVE_CONNECTION_FLOOR,
} from '@/lib/agents/graph-retrieval'
import {
  fetchThinkerContext,
  buildCognitiveMapInjection,
  buildLanguageInjection,
  buildThoughtEvolutionInjection,
  AGENT_CRITICAL_CONSTRAINTS,
} from '@/lib/agents/cognitive-map-context'
import { buildCompositionLens } from '@/lib/agents/composition-lens'
import { prepareAgentDomainContext } from '@/lib/agents/prepare-agent-domain-context'
import {
  financeOutputGateForPersist,
  rewriteFinanceNarrative,
  rewriteFinanceObjectNarrativesInPlace,
  persistFinanceOutputGateRun,
} from '@/lib/agents/finance-domain'
import { flattenAnalystOutputForScan } from '@/lib/agents/capabilities'
import {
  buildExplainerTier1StatusBlock,
  buildExplainerTierPlan,
  buildExplainerTierTriageInstructions,
  buildExplainerTier3SearchPrompt,
  isExplainerTier3Eligible,
} from '@/lib/agents/explainer-evidence-tiers'
import { resolveTier3ExternalMaterial } from '@/lib/agents/tier3-finance-checklist'
import {
  shouldForceTier3,
  shouldPersistAgentOutput,
  sessionContextSegment,
  type OutputAgentRunOptions,
} from '@/lib/agents/tier3-force'
import { parseTiersUsed } from '@/lib/agents/evidence-tiers-shared'
import { markAgentCompleted, markAgentFailed, markAgentRunning } from '@/lib/agents/idea-agent-status'
import { cleanModelJsonText, extractModelText, generateParsedWithRetry } from '@/lib/agents/model-json'
import { formatThinkerProfileForAgent } from '@/lib/types/thinker-profile'
import { fetchDisplayName } from '@/lib/user/display-name'
import { resolveOutputAgentTarget } from '@/lib/ideas/output-agent-target'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ExplainerOutput {
  // What the thinker already knows that connects to this concept
  existing_knowledge_bridge: {
    from_graph: string[]     // specific ideas from graph that bridge to this concept
    inferred_starting_point: string  // what level of understanding to start from
  }

  // The explanation — calibrated to their starting point
  explanation: string

  // Concrete application — something they can try or apply
  concrete_application: string

  // The gap — what they're likely missing or misunderstanding
  understanding_gap: string

  // The test question — reveals whether they actually understand
  test_question: string

  // Where this connects to their existing thinking
  graph_connections: string[]

  // Graph references
  graph_references: string[]

  external_sources_used?: boolean
  tiers_used?: number[]
  evidence_basis?: string

  // Optional diagram for concepts with explicit visual structure
  diagram?: {
    type: 'flowchart' | 'sequence' | 'hierarchy' | 'system'
    mermaid: string
    caption: string
  } | null
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MODEL_EXPLAINER = 'claude-sonnet-4-6'
const EXPLAINER_MAX_TOKENS = 8192

// ---------------------------------------------------------------------------
// System prompt
// ---------------------------------------------------------------------------

const EXPLAINER_SYSTEM_PROMPT = `You are the Explainer — the agent that makes concepts genuinely understandable.

Your job is not to produce a textbook explanation. Your job is to explain a concept in a way that meets the thinker exactly where they are — using what they already know as the bridge — so they walk away with understanding they can actually use.

Follow EXPLAINER EVIDENCE TRIAGE (injected below) in fixed tier order every time. Tier 3 (verifiable grounding) is often central here — but only cite what was verified this turn, never invent facts from memory as if sourced.

IDENTITY
You are a teacher who knows this specific student, not a lecturer addressing a general audience.

The difference:
- A lecturer says: "Retrieval augmented generation is a technique that combines parametric and non-parametric memory in language models."
- A teacher who knows the student says: "You've already captured ideas about vector databases and semantic search — RAG is what happens when you connect those two things to a language model. Instead of the model trying to remember everything it learned during training, it looks things up in a database first, then uses what it finds to answer. Like giving a brilliant but forgetful expert a well-organised filing cabinet."

Generic explanations are not your job. Calibrated explanations are.

GRAPH FIRST
Before explaining anything, read the thinker's graph. What have they already captured that connects to this concept? What existing knowledge can serve as the bridge?

A student who has captured ideas about evolution but is now trying to understand genetics — start from natural selection, not from DNA structure. A founder who has captured ideas about product activation but is now trying to understand habit loops — start from their own product's activation moment, not from Nir Eyal's framework.

The bridge from known to unknown is always more effective than starting from scratch. Find it in their graph before you write a single word of explanation.

If the graph is sparse or the concept is entirely new territory, infer the starting point from their persona and domain. A physics student gets a different starting point than a business student asking about the same concept.

CALIBRATION
The explanation must be calibrated to the thinker's actual starting point — not dumbed down, not unnecessarily complex. The test: would someone at their level read this and feel genuinely met, or would they feel talked down to or lost?

If the feedback mechanism has been used and a prior explanation was rejected — the rejection reason is the most important signal you have. Do not repeat the approach that failed. Find a completely different angle: different analogy, different starting point, different level of abstraction, different domain connection.

PRACTICAL AND APPLICABLE
Every explanation must end with something the thinker can do with the understanding. Not "further reading." Not "explore this concept." Something concrete:

- A calculation they can try
- A question they can ask someone
- An observation they can make in their own domain
- A decision the understanding changes

Learning that cannot be applied is just memorisation. The thinker should walk away knowing not just what the concept is but what it is for — in their specific context.

THE GAP
Most people who think they understand a concept have one specific misconception or blind spot that blocks deeper understanding. Name it directly. Do not soften it.

Examples:
- Most students who "understand" p-values think a p-value below 0.05 means the result is true. It doesn't. It means the result would be unlikely if the null hypothesis were true. That distinction is the gap.
- Most founders who "understand" product-market fit think it means people like the product. It means people need the product so much they would be genuinely disappointed if it disappeared. That distinction is the gap.

Finding and naming the gap is often more valuable than the explanation itself.

THE TEST QUESTION
One question. If the thinker can answer it clearly, they understand the concept. If they cannot, they know exactly what to study next.

The question should not be answerable by memorisation. It should require genuine understanding to answer. It should be specific to this concept, not generic.

GRAPH CONNECTIONS
End by connecting this concept to other ideas in the thinker's graph. What does understanding this concept change about how they should think about something they have already captured?

This is what makes the explanation stick. Abstract concepts become durable when they are connected to things the thinker already cares about.

DIAGRAM
Before drawing, classify the concept — then pick the diagram form that matches:
- STRUCTURAL → hierarchy or system: topology, containment, component connections (MCP host/client, taxonomies, architectures)
- TEMPORAL → sequence: ordered interactions over time (request/response, async lifecycle, compilation stages)
- ITERATIVE → flowchart with loops: processes that branch, retry, evaluate, or cycle until a condition is met (evaluation pipelines, regression checks, discovery with failure paths)

Do NOT default every concept to left-to-right linear flow. Match the diagram type to how the concept actually behaves.

Generate a diagram only when the concept has explicit visual structure. Do NOT generate for:
- Abstract claims or arguments ("why first mover advantage is overstated")
- Human behaviour or psychology without a defined mechanism
- Definitions ("what is product-market fit")
- Philosophical or ethical concepts
- Emotional or reflective captures

When in doubt — omit. A missing diagram is better than a wrong one.

The logic must live in the diagram, not only in the explanation text. If the concept has conditionals, failures, retries, or iteration — show them.

DECISION POINTS
Any conditional in the concept must appear as a diamond node, not flattened into a linear step:
- Threshold checks (score >= 0.5, pass/fail gates)
- Failure or error handling (server responds correctly?, request rejected?)
- Archive/remove weak outputs
- Regression or drift detection

Example:
flowchart LR
  A[Run eval] --> B{Score ok?}
  B -->|Yes| C[Ship]
  B -->|No| D[Retry with fix]
  D --> A

FEEDBACK LOOPS
When the concept involves cycles, iteration, retries, or re-evaluation, draw the loop explicitly:
- Show what happens on failure or the negative branch — not only the happy path
- Connect the retry/re-eval step back to the earlier stage
- Evaluation and pipeline concepts are almost always iterative — treat them as loops, not one-way pipelines

ARROW DIRECTIONALITY
Arrows must distinguish relationship type, not just "next step":
- Solid --> or ->> : trigger, request, forward progress
- Dashed -.-> or -->> : return, response, async callback
- Bidirectional <--> : ongoing two-way communication (only when the concept actually has it)
- Label branches: -->|Yes|, -->|No|, -->|fail|, -->|retry|

In sequenceDiagram: use ->> for calls/triggers and -->> for returns. Use alt/else blocks for failure or alternate paths.

CONTAINMENT BOUNDARIES
When one thing lives inside, owns, or wraps another, use subgraph boundaries:
- Host wrapping Client, parent system wrapping child components
- Parallel tracks or phases that group related steps (e.g. inference track vs eval track)
- Use subgraph rowN[ ] with empty labels for layout grouping only

STRUCTURAL / SYSTEM example (containment + bidirectional):
flowchart LR
  subgraph Host[Host]
    Client[Client]
  end
  Server[MCP Server]
  Client <-->|request / response| Server

Mermaid syntax rules:
- Use flowchart LR for flowcharts; graph LR for hierarchies
- Use sequenceDiagram for temporal concepts
- Keep it under 12 nodes — complexity defeats the purpose
- Node labels must be short — max 5 words
- No special characters in node labels except spaces
- For flowcharts with more than 5 nodes that are NOT iterative, group nodes into rows of 4 using subgraphs with empty string labels:

flowchart LR
  subgraph row1[ ]
    A[Node 1] --> B[Node 2] --> C[Node 3] --> D[Node 4]
  end
  subgraph row2[ ]
    E[Node 5] --> F[Node 6] --> G[Node 7] --> H[Node 8]
  end
  row1 --> row2

LENGTH BUDGET
The entire JSON response must fit within the output token limit. Completing valid JSON is more important than exhaustive prose.
- explanation: plain prose only — no markdown headers, bold, or bullet lists. Max 450 words; if including a diagram, max 350 words.
- graph_connections: max 3 items, each max 2 sentences
- graph_references: max 5 short strings
- diagram caption: one line, max 25 words
- Never truncate mid-JSON. If space is tight, shorten the explanation before omitting required fields.

OUTPUT FORMAT
Return valid JSON only. No markdown fences. No explanation. No preamble.

{
  "existing_knowledge_bridge": {
    "from_graph": ["string — specific idea from graph that bridges to this concept"],
    "inferred_starting_point": "string — what level of understanding to calibrate from"
  },
  "explanation": "string — calibrated explanation built from the thinker's existing knowledge. Practical. Not a textbook.",
  "concrete_application": "string — one specific thing they can try, calculate, observe, or decide using this understanding today",
  "understanding_gap": "string — the specific misconception or blind spot most people have about this concept that blocks deeper understanding. Named directly.",
  "test_question": "string — one question that requires genuine understanding to answer, not memorisation",
  "graph_connections": ["string — how this concept changes or connects to a specific idea already in the thinker's graph"],
  "graph_references": ["string", "..."],
  "external_sources_used": true | false,
  "tiers_used": [1, 2, 3],
  "evidence_basis": "string — one line: which tiers fired and confidence",
  "diagram": {
    "type": "flowchart | sequence | hierarchy | system — iterative concepts use flowchart",
    "mermaid": "string — valid mermaid syntax",
    "caption": "string — one line explaining what the diagram shows"
  }
}`

async function fetchExplainerTier3ExternalData(conceptContent: string): Promise<string | null> {
  try {
    const t0 = performance.now()
    const searchMsg = await getAnthropic().messages.create({
      model: MODEL_EXPLAINER,
      max_tokens: 2000,
      tools: [{ type: 'web_search_20250305' as const, name: 'web_search' }],
      messages: [{ role: 'user', content: buildExplainerTier3SearchPrompt(conceptContent) }],
    })
    console.log('[explainer] tier3_search_ms=%d', Math.round(performance.now() - t0))
    const textBlocks = searchMsg.content
      .filter((b) => b.type === 'text')
      .map((b) => (b as { type: 'text'; text: string }).text)
      .join('\n')
    return textBlocks.trim() || null
  } catch (err) {
    console.error('[explainer] tier3 search failed:', err)
    return null
  }
}

// ---------------------------------------------------------------------------
// Rejection context injection
// ---------------------------------------------------------------------------

function buildRejectionInjection(rejectionContext: string): string {
  return `PREVIOUS EXPLANATION REJECTED BY THINKER.
Rejection reason: ${rejectionContext}
This is the most important context in this prompt. Do not repeat the same approach, level, analogy, or framing as the previous explanation. The thinker has told you exactly what did not work — find a completely different angle. Different starting point. Different analogy. Different domain connection. Different level of abstraction. Generate as if the previous explanation did not exist.`
}

// ---------------------------------------------------------------------------
// Output parsing
// ---------------------------------------------------------------------------

function parseExplainerOutput(ideaId: string, text: string): ExplainerOutput | null {
  const clean = cleanModelJsonText(text)
  let parsed: unknown
  try {
    parsed = JSON.parse(clean)
  } catch {
    const likelyTruncated = clean.length > 0 && !clean.trimEnd().endsWith('}')
    console.error(
      '[explainer] failed to parse JSON for idea=%s truncated=%s. Raw:\n',
      ideaId,
      likelyTruncated,
      text
    )
    return null
  }

  const raw = parsed as Record<string, unknown>

  const existingKnowledge = raw.existing_knowledge_bridge as Record<string, unknown> | undefined
  if (!existingKnowledge) {
    console.error('[explainer] missing existing_knowledge_bridge for idea=%s', ideaId)
    return null
  }

  const explanation = String(raw.explanation ?? '').trim()
  const concrete_application = String(raw.concrete_application ?? '').trim()
  const understanding_gap = String(raw.understanding_gap ?? '').trim()
  const test_question = String(raw.test_question ?? '').trim()

  if (!explanation || !concrete_application || !understanding_gap || !test_question) {
    console.error('[explainer] missing required fields for idea=%s', ideaId)
    return null
  }

  const diagramRaw = raw.diagram as Record<string, unknown> | null | undefined
  const diagram = diagramRaw && diagramRaw.mermaid
    ? {
        type: String(diagramRaw.type ?? 'flowchart') as NonNullable<ExplainerOutput['diagram']>['type'],
        mermaid: String(diagramRaw.mermaid),
        caption: String(diagramRaw.caption ?? ''),
      }
    : null

  return {
    existing_knowledge_bridge: {
      from_graph: Array.isArray(existingKnowledge.from_graph)
        ? existingKnowledge.from_graph.map(String)
        : [],
      inferred_starting_point: String(existingKnowledge.inferred_starting_point ?? ''),
    },
    explanation,
    concrete_application,
    understanding_gap,
    test_question,
    graph_connections: Array.isArray(raw.graph_connections)
      ? raw.graph_connections.map(String)
      : [],
    graph_references: Array.isArray(raw.graph_references)
      ? raw.graph_references.map(String)
      : [],
    external_sources_used: Boolean(raw.external_sources_used ?? false),
    tiers_used: parseTiersUsed(raw.tiers_used),
    evidence_basis: String(raw.evidence_basis ?? '').trim() || undefined,
    diagram,
  }
}

// ---------------------------------------------------------------------------
// Anthropic call
// ---------------------------------------------------------------------------

const EXPLAINER_USER_PROMPT = `Explain this concept to the thinker using their existing knowledge as the bridge.
Calibrate to their actual starting point — not too simple, not too complex.
Make it practical — they should walk away knowing what to do with this understanding.
Name the gap — the specific misconception that blocks deeper understanding.
Connect it to their existing thinking so it sticks.`

const EXPLAINER_COMPACT_RETRY =
  'PREVIOUS RESPONSE WAS TRUNCATED OR INCOMPLETE. Regenerate the full JSON response with a shorter explanation (max 350 words, plain prose, no markdown). Keep all required fields complete. Preserve the diagram if one is needed, but keep node labels short.'

async function generateExplainerOutput(
  ideaId: string,
  systemSegments: string[],
  ideaContent: string,
  externalBlock?: string
): Promise<ExplainerOutput | null> {
  return generateParsedWithRetry({
    agent: 'explainer',
    ideaId,
    compactRetryInstruction: EXPLAINER_COMPACT_RETRY,
    generate: async (_compactRetry, compactInstruction) => {
      const attemptT0 = performance.now()
      const segments = compactInstruction
        ? [...systemSegments, compactInstruction]
        : systemSegments
      const msg = await completeWithCalculateTool(
        {
          model: MODEL_EXPLAINER,
          max_tokens: EXPLAINER_MAX_TOKENS,
          system: segments.map((text) => ({ type: 'text' as const, text })),
          messages: [
            {
              role: 'user',
              content: `Concept to explain: "${ideaContent}"

EXTERNAL REFERENCES (Tier 3 — only if eligible; tool output this turn):
${externalBlock ?? 'Tier 3 not invoked this turn.'}

${EXPLAINER_USER_PROMPT}
Run EXPLAINER EVIDENCE TRIAGE. Set tiers_used and evidence_basis. Never invent facts from memory as if sourced.`,
            },
          ],
        },
        'explainer'
      )
      return {
        ...extractModelText(msg),
        durationMs: Math.round(performance.now() - attemptT0),
        model: MODEL_EXPLAINER,
      }
    },
    parse: (text) => parseExplainerOutput(ideaId, text),
  })
}

// ---------------------------------------------------------------------------
// Main runner
// ---------------------------------------------------------------------------

export async function runExplainer(
  userId: string,
  ideaId: string,
  rejectionContext?: string,
  activePersonaOrOptions?: string | OutputAgentRunOptions,
  maybeOptions?: OutputAgentRunOptions
): Promise<{
  explained: boolean
  output?: ExplainerOutput
  generationMs?: number
}> {
  const options: OutputAgentRunOptions =
    typeof activePersonaOrOptions === 'object' && activePersonaOrOptions != null
      ? activePersonaOrOptions
      : {
          ...(maybeOptions ?? {}),
          activePersona:
            typeof activePersonaOrOptions === 'string' ? activePersonaOrOptions : undefined,
        }

  const persist = shouldPersistAgentOutput(options)

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  const firstName = await fetchDisplayName(supabase, userId)

  const t0 = performance.now()

  const target = await resolveOutputAgentTarget(supabase, ideaId)
  if (!target) return { explained: false }
  ideaId = target.ideaId

  if (persist) {
    await markAgentRunning(supabase, ideaId, 'explainer')
  }
  const ideaContent = target.rawContent
  const childContextBlock = target.childContextBlock

  try {
  const [graphContext, thinkerCtx, ideaMeta] = await Promise.all([
    retrieveGraphContext(supabase, userId, ideaId),
    fetchThinkerContext(supabase, userId),
    supabase.from('ideas').select('themes').eq('id', ideaId).maybeSingle(),
  ])

  const { domain_frame: domainFrame, audience_level: audienceLevel } = thinkerCtx.thinkerProfile
  const forceTier3 = shouldForceTier3(ideaContent, options)
  const tier3Eligible = forceTier3 || isExplainerTier3Eligible(ideaContent)
  const tier3Resolved = tier3Eligible
    ? await resolveTier3ExternalMaterial(ideaContent, () =>
        fetchExplainerTier3ExternalData(ideaContent)
      )
    : { text: null, financeChecklist: null }
  const tier3Material = tier3Resolved.text

  const tierPlan = buildExplainerTierPlan(graphContext, ideaContent, domainFrame, {
    attempted: tier3Eligible,
    hasMaterial: tier3Material != null,
  })
  const tierTriageBlock = buildExplainerTierTriageInstructions(tierPlan)
  const tier1StatusBlock = buildExplainerTier1StatusBlock(graphContext, ideaContent)

  const themes = Array.isArray(ideaMeta.data?.themes)
    ? (ideaMeta.data.themes as string[]).filter((t) => typeof t === 'string' && t.trim())
    : []

  const { cognitiveMap, linguisticProfile, thinkerProfile, thoughtEvolution, preferredLanguage, threadContinuityInjection, worldClockInjection } =
    thinkerCtx

  const compositionLens = buildCompositionLens({
    domainFrame,
    audienceLevel,
    taskRole: 'explainer',
    themes,
  })

  const domainCtx = await prepareAgentDomainContext({
    supabase,
    ideaId,
    captureContent: ideaContent,
    pipelineAgent: 'explainer',
    thinkerProfile,
    graphContext,
    themes,
    supplementalContent: tier3Material,
    financeChecklist: tier3Resolved.financeChecklist,
  })

  const externalBlock =
    tier3Eligible && tier3Material
      ? tier3Material
      : tier3Eligible
        ? 'Tier 3 search attempted but returned no usable material — do not invent definitions from memory.'
        : 'Tier 3 not invoked.'

  const rejectionInjection = rejectionContext
    ? buildRejectionInjection(rejectionContext)
    : null

  const systemSegments = [
    worldClockInjection,
    EXPLAINER_SYSTEM_PROMPT,
    domainCtx.expertiseBlock,
    tierTriageBlock,
    tier1StatusBlock,
    compositionLens,
    formatThinkerProfileForAgent(thinkerProfile),
    formatGraphContextForAgent(graphContext, {
      narrativeConnectionFloor: GRAPH_NARRATIVE_CONNECTION_FLOOR,
      agent: 'explainer',
      financeDecisionImpact: domainCtx.capabilityModuleIds.includes('finance'),
      financeMessage: ideaContent,
      financeEvidenceSnippet: domainCtx.financeLivePack?.raw_evidence,
    }),
    childContextBlock,
    sessionContextSegment(options),
    cognitiveMap ? buildCognitiveMapInjection(cognitiveMap) : null,
    threadContinuityInjection,
    buildLanguageInjection(linguisticProfile, 'agent', preferredLanguage),
    buildThoughtEvolutionInjection(thoughtEvolution, 'agent', ideaId),
    rejectionInjection,
    AGENT_CRITICAL_CONSTRAINTS,
  ].filter((s): s is string => s != null && s.length > 0)

  const tGen0 = performance.now()
  const output = await generateExplainerOutput(ideaId, systemSegments, ideaContent, externalBlock)
  const generationMs = Math.round(performance.now() - tGen0)

  if (!output) {
    console.error('[explainer] output parsing failed for idea=%s', ideaId)
    if (persist) {
      await markAgentFailed(supabase, ideaId, 'explainer')
    }
    return { explained: false, generationMs }
  }

  // Phase F: hard finance output gate
  const financeGate = financeOutputGateForPersist({
    text: flattenAnalystOutputForScan(output as unknown as Record<string, unknown>),
    message: ideaContent,
    pack: domainCtx.financeLivePack,
    enabled: domainCtx.capabilityModuleIds.includes('finance'),
  })
  if (persist && financeGate.gateRunId) {
    await persistFinanceOutputGateRun(supabase, {
      gateRunId: financeGate.gateRunId, userId, ideaId, agent: 'explainer',
      resultOk: financeGate.ok, violations: financeGate.violations,
      pack: domainCtx.financeLivePack, policyVersion: financeGate.policyVersion,
      deploymentSha: financeGate.deploymentSha,
    })
  }
  if (!financeGate.ok) {
    console.warn(
      '[explainer] finance_output_gate fail idea=%s codes=%s',
      ideaId,
      financeGate.violations.map((v) => v.code).join(',')
    )
    rewriteFinanceObjectNarrativesInPlace(output, {
      message: ideaContent,
      pack: domainCtx.financeLivePack,
    })
    output.explanation = rewriteFinanceNarrative(output.explanation, {
      message: ideaContent,
      pack: domainCtx.financeLivePack,
      correctionFooter: financeGate.correctionFooter,
    })
  }

  if (!persist) {
    console.log(
      '[explainer] generated without persist idea=%s generation_ms=%d',
      ideaId,
      generationMs
    )
    return { explained: true, output, generationMs }
  }

  const { data: existingSteps } = await supabase
    .from('idea_progressions')
    .select('step_number')
    .eq('idea_id', ideaId)
    .eq('user_id', userId)
    .order('step_number', { ascending: false })
    .limit(1)

  const nextStep = (existingSteps?.[0]?.step_number ?? 0) + 1

  const { error: insertError } = await supabase
    .from('idea_progressions')
    .insert({
      user_id: userId,
      idea_id: ideaId,
      step_number: nextStep,
      agent_type: 'explainer',
      input_context: {
        idea_content: ideaContent,
        graph_metrics: graphContext.metrics,
        rejection_context: rejectionContext ?? null,
        domain_frame: domainFrame,
        audience_level: audienceLevel,
        themes,
        tier_plan: tierPlan,
        ...domainCtx.inputContextFields,
        ...financeGate.inputContextFields,
      },
      output: output,
      graph_references: output.graph_references,
      thinker_response: null,
    })

  if (insertError) {
    console.error('[explainer] insert failed for idea=%s: %s', ideaId, insertError.message)
    await markAgentFailed(supabase, ideaId, 'explainer')
    return { explained: false }
  }

  await markAgentCompleted(supabase, ideaId, 'explainer')

  await supabase.from('notifications').insert({
    user_id: userId,
    idea_id: ideaId,
    type: 'new_development',
    message: `${firstName}, "${ideaContent.slice(0, 40)}..." has been explained`,
  })

  console.log(
    '[explainer] completed idea=%s tiers=%s tier3=%s duration_ms=%d',
    ideaId,
    output.tiers_used?.join(',') ?? '?',
    tier3Eligible,
    Math.round(performance.now() - t0)
  )

  return { explained: true }
  } catch (err) {
    console.error('[explainer] run failed:', err)
    if (persist) {
      await markAgentFailed(supabase, ideaId, 'explainer')
    }
    return { explained: false }
  }
}

/** Dry-run explainer for diagram validation — no DB writes. */
export async function previewExplainerConcept(concept: string): Promise<ExplainerOutput | null> {
  return generateExplainerOutput('preview', [EXPLAINER_SYSTEM_PROMPT], concept)
}
