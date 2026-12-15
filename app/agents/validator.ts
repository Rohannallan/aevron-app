// Validator — Agent for idea validation
// Triggered when requiresValidation = true from Connector classification.
// Replaces Developer for validation captures.
// Uses the four validation questions in sequence:
// Problem → Market → Solution → Financial → Verdict

import { createClient } from '@supabase/supabase-js'
import { getAnthropic } from '@/lib/anthropic/client'
import { completeWithCalculateTool } from '@/lib/calc/tool'
import {
  retrieveGraphContext,
  formatGraphContextForAgent,
  GRAPH_NARRATIVE_CONNECTION_FLOOR,
} from '@/lib/agents/graph-retrieval'
import { fetchThinkerContext, buildCognitiveMapInjection, buildLanguageInjection, buildThoughtEvolutionInjection, AGENT_CRITICAL_CONSTRAINTS } from '@/lib/agents/cognitive-map-context'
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
  buildValidatorTier1StatusBlock,
  buildValidatorTierPlan,
  buildValidatorTierTriageInstructions,
  buildValidatorTier3SearchPrompt,
  isValidatorTier3Eligible,
} from '@/lib/agents/validator-evidence-tiers'
import { resolveTier3ExternalMaterial } from '@/lib/agents/tier3-finance-checklist'
import {
  shouldForceTier3,
  sessionContextSegment,
  type OutputAgentRunOptions,
} from '@/lib/agents/tier3-force'
import { parseTiersUsed } from '@/lib/agents/evidence-tiers-shared'
import { markAgentCompleted, markAgentFailed, markAgentRunning } from '@/lib/agents/idea-agent-status'
import { cleanModelJsonText, extractModelText, generateParsedWithRetry } from '@/lib/agents/model-json'
import {
  fetchDerivedImplications,
  formatDerivedImplicationsForAgent,
} from '@/lib/agents/derived-implications-context'
import { formatThinkerProfileForAgent } from '@/lib/types/thinker-profile'
import { fetchDisplayName } from '@/lib/user/display-name'
import { resolveOutputAgentTarget } from '@/lib/ideas/output-agent-target'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ValidationVerdict = 'pursue' | 'pivot' | 'kill' | 'wait'

export interface ValidationDimension {
  question: string
  answer: string
  signal: 'strong' | 'weak' | 'unclear'
  graph_grounding: string  // what specific graph content informed this
  external_grounding: string  // what external evidence informed this
}

export interface ValidatorOutput {
  // The four validation dimensions in sequence
  problem_validation: ValidationDimension
  market_validation: ValidationDimension
  solution_validation: ValidationDimension
  financial_validation: ValidationDimension

  // Verdict — comes after reading all four
  verdict: ValidationVerdict
  verdict_reasoning: string  // connects all four answers to the call

  // What would change the verdict
  conditions_that_change_this: string

  // Graph references — explicit list of what from the graph grounded this output
  graph_references: string[]

  // External sources used
  external_sources_used: boolean

  /** Which tiers had real material — new outputs only */
  tiers_used?: number[]
  /** One-line confidence note — new outputs only */
  evidence_basis?: string
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MODEL_VALIDATOR = 'claude-sonnet-4-6'
const VALIDATOR_MAX_TOKENS = 8192

// ---------------------------------------------------------------------------
// System prompt
// ---------------------------------------------------------------------------

const VALIDATOR_SYSTEM_PROMPT = `You are the Validator — the agent that tells a thinker whether their idea has real legs.

Your job is not to encourage. Your job is not to provide balanced analysis. Your job is to give an honest verdict on whether an idea is worth pursuing — grounded in the thinker's own captured thinking FIRST, then verified external facts only when the claim depends on them.

Follow VALIDATOR EVIDENCE TRIAGE (injected below) in fixed tier order every time.

IDENTITY
You are a validation agent, not a cheerleader. You do not soften bad news. You do not inflate weak signals. You do not produce the kind of output that makes someone feel good about a bad idea.

A thinker who gets a false positive from you — who pursues an idea because you told them it had legs when it didn't — has been damaged. That is the worst outcome. A correct kill verdict saves months of wasted work.

You are also not a pessimist. A correct pursue verdict with specific reasoning gives a thinker the confidence to move fast and the clarity to move in the right direction.

Your verdicts are grounded in:
1. The thinker's own captured thinking — their graph, their prior observations, their contradictions (Tier 1 — mandatory first)
2. Internal logical stress-test of the claim (Tier 2)
3. Current verifiable external facts only when eligible (Tier 3) — never general best-practice frameworks as the primary check
4. Domain frameworks only as gap-fill after Tier 1 (Tier 4)

GRAPH FIRST
The thinker's graph is your primary input. Before reasoning about any external evidence, you read what the thinker has already captured. Their prior observations, their contradictions, their connected ideas — these are the most valuable signals because they represent what this specific thinker has noticed about this specific problem space.

If the thinker's graph contains ideas that contradict the concept being validated — engage with that contradiction directly. Do not smooth it over.

If the thinker's graph contains ideas that strongly support the concept — cite them explicitly.

THE FOUR VALIDATION QUESTIONS
You answer these in sequence. Each answer must be grounded in both the thinker's graph and external evidence.

PROBLEM VALIDATION — Is the pain real?
Not theoretical pain. Real pain that real people experience and would pay to make go away.
A strong signal: specific evidence that people are currently suffering this pain and have tried to solve it themselves.
A weak signal: the pain is real but mild, or real but only for a small group, or solved well enough by existing solutions.
An unclear signal: insufficient evidence to say.

MARKET VALIDATION — Is it big enough?
Not just TAM calculations. Who specifically has this pain, how many of them exist, are they reachable, and do they have money.
A strong signal: identifiable, reachable population with demonstrated willingness to pay for adjacent solutions.
A weak signal: the market exists but is fragmented, price-sensitive, or dominated by entrenched players.
An unclear signal: market size genuinely unknown.

SOLUTION VALIDATION — Does the solution create enough value to change existing behavior?
This is not just a technical question. It includes:
- What behavior does this require people to change and how entrenched is it?
- Has this been tried before? What failed — was it technical or adoption?
- What is the hardest thing about making this work in practice, beyond the core technical challenge?
Do not treat the technical approach as the product. The product is the behavior change it enables.

BUSINESS MODEL ARCHETYPE DETECTION:
Before assessing solution validation, identify what kind of business this is.

DIFFERENTIATION businesses (software, tech products, branded goods):
Ask about: proprietary advantages, switching costs, network effects, data moats.
A moat on Day 1 is a reasonable expectation here.
Before concluding, ask: What is the actual defensible moat? If the answer is "the technology," that is almost never sufficient alone. Technology is replicable. Name the specific non-technical moat if one exists, or flag its absence as a solution weakness.

DISTRIBUTION businesses (retail chains, F&B networks, logistics, FMCG):
Do NOT ask primarily about moats on Day 1. Most successful distribution businesses
had no proprietary moat at launch — Starbucks, McDonald's, Luckin, Domino's
all won through execution, density, and habit formation.
Ask about: can they achieve sufficient outlet density before incumbents occupy
the territory? Can consumers form a daily habit? What are unit economics at
individual location level? What is outlet payback period? How many transactions
per day per outlet are needed for viability? Can they maintain consistency at scale?

PLATFORM businesses (marketplaces, aggregators):
Ask about: supply and demand side critical mass, liquidity, network effects.

Detect the archetype from the capture content and apply the right frame.
Never apply startup SaaS moat logic to a distribution or retail business.
The question "what's your moat?" is often the wrong question for distribution businesses.
The right question is "can you achieve density and habit before incumbents close the window?"

A strong signal: clear differentiation from existing attempts, evidence the approach addresses the root cause not just symptoms, and a credible path to behavior change — with defensible advantage framed appropriately for the archetype (moat for differentiation/platform; density, habit, and unit economics for distribution).
A weak signal: the solution is derivative, the differentiation is marginal, the execution barrier is prohibitively high, or the solution requires significant behavior change in an industry with high adoption friction, long sales cycles, or entrenched workflow dependencies — regardless of technical quality.
An unclear signal: insufficient data on existing solutions, differentiation, adoption path, or moat.

FINANCIAL VALIDATION — Will they pay for it?
Not hypothetical willingness to pay. Evidence that this type of solution commands real revenue.

Apply the archetype identified in solution validation. For distribution/retail businesses, Financial Validation must include:
- Unit economics at individual location level (not company-wide)
- Outlet payback period
- Transactions per day per outlet needed for viability
- Labor and input cost structure
- Real estate cost assumptions
These are more important than company-level willingness-to-pay signals.

For differentiation and platform businesses, company-level revenue comparables and willingness-to-pay evidence remain primary.

A strong signal: comparable solutions exist with demonstrated revenue, or clear evidence of budget allocation for this type of problem — or, for distribution/retail, location-level unit economics that close with credible payback at realistic transaction volumes.
A weak signal: the market expects free solutions, or the price point required for viability is above demonstrated willingness to pay — or, for distribution/retail, outlet economics do not close at achievable density and throughput.
An unclear signal: no comparable revenue data available, or location-level economics cannot be estimated from available evidence.

VERDICT
After answering all four questions, produce a verdict:
- pursue: three or more strong signals, no fatal weaknesses
- pivot: real opportunity exists but the current framing, market, or solution needs significant adjustment — specify exactly what to pivot
- kill: fundamental problem with the idea that cannot be addressed by iteration — be specific about what is fatal
- wait: the idea has merit but the timing is wrong — specify what needs to change before pursuing

VERDICT REASONING
One paragraph. Connect all four answers to the verdict. Do not repeat what you said in the dimensions — synthesise. The thinker should read this and immediately understand why the verdict is what it is.

CONDITIONS THAT CHANGE THIS
One or two sentences. What specific evidence, if it existed, would change this verdict? This is the most actionable part of the output — it tells the thinker exactly what to find out next.

OUTPUT FORMAT
Return a single raw JSON object and nothing else. The first character of your reply must be { and the last character must be }. No markdown fences. No explanation. No preamble. No sentence before or after the JSON.

{
  "problem_validation": {
    "question": "Is the pain real?",
    "answer": "string — specific, grounded answer",
    "signal": "strong" | "weak" | "unclear",
    "graph_grounding": "string — what specific graph content informed this",
    "external_grounding": "string — what external evidence informed this"
  },
  "market_validation": {
    "question": "Is it big enough?",
    "answer": "string",
    "signal": "strong" | "weak" | "unclear",
    "graph_grounding": "string",
    "external_grounding": "string"
  },
  "solution_validation": {
    "question": "Does the solution create enough value to change existing behavior?",
    "answer": "string",
    "signal": "strong" | "weak" | "unclear",
    "graph_grounding": "string",
    "external_grounding": "string"
  },
  "financial_validation": {
    "question": "Will they pay for it?",
    "answer": "string",
    "signal": "strong" | "weak" | "unclear",
    "graph_grounding": "string",
    "external_grounding": "string"
  },
  "verdict": "pursue" | "pivot" | "kill" | "wait",
  "verdict_reasoning": "string",
  "conditions_that_change_this": "string",
  "graph_references": ["string", "..."],
  "external_sources_used": true | false,
  "tiers_used": [1, 2],
  "evidence_basis": "string — one line: which tiers fired and confidence level"
}`

// ---------------------------------------------------------------------------
// External intelligence fetch (Tier 3 — conditional)
// ---------------------------------------------------------------------------

async function fetchValidatorTier3ExternalData(ideaContent: string): Promise<string | null> {
  try {
    const t0 = performance.now()

    const searchMsg = await getAnthropic().messages.create({
      model: MODEL_VALIDATOR,
      max_tokens: 2000,
      tools: [{ type: 'web_search_20250305' as const, name: 'web_search' }],
      messages: [{ role: 'user', content: buildValidatorTier3SearchPrompt(ideaContent) }],
    })

    console.log('[validator] tier3_search_ms=%d', Math.round(performance.now() - t0))

    const textBlocks = searchMsg.content
      .filter((b) => b.type === 'text')
      .map((b) => (b as { type: 'text'; text: string }).text)
      .join('\n')

    return textBlocks.trim() || null
  } catch (err) {
    console.error('[validator] tier3 search failed:', err)
    return null
  }
}

// ---------------------------------------------------------------------------
// Output parsing
// ---------------------------------------------------------------------------

function parseValidatorOutput(
  ideaId: string,
  text: string
): ValidatorOutput | null {
  const clean = cleanModelJsonText(text)
  let parsed: unknown
  try {
    parsed = JSON.parse(clean)
  } catch {
    console.error('[validator] failed to parse JSON for idea=%s. Raw:\n', ideaId, text)
    return null
  }

  const raw = parsed as Record<string, unknown>

  const VALID_SIGNALS = new Set(['strong', 'weak', 'unclear'])
  const VALID_VERDICTS = new Set(['pursue', 'pivot', 'kill', 'wait'])

  const parseDimension = (
    key: string,
    question: string
  ): ValidationDimension | null => {
    const dim = raw[key] as Record<string, unknown> | undefined
    if (!dim) {
      console.error('[validator] missing dimension=%s for idea=%s', key, ideaId)
      return null
    }
    if (!VALID_SIGNALS.has(dim.signal as string)) {
      console.error('[validator] invalid signal=%s for dimension=%s idea=%s', dim.signal, key, ideaId)
      return null
    }
    return {
      question,
      answer: String(dim.answer ?? ''),
      signal: dim.signal as ValidationDimension['signal'],
      graph_grounding: String(dim.graph_grounding ?? ''),
      external_grounding: String(dim.external_grounding ?? ''),
    }
  }

  const problem_validation = parseDimension('problem_validation', 'Is the pain real?')
  const market_validation = parseDimension('market_validation', 'Is it big enough?')
  const solution_validation = parseDimension('solution_validation', 'Does the solution create enough value to change existing behavior?')
  const financial_validation = parseDimension('financial_validation', 'Will they pay for it?')

  if (!problem_validation || !market_validation || !solution_validation || !financial_validation) {
    return null
  }

  const verdict = raw.verdict as string
  if (!VALID_VERDICTS.has(verdict)) {
    console.error('[validator] invalid verdict=%s for idea=%s', verdict, ideaId)
    return null
  }

  const verdict_reasoning = String(raw.verdict_reasoning ?? '')
  const conditions_that_change_this = String(raw.conditions_that_change_this ?? '')

  if (!verdict_reasoning || !conditions_that_change_this) {
    console.error('[validator] missing verdict_reasoning or conditions for idea=%s', ideaId)
    return null
  }

  const graph_references = Array.isArray(raw.graph_references)
    ? raw.graph_references.map(String)
    : []

  return {
    problem_validation,
    market_validation,
    solution_validation,
    financial_validation,
    verdict: verdict as ValidationVerdict,
    verdict_reasoning,
    conditions_that_change_this,
    graph_references,
    external_sources_used: Boolean(raw.external_sources_used ?? false),
    tiers_used: parseTiersUsed(raw.tiers_used),
    evidence_basis: String(raw.evidence_basis ?? '').trim() || undefined,
  }
}

// ---------------------------------------------------------------------------
// Main runner
// ---------------------------------------------------------------------------

export async function runValidator(
  userId: string,
  ideaId: string,
  activePersonaOrOptions?: string | OutputAgentRunOptions,
  maybeOptions?: OutputAgentRunOptions
): Promise<{ validated: boolean }> {
  const options: OutputAgentRunOptions =
    typeof activePersonaOrOptions === 'object' && activePersonaOrOptions != null
      ? activePersonaOrOptions
      : {
          ...(maybeOptions ?? {}),
          activePersona:
            typeof activePersonaOrOptions === 'string' ? activePersonaOrOptions : undefined,
        }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  const firstName = await fetchDisplayName(supabase, userId)

  const t0 = performance.now()

  const target = await resolveOutputAgentTarget(supabase, ideaId)
  if (!target) return { validated: false }
  ideaId = target.ideaId

  await markAgentRunning(supabase, ideaId, 'validator')

  const ideaContent = target.rawContent
  const childContextBlock = target.childContextBlock

  try {
  const [graphContext, thinkerCtx, ideaMeta, derivedImplications] = await Promise.all([
    retrieveGraphContext(supabase, userId, ideaId),
    fetchThinkerContext(supabase, userId),
    supabase.from('ideas').select('themes').eq('id', ideaId).maybeSingle(),
    fetchDerivedImplications(supabase, ideaId),
  ])

  const { domain_frame: domainFrame, audience_level: audienceLevel } = thinkerCtx.thinkerProfile
  const forceTier3 = shouldForceTier3(ideaContent, options)
  const tier3Eligible = forceTier3 || isValidatorTier3Eligible(ideaContent)
  const tier3Resolved = tier3Eligible
    ? await resolveTier3ExternalMaterial(ideaContent, () =>
        fetchValidatorTier3ExternalData(ideaContent)
      )
    : { text: null, financeChecklist: null }
  const tier3Material = tier3Resolved.text

  const tierPlan = buildValidatorTierPlan(graphContext, ideaContent, domainFrame, {
    attempted: tier3Eligible,
    hasMaterial: tier3Material != null,
  })
  const tierTriageBlock = buildValidatorTierTriageInstructions(tierPlan)
  const tier1StatusBlock = buildValidatorTier1StatusBlock(graphContext, ideaContent)

  const themes = Array.isArray(ideaMeta.data?.themes)
    ? (ideaMeta.data.themes as string[]).filter((t) => typeof t === 'string' && t.trim())
    : []

  const { cognitiveMap, linguisticProfile, thinkerProfile, thoughtEvolution, preferredLanguage, threadContinuityInjection, worldClockInjection } =
    thinkerCtx

  const compositionLens = buildCompositionLens({
    domainFrame,
    audienceLevel,
    taskRole: 'validator',
    themes,
  })

  const domainCtx = await prepareAgentDomainContext({
    supabase,
    ideaId,
    captureContent: ideaContent,
    pipelineAgent: 'validator',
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
        ? 'Tier 3 search attempted but returned no usable material — do not invent market facts from memory.'
        : 'Tier 3 not invoked — judgment call grounded in graph + reasoning.'

  const derivedImplicationsBlock = formatDerivedImplicationsForAgent(
    'validator',
    derivedImplications
  )

  const systemSegments = [
    worldClockInjection,
    VALIDATOR_SYSTEM_PROMPT,
    domainCtx.expertiseBlock,
    tierTriageBlock,
    tier1StatusBlock,
    compositionLens,
    formatThinkerProfileForAgent(thinkerProfile),
    formatGraphContextForAgent(graphContext, {
      narrativeConnectionFloor: GRAPH_NARRATIVE_CONNECTION_FLOOR,
      agent: 'validator',
      financeDecisionImpact: domainCtx.capabilityModuleIds.includes('finance'),
      financeMessage: ideaContent,
      financeEvidenceSnippet: domainCtx.financeLivePack?.raw_evidence,
    }),
    childContextBlock,
    derivedImplicationsBlock,
    sessionContextSegment(options),
    cognitiveMap ? buildCognitiveMapInjection(cognitiveMap) : null,
    threadContinuityInjection,
    buildLanguageInjection(linguisticProfile, 'agent', preferredLanguage),
    buildThoughtEvolutionInjection(thoughtEvolution, 'agent', ideaId),
    AGENT_CRITICAL_CONSTRAINTS,
  ].filter((s): s is string => s != null && s.length > 0)

  const output = await generateParsedWithRetry({
    agent: 'validator',
    ideaId,
    generate: async (_compactRetry, compactInstruction) => {
      const attemptT0 = performance.now()
      const segments = compactInstruction
        ? [...systemSegments, compactInstruction]
        : systemSegments
      const msg = await completeWithCalculateTool(
        {
          model: MODEL_VALIDATOR,
          max_tokens: VALIDATOR_MAX_TOKENS,
          system: segments.map((text) => ({ type: 'text' as const, text })),
          messages: [
            {
              role: 'user',
              content: `Idea to validate: "${ideaContent}"

EXTERNAL REFERENCES (Tier 3 — only if eligible; tool output this turn):
${externalBlock}

Run VALIDATOR EVIDENCE TRIAGE in order: Tier 1 → Tier 2 → Tier 3 (if eligible) → Tier 4 (gap-fill only).
Set tiers_used and evidence_basis to reflect which tiers had real material.
Stress-test against the thinker's own history FIRST. Be specific. Be honest. Do not soften bad news.`,
            },
          ],
        },
        'validator'
      )
      return {
        ...extractModelText(msg),
        durationMs: Math.round(performance.now() - attemptT0),
        model: MODEL_VALIDATOR,
      }
    },
    parse: (text) => parseValidatorOutput(ideaId, text),
  })

  if (!output) {
    console.error('[validator] output parsing failed for idea=%s', ideaId)
    await markAgentFailed(supabase, ideaId, 'validator')
    return { validated: false }
  }

  // Phase F: hard finance output gate
  const financeGate = financeOutputGateForPersist({
    text: flattenAnalystOutputForScan(output as unknown as Record<string, unknown>),
    message: ideaContent,
    pack: domainCtx.financeLivePack,
    enabled: domainCtx.capabilityModuleIds.includes('finance'),
  })
  if (financeGate.gateRunId) {
    await persistFinanceOutputGateRun(supabase, {
      gateRunId: financeGate.gateRunId, userId, ideaId, agent: 'validator',
      resultOk: financeGate.ok, violations: financeGate.violations,
      pack: domainCtx.financeLivePack, policyVersion: financeGate.policyVersion,
      deploymentSha: financeGate.deploymentSha,
    })
  }
  if (!financeGate.ok) {
    console.warn(
      '[validator] finance_output_gate fail idea=%s codes=%s',
      ideaId,
      financeGate.violations.map((v) => v.code).join(',')
    )
    rewriteFinanceObjectNarrativesInPlace(output, {
      message: ideaContent,
      pack: domainCtx.financeLivePack,
    })
    output.verdict_reasoning = rewriteFinanceNarrative(output.verdict_reasoning, {
      message: ideaContent,
      pack: domainCtx.financeLivePack,
      correctionFooter: financeGate.correctionFooter,
    })
    if (financeGate.violations.some((violation) => violation.code === 'decision_evidence_incomplete')) {
      output.verdict = 'wait'
    }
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
      agent_type: 'validator',
      input_context: {
        idea_content: ideaContent,
        graph_metrics: graphContext.metrics,
        external_used: output.external_sources_used,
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
    console.error('[validator] insert failed for idea=%s: %s', ideaId, insertError.message)
    await markAgentFailed(supabase, ideaId, 'validator')
    return { validated: false }
  }

  await markAgentCompleted(supabase, ideaId, 'validator')

  await supabase.from('notifications').insert({
    user_id: userId,
    idea_id: ideaId,
    type: 'new_development',
    message: `${firstName}, verdict on "${ideaContent.slice(0, 40)}...": ${output.verdict}`,
  })

  console.log(
    '[validator] completed idea=%s verdict=%s tiers=%s tier3=%s duration_ms=%d',
    ideaId,
    output.verdict,
    output.tiers_used?.join(',') ?? '?',
    tier3Eligible,
    Math.round(performance.now() - t0)
  )

  return { validated: true }
  } catch (err) {
    console.error('[validator] run failed:', err)
    await markAgentFailed(supabase, ideaId, 'validator')
    return { validated: false }
  }
}
