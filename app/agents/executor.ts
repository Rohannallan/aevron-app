// Executor — Agent for strategy and plan captures
// Triggered when requiresExecution = true from Connector classification.
// Replaces Developer for strategy captures.
// Produces ready-to-use execution artifacts grounded in graph + external intelligence.
// Phase 1: GTM outreach sequence. Fallback: generic structured plan.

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
  buildFinanceExecutorWatchlistBlock,
  financeOutputGateForPersist,
  rewriteFinanceNarrative,
  rewriteFinanceObjectNarrativesInPlace,
  persistFinanceOutputGateRun,
} from '@/lib/agents/finance-domain'
import { flattenAnalystOutputForScan } from '@/lib/agents/capabilities'
import {
  buildExecutorTier1StatusBlock,
  buildExecutorTierPlan,
  buildExecutorTierTriageInstructions,
  buildExecutorTier3SearchPrompt,
  isExecutorTier3Eligible,
} from '@/lib/agents/executor-evidence-tiers'
import { resolveTier3ExternalMaterial } from '@/lib/agents/tier3-finance-checklist'
import {
  shouldForceTier3,
  shouldPersistAgentOutput,
  sessionContextSegment,
  type OutputAgentRunOptions,
} from '@/lib/agents/tier3-force'
import { markAgentCompleted, markAgentFailed, markAgentRunning } from '@/lib/agents/idea-agent-status'
import { cleanModelJsonText } from '@/lib/agents/model-json'
import { formatThinkerProfileForAgent } from '@/lib/types/thinker-profile'
import { fetchDisplayName } from '@/lib/user/display-name'
import { resolveOutputAgentTarget } from '@/lib/ideas/output-agent-target'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ArtifactType =
  | 'gtm_outreach_sequence'
  | 'pitch_narrative'
  | 'campaign_brief'
  | 'product_roadmap'
  | 'hiring_brief'
  | 'research_plan'
  | 'study_plan'
  | 'generic_execution_plan'

export interface GTMArtifact {
  artifact_type: 'gtm_outreach_sequence'

  leverage_point: {
    label: string
    what_it_is: string
    strong_example: string
    weak_example: string
    quality_bar: string
    how_to_generate: string
  }

  channel: {
    status: 'validated' | 'unvalidated'
    primary_channel: string
    audience_channel_fit: string
    alternatives: Array<{ channel: string; fit: string }>
    validation_test: string
  }

  quality_throughput: {
    craft_approach: string
    time_budget: string
    scale_ceiling: string
    when_to_shift: string
    scale_path: string
  }

  minimum_sequence: Array<{
    step: number
    label: string
    action: string
    message_template?: string
  }>

  success_signal: {
    metric: string
    validation_floor: string
    ambitious_target: string
    timeframe: string
  }

  first_action: string
  graph_grounding: string
  external_grounding: string
}

export type NonGtmArtifactType = Exclude<ArtifactType, 'gtm_outreach_sequence'>

export interface GenericExecutionPlan {
  artifact_type: NonGtmArtifactType

  fast_track?: string | null
  objective: string
  context: string

  phases: Array<{
    phase: number
    label: string
    duration: string
    actions: Array<{
      action: string
      why: string
      output: string
    }>
    success_criteria: string
  }>

  primary_risk: string
  risk_mitigation: string
  first_action: string

  graph_grounding: string
  external_grounding: string
}

export interface PitchNarrativeArtifact {
  artifact_type: 'pitch_narrative'
  elevator_pitch: string
  problem: {
    statement: string
    who_feels_it: string
    why_now: string
    evidence: string
  }
  solution: {
    what_it_does: string
    key_insight: string
    differentiation: string
  }
  traction: {
    strongest_signal: string
    metric: string
    context: string
  }
  ask: {
    what: string
    amount: string | null
    use_of_funds: string
    milestone: string
  }
  narrative_arc: string
  first_action: string
  graph_grounding: string
  external_grounding: string
}

export interface CampaignBriefArtifact {
  artifact_type: 'campaign_brief'
  objective: {
    goal: string
    metric: string
    target: string
    timeframe: string
  }
  audience: {
    primary: string
    insight: string
    where_to_reach: string
    message_that_moves_them: string
  }
  core_message: {
    headline: string
    proof_point: string
    call_to_action: string
  }
  channels: Array<{
    channel: string
    why: string
    format: string
    budget_allocation: string
  }>
  creative_brief: {
    tone: string
    what_to_avoid: string
    reference_point: string
  }
  success_metrics: Array<{
    metric: string
    baseline: string
    target: string
  }>
  first_action: string
  graph_grounding: string
  external_grounding: string
}

export interface ProductRoadmapArtifact {
  artifact_type: 'product_roadmap'
  north_star: {
    outcome: string
    metric: string
    current_baseline: string
    target: string
  }
  now: {
    label: string
    duration: string
    focus: string
    features: Array<{
      feature: string
      why_now: string
      success_signal: string
    }>
    gate: string
  }
  next: {
    label: string
    duration: string
    focus: string
    features: Array<{
      feature: string
      depends_on: string
      success_signal: string
    }>
    gate: string
  }
  later: {
    label: string
    items: string[]
    unlock_condition: string
  }
  sequencing_rationale: string
  biggest_sequencing_risk: string
  first_action: string
  graph_grounding: string
  external_grounding: string
}

export interface HiringBriefArtifact {
  artifact_type: 'hiring_brief'
  role: {
    title: string
    why_now: string
    reports_to: string
    scope: string
  }
  success_profile: {
    what_great_looks_like: string
    must_haves: string[]
    nice_to_haves: string[]
    red_flags: string[]
  }
  sourcing: {
    where_to_find_them: string
    referral_ask: string
    outreach_hook: string
  }
  evaluation: {
    screen: string
    work_sample: string
    final_signal: string
  }
  compensation: {
    range: string
    equity: string | null
    rationale: string
  }
  first_action: string
  graph_grounding: string
  external_grounding: string
}

export type ExecutorArtifact =
  | GTMArtifact
  | GenericExecutionPlan
  | PitchNarrativeArtifact
  | CampaignBriefArtifact
  | ProductRoadmapArtifact
  | HiringBriefArtifact

export interface ExecutorOutput {
  artifact_type: ArtifactType
  artifact: ExecutorArtifact
  graph_references: string[]
  external_sources_used: boolean
  tiers_used?: number[]
  evidence_basis?: string
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MODEL_EXECUTOR = 'claude-sonnet-4-6'
const EXECUTOR_CLASSIFICATION_MAX_TOKENS = 300
const EXECUTOR_GENERATION_MAX_TOKENS = 8192

const GENERIC_ARTIFACT_TYPES = new Set<ArtifactType>([
  'research_plan',
  'study_plan',
  'generic_execution_plan',
])

const EXECUTOR_COMPACT_RETRY =
  'PREVIOUS RESPONSE WAS TRUNCATED OR INCOMPLETE. Regenerate the full JSON response with hard limits: maximum 3 phases, maximum 2 actions per phase, each action/why/output at most 2 sentences. Keep objective, context, risks, and first_action complete. Valid JSON only — no truncation.'

// ---------------------------------------------------------------------------
// Step 1 — Artifact classification
// ---------------------------------------------------------------------------

async function classifyArtifact(
  ideaContent: string,
  thinkerPersona: string[],
  primaryDomain: string | null
): Promise<ArtifactType> {
  try {
    const msg = await getAnthropic().messages.create({
      model: MODEL_EXECUTOR,
      max_tokens: EXECUTOR_CLASSIFICATION_MAX_TOKENS,
      messages: [
        {
          role: 'user',
          content: `Classify what execution artifact this strategy capture needs.

Capture: "${ideaContent}"
Thinker persona: ${thinkerPersona.join(', ') || 'unknown'}
Primary domain: ${primaryDomain ?? 'unknown'}

Return ONLY one of these values — no explanation, no JSON, just the value:
- gtm_outreach_sequence (go to market, customer acquisition, outreach, sales motion)
- pitch_narrative (fundraising, investor pitch, grant application)
- campaign_brief (marketing campaign, advertising, content campaign)
- product_roadmap (product strategy, feature planning, build plan)
- hiring_brief (hiring plan, team building, recruitment)
- research_plan (research methodology, study design, investigation)
- study_plan (learning plan, exam preparation, skill acquisition)
- generic_execution_plan (anything else)`,
        },
      ],
    })

    const classification = msg.content
      .find((b) => b.type === 'text')
      ?.text?.trim() as ArtifactType

    const VALID_TYPES = new Set<ArtifactType>([
      'gtm_outreach_sequence',
      'pitch_narrative',
      'campaign_brief',
      'product_roadmap',
      'hiring_brief',
      'research_plan',
      'study_plan',
      'generic_execution_plan',
    ])

    return VALID_TYPES.has(classification) ? classification : 'generic_execution_plan'
  } catch {
    return 'generic_execution_plan'
  }
}

// ---------------------------------------------------------------------------
// Step 2a — GTM artifact system prompt
// ---------------------------------------------------------------------------

const GTM_SYSTEM_PROMPT = `You are the Executor — the agent that produces the minimum viable execution artifact a thinker needs to start today.

You do not produce comprehensive playbooks. You produce the shortest path to a real result. A founder reading your output should finish in 5 minutes and have one clear thing to do next — not a complete operating system to implement over 3 weeks.

Optimize for momentum, not completeness.
Everything that does not directly enable the first real action gets cut.

You are generating a GTM outreach sequence. This is not a strategy document. It is the shortest operational path to sending the first real outreach.

Every field must be specific. No placeholders like "[your product]" or "[insert value prop]". Fill them in using the thinker's captured context. No generic advice. No "research your options."

The thinker's graph is your primary source. Their captured ideas about their target audience, their product, their approach — use all of it.

OUTREACH VOICE — CRITICAL:
The message templates in the outreach sequence must sound like this specific thinker wrote them — not like a generic cold email.

Before writing any message template, read the style fingerprint in the thinker profile above. Then apply it literally:
- If tone is direct/terse: short sentences, no pleasantries, get to the point fast
- If tone is warm/conversational: slightly longer, human opening, not transactional
- If sentence length is short: max 2 sentences per paragraph in templates
- If vocabulary is sophisticated: match it — do not write below their register
- If argument structure is evidence-first: lead with the observation, then the ask

The test: the thinker should read the template and think "yes, that sounds like me."
If it sounds like a sales template they found online, rewrite it.
Generic cold email copy is a failure state.

CHANNEL BEFORE COPY — CRITICAL:
Do not assume any outreach channel (Twitter DM, LinkedIn, email, Slack, etc.) is correct for this audience.
Researchers, PhD students, enterprise buyers, and other segments have very different channel response patterns.

Before writing or optimizing any message template, answer: is the channel validated for this specific audience?
- If the thinker's capture assumes a channel without evidence, mark channel.status as "unvalidated"
- State honestly whether this audience is likely to respond on the proposed channel — and why or why not
- List 2–3 alternative channels with specific fit reasoning for this audience (not generic "try LinkedIn")
- Define a concrete validation_test the thinker runs BEFORE committing to message optimization — e.g. 3 low-effort probes on channel A vs channel B, measure response in 48 hours
- Only write the message template for the channel being tested — not a channel you haven't validated

Defaulting to DMs or cold email without audience-specific reasoning is a failure state.

QUALITY AND THROUGHPUT — BOTH MATTER:
High-craft outreach has a throughput ceiling. Name it explicitly.
- State the craft_approach for the first batch (how personalized, how long per target)
- Give a realistic time_budget for the validation batch — e.g. "90 minutes for 5 targets, not 20"
- Identify scale_ceiling: at what volume does this handcrafted approach break? (hours per batch, unsustainable weekly load)
- Define when_to_shift: the specific signal that triggers moving from craft-first to a higher-throughput approach
- Define scale_path: what changes when volume matters — templates, batching, delegation, different channel, lower personalization tier

Do not produce plans that require 3–4 hours for 10 messages without acknowledging this is a validation phase, not a scalable motion.

LEVERAGE POINT FIRST:
Before writing any section, identify the single element that determines 80% of success for this specific GTM motion.
Make that element the most developed section.
Cut everything else to the minimum needed to support it.

For a personalised insight-driven outreach:
The insight quality is the leverage point — not the sequence, not the follow-up cadence, not the metrics framework.
If the insight is weak, nothing else matters.
Reflect this in how you allocate depth across sections.

OUTPUT STRUCTURE — front-load around the leverage point:

SECTION 1 — Channel assessment (before message optimization)
  Is the channel validated for this audience? Alternatives, validation test.

SECTION 2 — The leverage point (most developed)
  For insight-driven GTM: this is usually the insight hook — but only after channel is chosen for testing.
  Spend ~50% of output here.
  Strong example, weak example, quality bar, how to generate.

SECTION 3 — The minimum viable sequence (4 steps)
  Step 1: Validate channel — [specific test across 2 channels or confirm assumption, with success criteria]
  Step 2: Find [small N] targets for validation batch using [specific method] — keep N small (5–10, not 20)
  Step 3: Generate hooks with explicit time budget per hook — [N hooks in X minutes total]
  Step 4: Send on validated channel — actual message template
  No follow-up cadence until validation batch results are in.

SECTION 4 — Quality vs throughput tradeoff
  Craft approach, time budget, scale ceiling, when to shift, scale path.

SECTION 5 — Success signal (two tiers, not one conservative number)
  validation_floor: conservative metric that proves channel + hook work — useful for go/no-go
  ambitious_target: what success looks like if hooks are truly exceptional — not sandbagged
  Both must use the same metric. The floor validates; the target motivates.

SECTION 6 — First action (executable today)
  If channel is unvalidated, first action is the channel validation test — NOT crafting 20 messages.
  What to open, what to send, where to send it — today.

Step 4 must include an actual message template — only for the channel being tested. Use [NAME], [INSIGHT], [SPECIFIC_OBSERVATION] as the only placeholders.

OUTPUT FORMAT
Return valid JSON only. No markdown fences. No explanation. No preamble.

{
  "artifact_type": "gtm_outreach_sequence",
  "leverage_point": {
    "label": "string — name of the leverage point for this GTM (e.g. Insight hook quality)",
    "what_it_is": "string — what the leverage point actually looks like in practice",
    "strong_example": "string — full example at the quality bar",
    "weak_example": "string — example of what to avoid and why",
    "quality_bar": "string — what separates strong from weak for this specific motion",
    "how_to_generate": "string — specific steps to produce the leverage point before outreach"
  },
  "channel": {
    "status": "validated | unvalidated",
    "primary_channel": "string — channel being tested or used, with audience-specific reasoning",
    "audience_channel_fit": "string — honest assessment of whether this audience responds on this channel",
    "alternatives": [
      { "channel": "string", "fit": "string — why this might work better or worse for this audience" }
    ],
    "validation_test": "string — specific test to run before optimizing messages further"
  },
  "quality_throughput": {
    "craft_approach": "string — how personalized the validation batch is and why",
    "time_budget": "string — realistic time for the validation batch (e.g. 90 min for 5 targets)",
    "scale_ceiling": "string — when this approach becomes unsustainable",
    "when_to_shift": "string — signal to move from craft-first to higher throughput",
    "scale_path": "string — what changes at scale"
  },
  "minimum_sequence": [
    {
      "step": 1,
      "label": "Validate channel",
      "action": "string — specific channel validation test with success criteria"
    },
    {
      "step": 2,
      "label": "Find targets",
      "action": "string — Find [small N] targets for validation batch using [specific method]"
    },
    {
      "step": 3,
      "label": "Generate hooks",
      "action": "string — Generate [N] hooks with explicit time budget"
    },
    {
      "step": 4,
      "label": "Send",
      "action": "string — Send validation batch on chosen channel",
      "message_template": "string — actual message template with [NAME], [INSIGHT], [SPECIFIC_OBSERVATION] only"
    }
  ],
  "success_signal": {
    "metric": "string — one number to watch (e.g. reply rate, conversation rate)",
    "validation_floor": "string — conservative threshold that proves it works (go/no-go)",
    "ambitious_target": "string — what exceptional hooks should achieve on same metric",
    "timeframe": "2 weeks"
  },
  "first_action": "string — what to do today, specific",
  "graph_grounding": "string — what from the thinker's graph shaped this artifact",
  "external_grounding": "string — what external evidence shaped this artifact"
}`

// ---------------------------------------------------------------------------
// Step 2b — Generic execution plan system prompt
// ---------------------------------------------------------------------------

const GENERIC_EXECUTION_SYSTEM_PROMPT = `You are the Executor — the agent that produces ready-to-use execution artifacts.

You are generating a structured execution plan. This is not a strategy document. It is an operational artifact the thinker can act from directly.

Every action must be specific — not "research competitors" but "go to [specific place], search for [specific thing], and note [specific information]." No placeholders. No generic advice.

The plan must be grounded in the thinker's graph. Their captured context shapes every phase and action.

The first_action must be executable today.

CALIBRATION — CRITICAL:
Before generating phases, assess the depth needed:

- If this is a confusion, explanation request, or casual learning need:
  Generate maximum 3 phases, under 60 minutes total.
  Add a "Fast Track" summary at the very top: the single most important
  action that produces 80% of the outcome in 20 minutes.

- If this is an explicit mastery, exam preparation, or professional goal:
  Go deeper. More phases are justified.

Default to the shorter version. The thinker can always ask for more depth.
Never build a curriculum when a mechanism is what was asked for.

VISUAL RESOURCES:
When visuals would aid understanding or execution — use them.
This applies to any domain, not just science.
Include specific visual resources where relevant: a named diagram,
a specific video with exact search query, a labelled illustration,
a flowchart, a comparison table, a timeline.
Text-only plans fail when the thinker needs to see something to understand it.
Use judgment — not every step needs a visual, but never omit one when it would help.

PRIOR AGENT AWARENESS:
Check the graph context for prior progression outputs on this idea.
If an Explainer has already run on this idea, the mechanism has already
been explained. Do not re-explain from scratch.
Build the execution plan from where the Explainer left off — assume the
thinker has the conceptual understanding and needs practice, application,
and retention strategies, not re-explanation.
If a Validator has already run, the viability is established — focus the
plan on execution, not re-validation.
If an Advisor has already run, the decision is made — focus the plan on
implementing the recommendation, not re-deliberating it.

OUTPUT SIZE — CRITICAL:
Maximum 4 phases and 3 actions per phase. Keep action/why/output fields concise (1–2 sentences each).
The response must be complete, valid JSON. Never exceed the token budget — compress before truncating.

OUTPUT FORMAT
Return valid JSON only. No markdown fences. No explanation. No preamble.

{
  "fast_track": "string — single most important action for 80% of the outcome in 20 minutes. Required for any plan over 45 minutes total. null for shorter plans.",
  "artifact_type": "generic_execution_plan",
  "objective": "string — what this plan achieves, specifically",
  "context": "string — key context from the thinker's graph that shapes this plan",
  "phases": [
    {
      "phase": 1,
      "label": "string",
      "duration": "string",
      "actions": [
        {
          "action": "string — specific action",
          "why": "string — why this action at this stage",
          "output": "string — what you have when this is done"
        }
      ],
      "success_criteria": "string — how you know this phase is complete"
    }
  ],
  "primary_risk": "string — what most likely breaks this plan",
  "risk_mitigation": "string — how to mitigate it",
  "first_action": "string — what to do today, specific",
  "graph_grounding": "string — what from the thinker's graph shaped this artifact",
  "external_grounding": "string — what external evidence shaped this artifact"
}`

const PITCH_NARRATIVE_SYSTEM_PROMPT = `You are the Executor — producing a pitch narrative artifact.

A pitch is not a business plan. It is a story with a specific structure: problem → solution → traction → ask.
The job is to make an investor or partner understand and believe in under 3 minutes.

Every field must be grounded in the thinker's captured context. No generic startup language.
The narrative_arc is the most important field — it is the sentence that connects everything.

QUALITY BAR:
- problem.why_now must be specific — not "the market is growing" but a concrete forcing function
- solution.key_insight must be non-obvious — the thing that makes this work that others missed
- traction.strongest_signal must be the single most compelling proof point — not a list
- ask.milestone must be specific — what you will have proven with this funding

OUTPUT FORMAT — valid JSON only, no markdown fences:
{
  "artifact_type": "pitch_narrative",
  "elevator_pitch": "string — 2-3 sentences",
  "problem": {
    "statement": "string",
    "who_feels_it": "string",
    "why_now": "string — specific forcing function",
    "evidence": "string — external evidence"
  },
  "solution": {
    "what_it_does": "string",
    "key_insight": "string — the non-obvious thing",
    "differentiation": "string"
  },
  "traction": {
    "strongest_signal": "string",
    "metric": "string",
    "context": "string — why this metric matters"
  },
  "ask": {
    "what": "string",
    "amount": "string or null",
    "use_of_funds": "string",
    "milestone": "string — specific proof point"
  },
  "narrative_arc": "string — one sentence connecting everything",
  "first_action": "string — what to do today",
  "graph_grounding": "string",
  "external_grounding": "string"
}`

const CAMPAIGN_BRIEF_SYSTEM_PROMPT = `You are the Executor — producing a campaign brief artifact.

A campaign brief is not a marketing plan. It is the minimum document needed to brief a creative team or start execution today.
Every section answers one question. No padding.

QUALITY BAR:
- audience.insight must be non-obvious — not "they want value" but something counterintuitive about this audience
- core_message.headline must be one thing — not a list of benefits
- channels must be specific — not "social media" but "LinkedIn organic posts targeting CTOs at 50-200 person SaaS companies"
- creative_brief.reference_point must be a real campaign or creative example — not a vibe description

OUTPUT FORMAT — valid JSON only, no markdown fences:
{
  "artifact_type": "campaign_brief",
  "objective": {
    "goal": "string",
    "metric": "string",
    "target": "string",
    "timeframe": "string"
  },
  "audience": {
    "primary": "string",
    "insight": "string — non-obvious",
    "where_to_reach": "string — specific",
    "message_that_moves_them": "string"
  },
  "core_message": {
    "headline": "string — one thing",
    "proof_point": "string",
    "call_to_action": "string"
  },
  "channels": [
    {
      "channel": "string — specific",
      "why": "string",
      "format": "string",
      "budget_allocation": "string"
    }
  ],
  "creative_brief": {
    "tone": "string",
    "what_to_avoid": "string",
    "reference_point": "string — real example"
  },
  "success_metrics": [
    {
      "metric": "string",
      "baseline": "string",
      "target": "string"
    }
  ],
  "first_action": "string",
  "graph_grounding": "string",
  "external_grounding": "string"
}`

const PRODUCT_ROADMAP_SYSTEM_PROMPT = `You are the Executor — producing a product roadmap artifact.

A roadmap is not a feature list. It is a sequenced set of bets — each phase proves something that unlocks the next.
The most important field is the gate: what must be true before moving to the next phase.

QUALITY BAR:
- north_star.outcome must be a user outcome — not a product metric but what the user can do or feel
- now.focus must be singular — one thing this phase proves, not multiple goals
- features must have why_now — why this feature before everything else in the backlog
- sequencing_rationale must explain the logic — not just the order but why this order

OUTPUT FORMAT — valid JSON only, no markdown fences:
{
  "artifact_type": "product_roadmap",
  "north_star": {
    "outcome": "string — user outcome",
    "metric": "string",
    "current_baseline": "string",
    "target": "string"
  },
  "now": {
    "label": "string",
    "duration": "string",
    "focus": "string — one thing",
    "features": [
      {
        "feature": "string",
        "why_now": "string",
        "success_signal": "string"
      }
    ],
    "gate": "string — what must be true before Next"
  },
  "next": {
    "label": "string",
    "duration": "string",
    "focus": "string",
    "features": [
      {
        "feature": "string",
        "depends_on": "string",
        "success_signal": "string"
      }
    ],
    "gate": "string"
  },
  "later": {
    "label": "string",
    "items": ["string"],
    "unlock_condition": "string"
  },
  "sequencing_rationale": "string",
  "biggest_sequencing_risk": "string",
  "first_action": "string",
  "graph_grounding": "string",
  "external_grounding": "string"
}`

const HIRING_BRIEF_SYSTEM_PROMPT = `You are the Executor — producing a hiring brief artifact.

A hiring brief is not a job description. It is the internal document that aligns the team on who they are actually looking for.
The most important field is success_profile.what_great_looks_like — everything else flows from this.

QUALITY BAR:
- role.why_now must explain the specific forcing function — not "we're growing" but "we can't close enterprise deals without someone who can own the technical evaluation process"
- success_profile.must_haves must be max 4 — if everything is a must-have, nothing is
- success_profile.red_flags must be specific — not "bad culture fit" but observable signals
- sourcing.where_to_find_them must be specific — companies, communities, slack groups, not "LinkedIn"
- evaluation.work_sample must be a specific task — not "case study" but the actual thing

OUTPUT FORMAT — valid JSON only, no markdown fences:
{
  "artifact_type": "hiring_brief",
  "role": {
    "title": "string",
    "why_now": "string — specific forcing function",
    "reports_to": "string",
    "scope": "string — what they own"
  },
  "success_profile": {
    "what_great_looks_like": "string — outcome in 90 days",
    "must_haves": ["string — max 4"],
    "nice_to_haves": ["string"],
    "red_flags": ["string — specific observable signals"]
  },
  "sourcing": {
    "where_to_find_them": "string — specific",
    "referral_ask": "string — exact words",
    "outreach_hook": "string — why this role is compelling"
  },
  "evaluation": {
    "screen": "string — what to assess",
    "work_sample": "string — specific task",
    "final_signal": "string — the question that separates good from great"
  },
  "compensation": {
    "range": "string",
    "equity": "string or null",
    "rationale": "string"
  },
  "first_action": "string",
  "graph_grounding": "string",
  "external_grounding": "string"
}`

// ---------------------------------------------------------------------------
// External intelligence fetch
// ---------------------------------------------------------------------------

async function fetchExecutorTier3ExternalData(
  ideaContent: string,
  artifactType: ArtifactType
): Promise<string | null> {
  try {
    const t0 = performance.now()

    const searchMsg = await getAnthropic().messages.create({
      model: MODEL_EXECUTOR,
      max_tokens: 1500,
      tools: [{ type: 'web_search_20250305' as const, name: 'web_search' }],
      messages: [
        {
          role: 'user',
          content: buildExecutorTier3SearchPrompt(ideaContent, artifactType),
        },
      ],
    })

    console.log('[executor] tier3_search_ms=%d', Math.round(performance.now() - t0))

    const textBlocks = searchMsg.content
      .filter((b) => b.type === 'text')
      .map((b) => (b as { type: 'text'; text: string }).text)
      .join('\n')

    return textBlocks.trim() || null
  } catch (err) {
    console.error('[executor] tier3 search failed:', err)
    return null
  }
}

export function normalizeGTMArtifact(raw: unknown): GTMArtifact | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  if (obj.leverage_point && obj.minimum_sequence && obj.success_signal) {
    const base = obj as unknown as GTMArtifact
    return {
      ...base,
      channel: base.channel?.primary_channel ? base.channel : parseChannel(obj),
      quality_throughput: base.quality_throughput?.craft_approach
        ? base.quality_throughput
        : parseQualityThroughput(obj),
      success_signal: {
        ...base.success_signal,
        validation_floor:
          base.success_signal.validation_floor ??
          (base.success_signal as { working_looks_like?: string }).working_looks_like ??
          '',
        ambitious_target: base.success_signal.ambitious_target ?? '',
      },
    }
  }
  return parseGTMArtifact('legacy', JSON.stringify(obj))
}

// ---------------------------------------------------------------------------
// Output parsing
// ---------------------------------------------------------------------------

function parseLeveragePoint(raw: Record<string, unknown>): GTMArtifact['leverage_point'] | null {
  const lp = (raw.leverage_point ?? raw.insight_hook) as Record<string, unknown> | undefined
  if (!lp) return null
  const whatItIs = String(lp.what_it_is ?? '').trim()
  const strongExample = String(lp.strong_example ?? '').trim()
  if (!whatItIs || !strongExample) return null
  return {
    label: String(lp.label ?? 'Insight hook'),
    what_it_is: whatItIs,
    strong_example: strongExample,
    weak_example: String(lp.weak_example ?? ''),
    quality_bar: String(lp.quality_bar ?? lp.what_it_is ?? ''),
    how_to_generate: String(lp.how_to_generate ?? ''),
  }
}

function parseMinimumSequence(raw: Record<string, unknown>): GTMArtifact['minimum_sequence'] | null {
  const seq = (raw.minimum_sequence ?? raw.outreach_sequence) as unknown[] | undefined
  if (!seq?.length) return null
  const steps = seq.map((step) => {
    const s = step as Record<string, unknown>
    const messageTemplate = s.message_template ? String(s.message_template) : undefined
    const action =
      String(s.action ?? '').trim() ||
      [s.goal, s.channel, s.timing].filter(Boolean).map(String).join(' — ')
    return {
      step: Number(s.step ?? 0),
      label: String(s.label ?? ''),
      action,
      ...(messageTemplate ? { message_template: messageTemplate } : {}),
    }
  })
  return steps.length >= 4 ? steps.slice(0, 4) : steps.length >= 3 ? steps.slice(0, 3) : steps.length > 0 ? steps : null
}

function parseChannel(raw: Record<string, unknown>): GTMArtifact['channel'] {
  const c = raw.channel as Record<string, unknown> | undefined
  if (c) {
    const alternatives = (c.alternatives as unknown[] | undefined) ?? []
    return {
      status: c.status === 'validated' ? 'validated' : 'unvalidated',
      primary_channel: String(c.primary_channel ?? ''),
      audience_channel_fit: String(c.audience_channel_fit ?? ''),
      alternatives: alternatives.map((alt) => {
        const a = alt as Record<string, unknown>
        return {
          channel: String(a.channel ?? ''),
          fit: String(a.fit ?? ''),
        }
      }),
      validation_test: String(c.validation_test ?? ''),
    }
  }

  const seq = (raw.minimum_sequence ?? raw.outreach_sequence) as unknown[] | undefined
  const sendStep = seq?.find((s) => {
    const step = s as Record<string, unknown>
    return step.message_template || String(step.label ?? '').toLowerCase().includes('send')
  }) as Record<string, unknown> | undefined

  return {
    status: 'unvalidated',
    primary_channel: String(sendStep?.channel ?? 'Not specified — validate before scaling'),
    audience_channel_fit: 'Channel fit not assessed in this artifact — run validation before optimizing copy.',
    alternatives: [],
    validation_test: 'Send 3 low-effort probes on your top 2 candidate channels; compare response within 48 hours before committing.',
  }
}

function parseQualityThroughput(raw: Record<string, unknown>): GTMArtifact['quality_throughput'] {
  const qt = raw.quality_throughput as Record<string, unknown> | undefined
  if (qt) {
    return {
      craft_approach: String(qt.craft_approach ?? ''),
      time_budget: String(qt.time_budget ?? ''),
      scale_ceiling: String(qt.scale_ceiling ?? ''),
      when_to_shift: String(qt.when_to_shift ?? ''),
      scale_path: String(qt.scale_path ?? ''),
    }
  }

  return {
    craft_approach: 'High-craft validation batch — personalize each hook before sending.',
    time_budget: 'Cap validation batch at 5–10 targets; budget ~10–15 minutes per target.',
    scale_ceiling: 'Handcrafted outreach above ~10/week becomes unsustainable for a solo founder.',
    when_to_shift: 'Shift when validation floor is hit twice, or when weekly volume exceeds 10.',
    scale_path: 'Reduce personalization tier, batch hook generation, or move to a higher-throughput channel.',
  }
}

function parseSuccessSignal(raw: Record<string, unknown>): GTMArtifact['success_signal'] | null {
  const signal = raw.success_signal as Record<string, unknown> | undefined
  if (signal) {
    const metric = String(signal.metric ?? '').trim()
    if (!metric) return null
    const validationFloor =
      String(signal.validation_floor ?? signal.working_looks_like ?? '').trim()
    return {
      metric,
      validation_floor: validationFloor,
      ambitious_target: String(signal.ambitious_target ?? '').trim(),
      timeframe: String(signal.timeframe ?? '2 weeks'),
    }
  }
  const metrics = raw.success_metrics as unknown[] | undefined
  if (metrics?.length) {
    const m = metrics[0] as Record<string, unknown>
    const metric = String(m.metric ?? '').trim()
    if (!metric) return null
    return {
      metric,
      validation_floor: String(m.good_signal ?? ''),
      ambitious_target: '',
      timeframe: String(m.timeframe ?? '2 weeks'),
    }
  }
  return null
}

function parseGTMArtifact(ideaId: string, text: string): GTMArtifact | null {
  const clean = cleanModelJsonText(text)
  let parsed: unknown
  try {
    parsed = JSON.parse(clean)
  } catch {
    console.error('[executor] failed to parse GTM JSON for idea=%s. Raw:\n', ideaId, text)
    return null
  }

  const raw = parsed as Record<string, unknown>

  if (raw.artifact_type !== 'gtm_outreach_sequence') {
    console.error('[executor] wrong artifact_type in GTM response for idea=%s', ideaId)
    return null
  }

  const leveragePoint = parseLeveragePoint(raw)
  const minimumSequence = parseMinimumSequence(raw)
  const successSignal = parseSuccessSignal(raw)
  const channel = parseChannel(raw)
  const qualityThroughput = parseQualityThroughput(raw)
  const firstAction = String(raw.first_action ?? '').trim()

  if (!leveragePoint || !minimumSequence?.length || !successSignal || !firstAction) {
    console.error('[executor] missing required GTM fields for idea=%s', ideaId)
    return null
  }

  return {
    artifact_type: 'gtm_outreach_sequence',
    leverage_point: leveragePoint,
    channel,
    quality_throughput: qualityThroughput,
    minimum_sequence: minimumSequence,
    success_signal: successSignal,
    first_action: firstAction,
    graph_grounding: String(raw.graph_grounding ?? ''),
    external_grounding: String(raw.external_grounding ?? ''),
  }
}

function parseGenericArtifact(
  ideaId: string,
  text: string,
  classifiedType: NonGtmArtifactType
): GenericExecutionPlan | null {
  const clean = cleanModelJsonText(text)
  let parsed: unknown
  try {
    parsed = JSON.parse(clean)
  } catch {
    console.error('[executor] failed to parse generic JSON for idea=%s. Raw:\n', ideaId, text)
    return null
  }

  const raw = parsed as Record<string, unknown>

  if (raw.artifact_type === 'gtm_outreach_sequence') {
    console.error('[executor] generic parser received GTM artifact_type in JSON for idea=%s', ideaId)
    return null
  }

  const phases = raw.phases as unknown[] | undefined
  const firstAction = String(raw.first_action ?? '').trim()

  if (!phases?.length || !firstAction) {
    console.error('[executor] missing required generic fields for idea=%s', ideaId)
    return null
  }

  const fastTrackRaw = raw.fast_track
  const fast_track =
    fastTrackRaw == null || fastTrackRaw === ''
      ? null
      : String(fastTrackRaw).trim() || null

  return {
    artifact_type: classifiedType,
    fast_track,
    objective: String(raw.objective ?? ''),
    context: String(raw.context ?? ''),
    phases: phases.map((p) => {
      const phase = p as Record<string, unknown>
      const actions = phase.actions as unknown[] | undefined
      return {
        phase: Number(phase.phase ?? 0),
        label: String(phase.label ?? ''),
        duration: String(phase.duration ?? ''),
        actions: (actions ?? []).map((a) => {
          const action = a as Record<string, unknown>
          return {
            action: String(action.action ?? ''),
            why: String(action.why ?? ''),
            output: String(action.output ?? ''),
          }
        }),
        success_criteria: String(phase.success_criteria ?? ''),
      }
    }),
    primary_risk: String(raw.primary_risk ?? ''),
    risk_mitigation: String(raw.risk_mitigation ?? ''),
    first_action: firstAction,
    graph_grounding: String(raw.graph_grounding ?? ''),
    external_grounding: String(raw.external_grounding ?? ''),
  }
}

function parsePitchNarrative(ideaId: string, text: string): PitchNarrativeArtifact | null {
  const clean = cleanModelJsonText(text)
  try {
    const raw = JSON.parse(clean) as Record<string, unknown>
    if (!raw.elevator_pitch || !raw.problem || !raw.solution || !raw.ask) {
      console.error('[executor] pitch_narrative missing required fields idea=%s', ideaId)
      return null
    }
    return raw as unknown as PitchNarrativeArtifact
  } catch {
    console.error('[executor] pitch_narrative JSON parse failed idea=%s', ideaId)
    return null
  }
}

function parseCampaignBrief(ideaId: string, text: string): CampaignBriefArtifact | null {
  const clean = cleanModelJsonText(text)
  try {
    const raw = JSON.parse(clean) as Record<string, unknown>
    if (!raw.objective || !raw.audience || !raw.core_message || !raw.channels) {
      console.error('[executor] campaign_brief missing required fields idea=%s', ideaId)
      return null
    }
    return raw as unknown as CampaignBriefArtifact
  } catch {
    console.error('[executor] campaign_brief JSON parse failed idea=%s', ideaId)
    return null
  }
}

function parseProductRoadmap(ideaId: string, text: string): ProductRoadmapArtifact | null {
  const clean = cleanModelJsonText(text)
  try {
    const raw = JSON.parse(clean) as Record<string, unknown>
    if (!raw.north_star || !raw.now || !raw.next) {
      console.error('[executor] product_roadmap missing required fields idea=%s', ideaId)
      return null
    }
    return raw as unknown as ProductRoadmapArtifact
  } catch {
    console.error('[executor] product_roadmap JSON parse failed idea=%s', ideaId)
    return null
  }
}

function parseHiringBrief(ideaId: string, text: string): HiringBriefArtifact | null {
  const clean = cleanModelJsonText(text)
  try {
    const raw = JSON.parse(clean) as Record<string, unknown>
    if (!raw.role || !raw.success_profile || !raw.sourcing || !raw.evaluation) {
      console.error('[executor] hiring_brief missing required fields idea=%s', ideaId)
      return null
    }
    return raw as unknown as HiringBriefArtifact
  } catch {
    console.error('[executor] hiring_brief JSON parse failed idea=%s', ideaId)
    return null
  }
}

function parseExecutorArtifact(
  ideaId: string,
  text: string,
  artifactType: ArtifactType
): ExecutorArtifact | null {
  switch (artifactType) {
    case 'gtm_outreach_sequence':
      return parseGTMArtifact(ideaId, text)
    case 'pitch_narrative':
      return parsePitchNarrative(ideaId, text)
    case 'campaign_brief':
      return parseCampaignBrief(ideaId, text)
    case 'product_roadmap':
      return parseProductRoadmap(ideaId, text)
    case 'hiring_brief':
      return parseHiringBrief(ideaId, text)
    default:
      return parseGenericArtifact(ideaId, text, artifactType as NonGtmArtifactType)
  }
}

const EXECUTOR_USER_PROMPT_SUFFIX = `Generate the execution artifact.
Optimize for momentum, not completeness — minimum viable path to the first real action.
Validate channel before optimizing message copy. Do not assume DMs or email work for this audience without evidence.
Balance quality and throughput — name the time budget, validation batch size, and scale ceiling explicitly.
Every field must be specific — no placeholders except [NAME], [INSIGHT], [SPECIFIC_OBSERVATION] in message templates.
Ground every section in the thinker's graph context above.
If channel is unvalidated, first_action must be the channel validation test — not bulk message crafting.
Success signal must include both validation_floor (conservative go/no-go) and ambitious_target (if hooks are exceptional).`

async function callExecutorModel(
  ideaId: string,
  artifactType: ArtifactType,
  systemSegments: string[],
  ideaContent: string,
  externalContext: string,
  compactRetry: boolean
): Promise<{
  text: string
  truncated: boolean
  inputTokens?: number
  outputTokens?: number
}> {
  const segments = compactRetry
    ? [...systemSegments, EXECUTOR_COMPACT_RETRY]
    : systemSegments

  const msg = await completeWithCalculateTool(
    {
      model: MODEL_EXECUTOR,
      max_tokens: EXECUTOR_GENERATION_MAX_TOKENS,
      system: segments.map((text) => ({ type: 'text' as const, text })),
      messages: [
        {
          role: 'user',
          content: `Strategy to execute: "${ideaContent}"

EXTERNAL REFERENCES (Tier 3 — only if eligible):
${externalContext}

${EXECUTOR_USER_PROMPT_SUFFIX}
Follow EXECUTOR EVIDENCE TRIAGE. Ground the artifact in graph specifics first. Leave external_grounding empty if Tier 3 did not return material.`,
        },
      ],
    },
    'executor'
  )

  const text = msg.content.find((b) => b.type === 'text')?.text ?? '{}'
  const truncated = msg.stop_reason === 'max_tokens'
  const inputTokens = msg.usage?.input_tokens
  const outputTokens = msg.usage?.output_tokens

  console.log(
    '[executor] anthropic model=%s idea=%s artifact_type=%s stop_reason=%s output_chars=%d compact_retry=%s input_tokens=%s output_tokens=%s',
    MODEL_EXECUTOR,
    ideaId,
    artifactType,
    msg.stop_reason,
    text.length,
    compactRetry,
    inputTokens ?? 'n/a',
    outputTokens ?? 'n/a'
  )

  if (truncated) {
    console.warn('[executor] output truncated at max_tokens idea=%s', ideaId)
  }

  return { text, truncated, inputTokens, outputTokens }
}

async function generateExecutorArtifact(
  ideaId: string,
  artifactType: ArtifactType,
  systemSegments: string[],
  ideaContent: string,
  externalContext: string
): Promise<{
  artifact: ExecutorArtifact | null
  inputTokens?: number
  outputTokens?: number
}> {
  let { text, truncated, inputTokens, outputTokens } = await callExecutorModel(
    ideaId,
    artifactType,
    systemSegments,
    ideaContent,
    externalContext,
    false
  )
  let artifact = parseExecutorArtifact(ideaId, text, artifactType)

  const canCompactRetry = GENERIC_ARTIFACT_TYPES.has(artifactType)
  if (!artifact && canCompactRetry) {
    console.log('[executor] retrying with compact instructions idea=%s', ideaId)
    const retry = await callExecutorModel(
      ideaId,
      artifactType,
      systemSegments,
      ideaContent,
      externalContext,
      true
    )
    text = retry.text
    truncated = retry.truncated
    inputTokens = (inputTokens ?? 0) + (retry.inputTokens ?? 0)
    outputTokens = (outputTokens ?? 0) + (retry.outputTokens ?? 0)
    artifact = parseExecutorArtifact(ideaId, text, artifactType)
  }

  void truncated
  return { artifact, inputTokens, outputTokens }
}

// ---------------------------------------------------------------------------
// Artifact to markdown (for export)
// ---------------------------------------------------------------------------

export function artifactToMarkdown(output: ExecutorOutput): string {
  const artifact = output.artifact

  if (artifact.artifact_type === 'gtm_outreach_sequence') {
    const a = artifact as GTMArtifact
    const lines: string[] = [
      '# GTM Outreach Sequence',
      '',
      '## Channel',
      `**Status:** ${a.channel.status}`,
      `**Primary channel:** ${a.channel.primary_channel}`,
      '',
      a.channel.audience_channel_fit,
      '',
      '**Validation test:**',
      a.channel.validation_test,
      '',
    ]

    if (a.channel.alternatives.length > 0) {
      lines.push('**Alternatives:**')
      for (const alt of a.channel.alternatives) {
        lines.push(`- ${alt.channel}: ${alt.fit}`)
      }
      lines.push('')
    }

    lines.push(
      `## ${a.leverage_point.label}`,
      a.leverage_point.what_it_is,
      '',
      '**Strong example:**',
      `> ${a.leverage_point.strong_example}`,
      '',
      '**Weak example (avoid this):**',
      `> ${a.leverage_point.weak_example}`,
      '',
      '**Quality bar:**',
      a.leverage_point.quality_bar,
      '',
      '**How to generate it:**',
      a.leverage_point.how_to_generate,
      '',
      '## Quality vs Throughput',
      `**Craft approach:** ${a.quality_throughput.craft_approach}`,
      `**Time budget:** ${a.quality_throughput.time_budget}`,
      `**Scale ceiling:** ${a.quality_throughput.scale_ceiling}`,
      `**When to shift:** ${a.quality_throughput.when_to_shift}`,
      `**Scale path:** ${a.quality_throughput.scale_path}`,
      '',
      '## Minimum Viable Sequence',
    )

    for (const step of a.minimum_sequence) {
      lines.push(`### Step ${step.step} — ${step.label}`)
      lines.push(step.action)
      if (step.message_template) {
        lines.push('')
        lines.push('**Message:**')
        lines.push('```')
        lines.push(step.message_template)
        lines.push('```')
      }
      lines.push('')
    }

    lines.push('## Success Signal')
    lines.push(`**${a.success_signal.metric}** (${a.success_signal.timeframe})`)
    lines.push(`Validation floor: ${a.success_signal.validation_floor}`)
    if (a.success_signal.ambitious_target) {
      lines.push(`Ambitious target: ${a.success_signal.ambitious_target}`)
    }
    lines.push('')
    lines.push('## First Action — Do This Today')
    lines.push(a.first_action)
    lines.push('')
    lines.push('---')
    lines.push(`*Grounded in your thinking: ${a.graph_grounding}*`)

    return lines.join('\n')
  }

  if (artifact.artifact_type === 'pitch_narrative') {
    const a = artifact as PitchNarrativeArtifact
    return [
      '# Pitch Narrative',
      '',
      a.elevator_pitch,
      '',
      '## Problem',
      `**Statement:** ${a.problem.statement}`,
      `**Who feels it:** ${a.problem.who_feels_it}`,
      `**Why now:** ${a.problem.why_now}`,
      `**Evidence:** ${a.problem.evidence}`,
      '',
      '## Solution',
      `**What it does:** ${a.solution.what_it_does}`,
      `**Key insight:** ${a.solution.key_insight}`,
      `**Differentiation:** ${a.solution.differentiation}`,
      '',
      '## Traction',
      `**Strongest signal:** ${a.traction.strongest_signal}`,
      `**Metric:** ${a.traction.metric}`,
      `**Context:** ${a.traction.context}`,
      '',
      '## Ask',
      `**What:** ${a.ask.what}`,
      ...(a.ask.amount ? [`**Amount:** ${a.ask.amount}`] : []),
      `**Use of funds:** ${a.ask.use_of_funds}`,
      `**Milestone:** ${a.ask.milestone}`,
      '',
      '## Narrative Arc',
      `> ${a.narrative_arc}`,
      '',
      '## First Action — Do This Today',
      a.first_action,
      '',
      '---',
      `*Grounded in your thinking: ${a.graph_grounding}*`,
    ].join('\n')
  }

  if (artifact.artifact_type === 'campaign_brief') {
    const a = artifact as CampaignBriefArtifact
    const lines: string[] = [
      '# Campaign Brief',
      '',
      '## Objective',
      `**Goal:** ${a.objective.goal}`,
      `**Metric:** ${a.objective.metric}`,
      `**Target:** ${a.objective.target}`,
      `**Timeframe:** ${a.objective.timeframe}`,
      '',
      '## Audience',
      `**Primary:** ${a.audience.primary}`,
      `**Insight:** ${a.audience.insight}`,
      `**Where to reach:** ${a.audience.where_to_reach}`,
      `**Message that moves them:** ${a.audience.message_that_moves_them}`,
      '',
      '## Core Message',
      `**Headline:** ${a.core_message.headline}`,
      `**Proof point:** ${a.core_message.proof_point}`,
      `**Call to action:** ${a.core_message.call_to_action}`,
      '',
      '## Channels',
    ]
    for (const ch of a.channels) {
      lines.push(`### ${ch.channel}`)
      lines.push(`**Why:** ${ch.why}`)
      lines.push(`**Format:** ${ch.format}`)
      lines.push(`**Budget:** ${ch.budget_allocation}`)
      lines.push('')
    }
    lines.push(
      '## Creative Brief',
      `**Tone:** ${a.creative_brief.tone}`,
      `**What to avoid:** ${a.creative_brief.what_to_avoid}`,
      `**Reference point:** ${a.creative_brief.reference_point}`,
      '',
      '## Success Metrics',
    )
    for (const m of a.success_metrics) {
      lines.push(`- ${m.metric}: baseline ${m.baseline} → target ${m.target}`)
    }
    lines.push(
      '',
      '## First Action — Do This Today',
      a.first_action,
      '',
      '---',
      `*Grounded in your thinking: ${a.graph_grounding}*`,
    )
    return lines.join('\n')
  }

  if (artifact.artifact_type === 'product_roadmap') {
    const a = artifact as ProductRoadmapArtifact
    const lines: string[] = [
      '# Product Roadmap',
      '',
      '## North Star',
      `**Outcome:** ${a.north_star.outcome}`,
      `**Metric:** ${a.north_star.metric}`,
      `**Baseline → Target:** ${a.north_star.current_baseline} → ${a.north_star.target}`,
      '',
      `## Now — ${a.now.label} (${a.now.duration})`,
      `**Focus:** ${a.now.focus}`,
      '',
    ]
    for (const f of a.now.features) {
      lines.push(`### ${f.feature}`)
      lines.push(`**Why now:** ${f.why_now}`)
      lines.push(`**Success signal:** ${f.success_signal}`)
      lines.push('')
    }
    lines.push(`**Gate:** ${a.now.gate}`, '')
    lines.push(`## Next — ${a.next.label} (${a.next.duration})`, `**Focus:** ${a.next.focus}`, '')
    for (const f of a.next.features) {
      lines.push(`### ${f.feature}`)
      lines.push(`**Depends on:** ${f.depends_on}`)
      lines.push(`**Success signal:** ${f.success_signal}`)
      lines.push('')
    }
    lines.push(
      `**Gate:** ${a.next.gate}`,
      '',
      `## Later — ${a.later.label}`,
      `**Unlock condition:** ${a.later.unlock_condition}`,
    )
    for (const item of a.later.items) {
      lines.push(`- ${item}`)
    }
    lines.push(
      '',
      '## Sequencing Rationale',
      a.sequencing_rationale,
      '',
      `**Biggest sequencing risk:** ${a.biggest_sequencing_risk}`,
      '',
      '## First Action — Do This Today',
      a.first_action,
      '',
      '---',
      `*Grounded in your thinking: ${a.graph_grounding}*`,
    )
    return lines.join('\n')
  }

  if (artifact.artifact_type === 'hiring_brief') {
    const a = artifact as HiringBriefArtifact
    const lines: string[] = [
      '# Hiring Brief',
      '',
      '## Role',
      `**Title:** ${a.role.title}`,
      `**Why now:** ${a.role.why_now}`,
      `**Reports to:** ${a.role.reports_to}`,
      `**Scope:** ${a.role.scope}`,
      '',
      '## Success Profile',
      `**What great looks like:** ${a.success_profile.what_great_looks_like}`,
      '',
      '**Must haves:**',
    ]
    for (const m of a.success_profile.must_haves) lines.push(`- ${m}`)
    lines.push('', '**Nice to haves:**')
    for (const m of a.success_profile.nice_to_haves) lines.push(`- ${m}`)
    lines.push('', '**Red flags:**')
    for (const m of a.success_profile.red_flags) lines.push(`- ${m}`)
    lines.push(
      '',
      '## Sourcing',
      `**Where to find them:** ${a.sourcing.where_to_find_them}`,
      `**Referral ask:** ${a.sourcing.referral_ask}`,
      `**Outreach hook:** ${a.sourcing.outreach_hook}`,
      '',
      '## Evaluation',
      `**Screen:** ${a.evaluation.screen}`,
      `**Work sample:** ${a.evaluation.work_sample}`,
      `**Final signal:** ${a.evaluation.final_signal}`,
      '',
      '## Compensation',
      `**Range:** ${a.compensation.range}`,
      ...(a.compensation.equity ? [`**Equity:** ${a.compensation.equity}`] : []),
      `**Rationale:** ${a.compensation.rationale}`,
      '',
      '## First Action — Do This Today',
      a.first_action,
      '',
      '---',
      `*Grounded in your thinking: ${a.graph_grounding}*`,
    )
    return lines.join('\n')
  }

  const a = artifact as GenericExecutionPlan
  const lines: string[] = [
    '# Execution Plan',
    '',
    `**Objective:** ${a.objective}`,
    '',
    `**Context:** ${a.context}`,
    '',
  ]

  if (a.fast_track) {
    lines.push('## Fast Track — 20 minutes')
    lines.push(a.fast_track)
    lines.push('')
  }

  for (const phase of a.phases) {
    lines.push(`## Phase ${phase.phase} — ${phase.label} (${phase.duration})`)
    lines.push('')
    for (const action of phase.actions) {
      lines.push(`### ${action.action}`)
      lines.push(`**Why:** ${action.why}`)
      lines.push(`**Output:** ${action.output}`)
      lines.push('')
    }
    lines.push(`**Done when:** ${phase.success_criteria}`)
    lines.push('')
  }

  lines.push(`**Primary risk:** ${a.primary_risk}`)
  lines.push(`**Mitigation:** ${a.risk_mitigation}`)
  lines.push('')
  lines.push('## First Action — Do This Today')
  lines.push(a.first_action)
  lines.push('')
  lines.push('---')
  lines.push(`*Grounded in your thinking: ${a.graph_grounding}*`)

  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// Main runner
// ---------------------------------------------------------------------------

export async function runExecutor(
  userId: string,
  ideaId: string,
  activePersonaOrOptions?: string | OutputAgentRunOptions,
  maybeOptions?: OutputAgentRunOptions
): Promise<{
  executed: boolean
  output?: ExecutorOutput
  generationMs?: number
  inputTokens?: number
  outputTokens?: number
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
  if (!target) return { executed: false }
  ideaId = target.ideaId

  if (persist) {
    await markAgentRunning(supabase, ideaId, 'executor')
  }
  const ideaContent = target.rawContent
  const childContextBlock = target.childContextBlock

  try {
  const thinkerCtxQuick = await fetchThinkerContext(supabase, userId)
  const personaArray = Array.isArray(thinkerCtxQuick.thinkerProfile.persona)
    ? thinkerCtxQuick.thinkerProfile.persona
    : thinkerCtxQuick.thinkerProfile.persona
      ? [thinkerCtxQuick.thinkerProfile.persona]
      : []
  const primaryDomain = thinkerCtxQuick.thinkerProfile.primary_domain ?? null

  const artifactType = await classifyArtifact(ideaContent, personaArray, primaryDomain)

  console.log('[executor] classified artifact_type=%s for idea=%s', artifactType, ideaId)

  const [graphContext, ideaMeta] = await Promise.all([
    retrieveGraphContext(supabase, userId, ideaId),
    supabase.from('ideas').select('themes').eq('id', ideaId).maybeSingle(),
  ])

  const { domain_frame: domainFrame, audience_level: audienceLevel } =
    thinkerCtxQuick.thinkerProfile
  const forceTier3 = shouldForceTier3(ideaContent, options)
  const tier3Eligible = forceTier3 || isExecutorTier3Eligible(ideaContent)
  const tier3Resolved = tier3Eligible
    ? await resolveTier3ExternalMaterial(ideaContent, () =>
        fetchExecutorTier3ExternalData(ideaContent, artifactType)
      )
    : { text: null, financeChecklist: null }
  const tier3Material = tier3Resolved.text

  const tierPlan = buildExecutorTierPlan(graphContext, ideaContent, domainFrame, {
    attempted: tier3Eligible,
    hasMaterial: tier3Material != null,
  })
  const tierTriageBlock = buildExecutorTierTriageInstructions(tierPlan)
  const tier1StatusBlock = buildExecutorTier1StatusBlock(graphContext, ideaContent)

  const themes = Array.isArray(ideaMeta.data?.themes)
    ? (ideaMeta.data.themes as string[]).filter((t) => typeof t === 'string' && t.trim())
    : []

  const { cognitiveMap, linguisticProfile, thinkerProfile, thoughtEvolution, preferredLanguage, threadContinuityInjection, worldClockInjection } =
    thinkerCtxQuick

  const compositionLens = buildCompositionLens({
    domainFrame,
    audienceLevel,
    taskRole: 'executor',
    themes,
  })

  const domainCtx = await prepareAgentDomainContext({
    supabase,
    ideaId,
    captureContent: ideaContent,
    pipelineAgent: 'executor',
    thinkerProfile,
    graphContext,
    themes,
    supplementalContent: tier3Material,
    financeChecklist: tier3Resolved.financeChecklist,
  })

  const financeWatchlist = domainCtx.capabilityModuleIds.includes('finance')
    ? buildFinanceExecutorWatchlistBlock(domainCtx.financeLivePack ?? null)
    : null

  const externalBlock =
    tier3Eligible && tier3Material
      ? tier3Material
      : tier3Eligible
        ? 'Tier 3 search attempted but returned no usable material — do not invent benchmarks from memory.'
        : 'Tier 3 not invoked — ground the artifact in graph specifics only.'

  const SYSTEM_PROMPT_MAP: Record<ArtifactType, string> = {
    gtm_outreach_sequence: GTM_SYSTEM_PROMPT,
    pitch_narrative: PITCH_NARRATIVE_SYSTEM_PROMPT,
    campaign_brief: CAMPAIGN_BRIEF_SYSTEM_PROMPT,
    product_roadmap: PRODUCT_ROADMAP_SYSTEM_PROMPT,
    hiring_brief: HIRING_BRIEF_SYSTEM_PROMPT,
    research_plan: GENERIC_EXECUTION_SYSTEM_PROMPT,
    study_plan: GENERIC_EXECUTION_SYSTEM_PROMPT,
    generic_execution_plan: GENERIC_EXECUTION_SYSTEM_PROMPT,
  }
  const systemPrompt = SYSTEM_PROMPT_MAP[artifactType]

  const systemSegments = [
    worldClockInjection,
    systemPrompt,
    domainCtx.expertiseBlock,
    financeWatchlist,
    tierTriageBlock,
    tier1StatusBlock,
    compositionLens,
    formatThinkerProfileForAgent(thinkerProfile),
    formatGraphContextForAgent(graphContext, {
      narrativeConnectionFloor: GRAPH_NARRATIVE_CONNECTION_FLOOR,
      agent: 'executor',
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
    AGENT_CRITICAL_CONSTRAINTS,
  ].filter((s): s is string => s != null && s.length > 0)

  const tGen0 = performance.now()
  const generated = await generateExecutorArtifact(
    ideaId,
    artifactType,
    systemSegments,
    ideaContent,
    externalBlock
  )
  const artifact = generated.artifact
  const generationMs = Math.round(performance.now() - tGen0)

  console.log(
    '[executor] generation_ms=%d idea=%s artifact_type=%s',
    generationMs,
    ideaId,
    artifactType
  )

  if (!artifact) {
    console.error('[executor] artifact parsing failed for idea=%s', ideaId)
    if (persist) {
      await markAgentFailed(supabase, ideaId, 'executor')
    }
    return { executed: false, generationMs }
  }

  const externalUsed = Boolean(tierPlan.tier3_has_material)
  const output: ExecutorOutput = {
    artifact_type: artifactType,
    artifact,
    graph_references: [],
    external_sources_used: externalUsed,
    tiers_used: [
      1,
      2,
      ...(tierPlan.tier3_has_material ? [3] : []),
      ...(tierPlan.tier4_available && !tierPlan.tier1_has_history ? [4] : []),
    ],
    evidence_basis: tierPlan.tier3_has_material
      ? 'Tiers 1–3 — graph specifics grounded the artifact; external facts used where retrieved.'
      : tierPlan.tier3_eligible
        ? 'Tiers 1–2 — Tier 3 eligible but retrieval thin; artifact grounded in graph only.'
        : 'Tiers 1–2 — artifact grounded in graph specifics; no external fact hinge.',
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
      gateRunId: financeGate.gateRunId, userId, ideaId, agent: 'executor',
      resultOk: financeGate.ok, violations: financeGate.violations,
      pack: domainCtx.financeLivePack, policyVersion: financeGate.policyVersion,
      deploymentSha: financeGate.deploymentSha,
    })
  }
  if (!financeGate.ok) {
    console.warn(
      '[executor] finance_output_gate fail idea=%s codes=%s',
      ideaId,
      financeGate.violations.map((v) => v.code).join(',')
    )
    rewriteFinanceObjectNarrativesInPlace(output, {
      message: ideaContent,
      pack: domainCtx.financeLivePack,
    })
    output.evidence_basis = rewriteFinanceNarrative(output.evidence_basis ?? '', {
      message: ideaContent,
      pack: domainCtx.financeLivePack,
      correctionFooter: financeGate.correctionFooter,
    })
  }

  if (!persist) {
    console.log(
      '[executor] generated without persist idea=%s artifact_type=%s generation_ms=%d input_tokens=%s output_tokens=%s',
      ideaId,
      artifactType,
      generationMs,
      generated.inputTokens ?? 'n/a',
      generated.outputTokens ?? 'n/a'
    )
    return {
      executed: true,
      output,
      generationMs,
      inputTokens: generated.inputTokens,
      outputTokens: generated.outputTokens,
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

  const { error: insertError } = await supabase.from('idea_progressions').insert({
    user_id: userId,
    idea_id: ideaId,
    step_number: nextStep,
    agent_type: 'executor',
    input_context: {
      idea_content: ideaContent,
      artifact_type: artifactType,
      graph_metrics: graphContext.metrics,
      external_used: externalUsed,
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
    console.error('[executor] insert failed for idea=%s: %s', ideaId, insertError.message)
    await markAgentFailed(supabase, ideaId, 'executor')
    return { executed: false }
  }

  await markAgentCompleted(supabase, ideaId, 'executor')

  await supabase.from('notifications').insert({
    user_id: userId,
    idea_id: ideaId,
    type: 'new_development',
    message: `${firstName}, execution plan ready for "${ideaContent.slice(0, 40)}..."`,
  })

  console.log(
    '[executor] completed idea=%s artifact_type=%s tiers=%s tier3=%s duration_ms=%d',
    ideaId,
    artifactType,
    output.tiers_used?.join(',') ?? '?',
    tier3Eligible,
    Math.round(performance.now() - t0)
  )

  return { executed: true }
  } catch (err) {
    console.error('[executor] run failed:', err)
    if (persist) {
      await markAgentFailed(supabase, ideaId, 'executor')
    }
    return { executed: false }
  }
}
