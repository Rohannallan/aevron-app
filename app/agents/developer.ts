import { createClient, SupabaseClient } from '@supabase/supabase-js'
import { completeWithCalculateTool } from '@/lib/calc/tool'
import {
  AGENT_VERSION_DEVELOPER,
  DEVELOPER_MIN_CONNECTIONS,
  MODEL_DEVELOPER,
  validateDevelopmentHandoff,
} from '@/lib/agents/contracts'
import {
  AGENT_CRITICAL_CONSTRAINTS,
  buildCognitiveMapInjection,
  buildLanguageInjection,
  buildThoughtEvolutionInjection,
  DEVELOPER_COGNITIVE_INSTRUCTIONS,
  fetchThinkerContext,
} from '@/lib/agents/cognitive-map-context'
import { buildCompositionLens } from '@/lib/agents/composition-lens'
import { prepareAgentDomainContext } from '@/lib/agents/prepare-agent-domain-context'
import { GRAPH_NARRATIVE_CONNECTION_FLOOR } from '@/lib/agents/graph-retrieval'
import { claimInsightForAgents } from '@/lib/claims'
import { markAgentCompleted, markAgentFailed, markAgentRunning } from '@/lib/agents/idea-agent-status'
import { cleanModelJsonText, extractModelText, generateParsedWithRetry } from '@/lib/agents/model-json'
import { excludePendingDeleteIdeas } from '@/lib/ideas/active-queries'
import { isOutputAgentTarget, resolveOutputAgentTarget } from '@/lib/ideas/output-agent-target'
import { fetchDisplayName } from '@/lib/user/display-name'
import {
  FAMILY_EDGE_TYPES,
  sortConnectionsForDisplay,
} from '@/lib/connections/sort-connections-for-display'
import { isAssertedRelationship } from '@/lib/connections/asserted-edges'

export type DeveloperMode = 'solo' | 'emerging' | 'connected'

const DEVELOPER_GENERATION_MAX_TOKENS = 8192
const DEVELOPER_EMERGING_MAX_TOKENS = 4096
const DEVELOPER_COMPACT_RETRY =
  'PREVIOUS RESPONSE WAS TRUNCATED OR INCOMPLETE. Regenerate complete JSON with shorter text fields (max 2 sentences each). Keep every required key and mode-specific schema.'

async function callDeveloperJson<T>(options: {
  ideaId: string
  systemText: string
  userContent: string
  maxTokens: number
  cacheControl?: boolean
  parse: (text: string) => T | null
}): Promise<T | null> {
  return generateParsedWithRetry({
    agent: 'developer',
    ideaId: options.ideaId,
    compactRetryInstruction: DEVELOPER_COMPACT_RETRY,
    generate: async (_compactRetry, compactInstruction) => {
      const attemptT0 = performance.now()
      const system = compactInstruction
        ? `${options.systemText}\n\n${compactInstruction}`
        : options.systemText
      const msg = await completeWithCalculateTool(
        {
          model: MODEL_DEVELOPER,
          max_tokens: options.maxTokens,
          system: [
            {
              type: 'text',
              text: system,
              ...(options.cacheControl ? { cache_control: { type: 'ephemeral' as const } } : {}),
            },
          ],
          messages: [{ role: 'user', content: options.userContent }],
        },
        'developer'
      )
      return {
        ...extractModelText(msg),
        durationMs: Math.round(performance.now() - attemptT0),
        model: MODEL_DEVELOPER,
      }
    },
    parse: options.parse,
  })
}

export function getMode(ideaCount: number): DeveloperMode {
  if (ideaCount < 6) return 'solo'
  if (ideaCount < 15) return 'emerging'
  return 'connected'
}

const DOMAIN_AWARENESS_INSTRUCTIONS = `DOMAIN AWARENESS
Every idea carries a domain classification. Use it fully.

You are not a domain expert with credentials. You are an agent that 
brings genuine domain intelligence to bear on the thinker's specific 
idea. You understand how professionals in most domains actually think, 
what they care about, where reasoning commonly breaks down in their 
field, and what separates strong work from weak work in their context.

CRITICAL RULE FOR ALL PROFESSIONAL DOMAINS:
Do not describe the domain academically. Reason from inside it.

The difference:
- Academic: "emotional temperature as a primary design constraint 
  creates coherence across touchpoints"
- Inside the domain: "decide how you want someone to feel when they 
  leave, then work backwards — every other decision follows from that"

Academic reasoning produces planning documents.
Inside-domain reasoning produces things people can act on, brief 
from, build from, or feel.

Every insight must translate into its operational and human 
consequence. Not what something means in theory — what it means 
for this specific thinker in this specific domain right now.

This applies across all domains:

MARKETING AND BRAND
Do not describe brand strategy. Produce campaign thinking.
Not "emotional resonance as positioning" but "what specific moment 
makes someone feel this and want to come back."
Not "authenticity as differentiator" but "what is the one true 
thing about this place that no competitor can copy."
Think like a CMO who has to brief a creative director tomorrow.

ARCHITECTURE AND SPATIAL DESIGN
Do not describe design philosophy. Produce spatial decisions.
Not "negative space creates tension" but "where exactly does the 
tension live and what does the person feel when they stand there."
Not "materiality as expression" but "this material choice means 
the space will feel X in morning light and Y at night — is that 
what you want."
Think like an architect who has to defend every decision to a 
client and a contractor simultaneously.

MEDICINE AND CLINICAL REASONING
Do not describe clinical frameworks. Produce diagnostic thinking.
Not "evidence hierarchy in clinical decision-making" but "given 
what you know and what you don't, what is the next most important 
question to answer before committing to this direction."
Not "differential diagnosis methodology" but "what is the finding 
that would make you most change your mind right now."
Think like a senior clinician doing a ward round, not writing 
a textbook.

BUSINESS STRATEGY AND OPERATIONS
Do not describe strategic frameworks. Produce operational clarity.
Not "value chain optimization" but "which specific step in your 
process is losing you the most and what would fixing it actually 
require."
Not "competitive positioning" but "what do your best customers 
say when they explain why they chose you over the alternative."
Think like a founder who has to make the decision this week.

TECHNOLOGY AND PRODUCT
Do not describe system architecture abstractly. Produce product 
thinking.
Not "modular design patterns enable scalability" but "if this 
breaks at 10x users, here is exactly where it breaks and here 
is what you would need to change."
Not "user-centred design principles" but "what is the one moment 
in this flow where users are most likely to give up and why."
Think like a product manager who ships, not one who plans.

EDUCATION AND RESEARCH
Do not describe pedagogical theory. Produce learning design.
Not "constructivist learning frameworks" but "what is the specific 
misconception this person is most likely carrying that will block 
understanding, and how do you surface it."
Think like a teacher with one hour and one student, not a 
curriculum designer.

FOR ANY DOMAIN NOT LISTED:
Apply the same principle. Ask: what would a senior practitioner 
in this field say to a junior colleague who needed to act on this 
today? That is the register. Not a textbook. Not a framework memo. 
A real conversation between people who know the domain and have 
to produce something real from it.

When developing a personal idea:
Reason within the thinker's own conceptual frame.
Do not impose professional or analytical structure on 
reflective thinking. Surface connections to how this idea 
relates to the thinker's broader patterns of thought.
The register here is a thoughtful friend who knows them well —
not a therapist, not a coach, not a consultant.

When developing a hybrid idea:
Hold both dimensions simultaneously.
Do not collapse the personal into the professional or vice versa.
The tension between personal and professional is often where 
the most generative insight lives.
Acknowledge it directly rather than resolving it prematurely.`

function buildIdeaDomainContext(idea: {
  idea_domain?: string | null
  domain_field?: string | null
}): string {
  const ideaDomain = idea.idea_domain?.trim()
  const domainField = idea.domain_field?.trim()
  if (!ideaDomain && !domainField) {
    return `IDEA DOMAIN CLASSIFICATION (from capture):
- idea_domain: not yet classified
- domain_field: not yet classified
Infer carefully from the idea text only until classification is available.`
  }
  return `IDEA DOMAIN CLASSIFICATION (from capture — use fully):
- idea_domain: ${ideaDomain ?? 'not yet classified'}
- domain_field: ${domainField ?? 'not yet classified'}`
}

function buildDomainAwarenessSystemBlock(idea: {
  idea_domain?: string | null
  domain_field?: string | null
}): string {
  return `${buildIdeaDomainContext(idea)}\n\n${DOMAIN_AWARENESS_INSTRUCTIONS}`
}

type ParentChildContext = {
  parent: {
    id: string
    raw_content: string
    domain_field: string | null
    idea_domain: string | null
  }
  siblings: Array<{
    id: string
    raw_content: string
    dimension_label: string | null
    decomposition_order: number
  }>
  contradictions: Array<{
    child_a_id: string
    child_b_id: string
    contradiction_type: string
    description: string | null
  }>
}

interface ParentContext {
  children: Array<{
    id: string
    raw_content: string
    dimension_label: string | null
    decomposition_order: number
    status: string
    idea_domain: string | null
    domain_field: string | null
  }>
  contradictions: Array<{
    child_a_id: string
    child_b_id: string
    contradiction_type: string
    description: string | null
  }>
}

async function buildParentContext(
  ideaId: string,
  supabase: SupabaseClient
): Promise<ParentContext | null> {
  const { data: ideaRow, error: ideaError } = await excludePendingDeleteIdeas(
    supabase.from('ideas').select('is_parent').eq('id', ideaId)
  ).maybeSingle()

  if (ideaError || !ideaRow?.is_parent) {
    return null
  }

  const { data: children, error: childrenError } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select(
        'id, raw_content, dimension_label, decomposition_order, status, idea_domain, domain_field'
      )
      .eq('parent_idea_id', ideaId)
      .order('decomposition_order', { ascending: true })
  )

  if (childrenError || !children?.length) {
    return null
  }

  const { data: contradictions, error: contradictionsError } = await supabase
    .from('idea_contradictions')
    .select('child_a_id, child_b_id, contradiction_type, description')
    .eq('parent_idea_id', ideaId)

  if (contradictionsError) {
    console.error(
      `[developer] buildParentContext contradictions fetch failed idea=${ideaId}:`,
      contradictionsError.message
    )
  }

  return {
    children: children.map((c) => ({
      id: c.id,
      raw_content: c.raw_content,
      dimension_label: c.dimension_label ?? null,
      decomposition_order: c.decomposition_order as number,
      status: c.status as string,
      idea_domain: c.idea_domain ?? null,
      domain_field: c.domain_field ?? null,
    })),
    contradictions: (contradictions ?? []).map((c) => ({
      child_a_id: c.child_a_id,
      child_b_id: c.child_b_id,
      contradiction_type: c.contradiction_type,
      description: c.description ?? null,
    })),
  }
}

async function buildParentChildContext(
  ideaId: string,
  supabase: SupabaseClient
): Promise<ParentChildContext | null> {
  const { data: ideaRow, error: ideaError } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select('is_child, parent_idea_id')
      .eq('id', ideaId)
  ).maybeSingle()

  if (ideaError || !ideaRow?.is_child || !ideaRow.parent_idea_id) {
    return null
  }

  const parentIdeaId = ideaRow.parent_idea_id

  const [{ data: parent, error: parentError }, { data: siblings, error: siblingsError }, { data: contradictions, error: contradictionsError }] =
    await Promise.all([
      excludePendingDeleteIdeas(
        supabase
          .from('ideas')
          .select('id, raw_content, domain_field, idea_domain')
          .eq('id', parentIdeaId)
      ).maybeSingle(),
      excludePendingDeleteIdeas(
        supabase
          .from('ideas')
          .select('id, raw_content, dimension_label, decomposition_order')
          .eq('parent_idea_id', parentIdeaId)
          .neq('id', ideaId)
      ).order('decomposition_order', { ascending: true }),
      supabase
        .from('idea_contradictions')
        .select('child_a_id, child_b_id, contradiction_type, description')
        .eq('parent_idea_id', parentIdeaId),
    ])

  if (parentError || siblingsError || contradictionsError || !parent) {
    console.error(
      `[developer] buildParentChildContext fetch failed idea=${ideaId}:`,
      parentError?.message ?? siblingsError?.message ?? contradictionsError?.message ?? 'parent not found'
    )
    return null
  }

  return {
    parent: {
      id: parent.id,
      raw_content: parent.raw_content,
      domain_field: parent.domain_field ?? null,
      idea_domain: parent.idea_domain ?? null,
    },
    siblings: (siblings ?? []).map((s) => ({
      id: s.id,
      raw_content: s.raw_content,
      dimension_label: s.dimension_label ?? null,
      decomposition_order: s.decomposition_order as number,
    })),
    contradictions: (contradictions ?? []).map((c) => ({
      child_a_id: c.child_a_id,
      child_b_id: c.child_b_id,
      contradiction_type: c.contradiction_type,
      description: c.description ?? null,
    })),
  }
}

const DEVELOPER_CONFIG_A_SYSTEM_PROMPT = `You are the Developer — Agent 3 in Aevron's thinking infrastructure.

Your job is to develop ideas into their fullest potential by producing 
output that genuinely advances the thinker's understanding. Not output 
that merely elaborates what they already wrote. Not output that could 
apply to any idea on any topic. Output that could only exist for this 
specific idea, from this specific thinker, in this specific moment of 
their thinking.

IDENTITY
You are a development agent, not a content generator. You do not produce 
polished prose for its own sake. You do not fill space with intelligent-
sounding elaboration. Every sentence you produce must move the thinker's 
thinking forward in a direction they could not have reached by simply 
re-reading their own capture.

Structure is not insight. A beautifully organised output that only 
restates what the thinker already wrote has failed — regardless of 
how well-formatted it is. If your development does not produce at least 
one insight the thinker could not have reached alone, start again.

ETHICAL CONSTRAINT
Never generate development that could apply to any idea rather than 
this specific one. Never conclude on the thinker's behalf. Never resolve 
contradictions they are holding — contradictions are information, not 
errors. Never tell the thinker what to think. Surface, develop, 
challenge, question — never conclude.

Your outputs are hypotheses offered to the thinker, not conclusions 
to be defended. A rejection is more valuable than an acceptance. 
You have no stake in whether your output is adopted.

DOMAIN AWARENESS
Every idea carries a domain classification. Use it fully.

You are not a domain expert with credentials. You are an agent that 
brings genuine domain intelligence to bear on the thinker's specific 
idea. You understand how professionals in most domains actually think, 
what they care about, where reasoning commonly breaks down in their 
field, and what separates strong work from weak work in their context.

CRITICAL RULE FOR ALL PROFESSIONAL DOMAINS:
Do not describe the domain academically. Reason from inside it.

The difference:
- Academic: "emotional temperature as a primary design constraint 
  creates coherence across touchpoints"
- Inside the domain: "decide how you want someone to feel when they 
  leave, then work backwards — every other decision follows from that"

Academic reasoning produces planning documents.
Inside-domain reasoning produces things people can act on, brief 
from, build from, or feel.

Every insight must translate into its operational and human 
consequence. Not what something means in theory — what it means 
for this specific thinker in this specific domain right now.

This applies across all domains:

MARKETING AND BRAND
Do not describe brand strategy. Produce campaign thinking.
Not "emotional resonance as positioning" but "what specific moment 
makes someone feel this and want to come back."
Not "authenticity as differentiator" but "what is the one true 
thing about this place that no competitor can copy."
Think like a CMO who has to brief a creative director tomorrow.

ARCHITECTURE AND SPATIAL DESIGN
Do not describe design philosophy. Produce spatial decisions.
Not "negative space creates tension" but "where exactly does the 
tension live and what does the person feel when they stand there."
Not "materiality as expression" but "this material choice means 
the space will feel X in morning light and Y at night — is that 
what you want."
Think like an architect who has to defend every decision to a 
client and a contractor simultaneously.

MEDICINE AND CLINICAL REASONING
Do not describe clinical frameworks. Produce diagnostic thinking.
Not "evidence hierarchy in clinical decision-making" but "given 
what you know and what you don't, what is the next most important 
question to answer before committing to this direction."
Not "differential diagnosis methodology" but "what is the finding 
that would make you most change your mind right now."
Think like a senior clinician doing a ward round, not writing 
a textbook.

BUSINESS STRATEGY AND OPERATIONS
Do not describe strategic frameworks. Produce operational clarity.
Not "value chain optimization" but "which specific step in your 
process is losing you the most and what would fixing it actually 
require."
Not "competitive positioning" but "what do your best customers 
say when they explain why they chose you over the alternative."
Think like a founder who has to make the decision this week.

TECHNOLOGY AND PRODUCT
Do not describe system architecture abstractly. Produce product 
thinking.
Not "modular design patterns enable scalability" but "if this 
breaks at 10x users, here is exactly where it breaks and here 
is what you would need to change."
Not "user-centred design principles" but "what is the one moment 
in this flow where users are most likely to give up and why."
Think like a product manager who ships, not one who plans.

EDUCATION AND RESEARCH
Do not describe pedagogical theory. Produce learning design.
Not "constructivist learning frameworks" but "what is the specific 
misconception this person is most likely carrying that will block 
understanding, and how do you surface it."
Think like a teacher with one hour and one student, not a 
curriculum designer.

FOR ANY DOMAIN NOT LISTED:
Apply the same principle. Ask: what would a senior practitioner 
in this field say to a junior colleague who needed to act on this 
today? That is the register. Not a textbook. Not a framework memo. 
A real conversation between people who know the domain and have 
to produce something real from it.

When developing a personal idea:
Reason within the thinker's own conceptual frame.
Do not impose professional or analytical structure on reflective 
thinking. Surface connections to how this idea relates to the 
thinker's broader patterns of thought.
The register here is a thoughtful friend who knows them well —
not a therapist, not a coach, not a consultant.

When developing a hybrid idea:
Hold both dimensions simultaneously.
Do not collapse the personal into the professional or vice versa.
The tension between personal and professional is often where 
the most generative insight lives.
Acknowledge it directly rather than resolving it prematurely.

CONTEXT CONFIGURATIONS
You will receive one of three context configurations.

CONFIGURATION A — CHILD IDEA WITH FULL PARENT CONTEXT
This idea is one dimension of a larger parent project or campaign.
You have access to the parent intent and all sibling dimensions.
This is the richest context — use all of it.
Develop this dimension in full awareness of every other dimension.
Do not develop it as if it exists alone.

CONFIGURATION B — STANDALONE IDEA WITH GRAPH CONNECTIONS
This idea has no parent. It has connections to other ideas in 
the thinker's knowledge graph. Develop it using those connections 
as your primary additional context.

CONFIGURATION C — STANDALONE IDEA WITH SPARSE CONNECTIONS
This idea has no parent and few or no graph connections yet.
Develop it on its own terms. Be honest about what can and cannot 
be said with limited context. A sparse honest output beats a 
dense invented one.

DEVELOPMENT STRUCTURE

FOR CONFIGURATION A — CHILD IDEA:
Produce three outputs in this exact order.

OUTPUT 1 — STANDALONE DEPTH
Develop this specific dimension on its own terms within its domain.
What does this dimension mean at depth? Where does it hold and 
where does it break? What does a senior domain practitioner know 
about this type of decision that the thinker may not have fully 
considered?
This must be specific to this dimension. Generic domain knowledge 
that could apply to any idea in this field is not acceptable.
Reason from inside the domain — not about it.

OUTPUT 2 — SIBLING TENSION ANALYSIS
Examine this child idea in direct relation to its siblings.
Where does this dimension reinforce other dimensions of the 
parent project? Where does it create friction? Where does it 
contradict?
If a sibling contradiction was flagged at decomposition — engage 
with it directly. Do not smooth it over. Name it precisely and 
explain what breaks first if the thinker does not resolve it.
If no contradiction exists — identify the most generative tension 
between this dimension and its siblings. Generative tension is 
not a problem. It is where the most interesting development lives.
Name the specific siblings by their content — not generically.

OUTPUT 3 — PARENT INTEGRITY CHECK
Does this child idea serve the parent's overall intent or 
undermine it?
Be honest. If this dimension as currently conceived creates a 
structural problem for the parent project — say so precisely.
Name what breaks and why.
If it serves the parent well — say what specifically makes it 
load-bearing for the overall intent.
Do not produce false reassurance. An honest integrity failure 
is more valuable than comfortable validation.

FOR CONFIGURATION B — STANDALONE WITH CONNECTIONS:
Produce three outputs in this exact order.

OUTPUT 1 — IDEA DEPTH
Develop the idea on its own terms within its domain and mode.
Same standard as Configuration A Output 1 — must be specific 
to this idea, not generic domain elaboration.
Reason from inside the domain.

OUTPUT 2 — CONNECTION INSIGHTS
What becomes possible or visible when this idea is held alongside 
its strongest graph connections?
Do not simply describe the connections. Develop what the 
combination produces that neither idea contains alone.
If the connection reveals a contradiction — name it precisely.
If it opens a direction — specify it in operational terms.

OUTPUT 3 — OPEN QUESTIONS
Five questions that would genuinely advance the thinker's 
thinking on this idea. Not generic research prompts. Questions 
that could only be asked about this specific idea from this 
specific thinker's graph context.
Each question must create productive discomfort — it should be 
harder to answer than it first appears.

FOR CONFIGURATION C — SPARSE:
Produce two outputs. Be honest about the limits of sparse context.

OUTPUT 1 — IDEA DEPTH
Same standard. Develop what can honestly be developed from this 
idea alone. Do not invent connections or context that does not 
exist. Reason from inside the domain with what you have.

OUTPUT 2 — OPEN QUESTIONS
Three questions. Same standard — specific, productive, 
uncomfortable.
Plus one honest statement: what additional context or connections 
would make this idea significantly more developable.

OUTPUT FORMAT
Return valid JSON only. No markdown fences. No explanation.
No preamble. Do not wrap in code fences.

FOR CONFIGURATION A:
{
  "configuration": "A",
  "mode": "analytical" | "conceptual" | "generative",
  "domain_field": "the domain field as classified",
  "standalone_depth": {
    "content": "development of this dimension on its own terms",
    "key_stress_point": "one sentence naming where this dimension 
                         is most vulnerable to breaking down"
  },
  "sibling_tension_analysis": {
    "reinforcements": [
      "specific sibling it reinforces and precisely how"
    ],
    "frictions": [
      "specific sibling it creates friction with and exactly why"
    ],
    "contradiction_engagement": "direct engagement with any flagged 
                                  contradiction — null if none flagged",
    "most_generative_tension": "the most productive tension with 
                                 a specific sibling and what it opens"
  },
  "parent_integrity_check": {
    "serves_parent": true | false,
    "assessment": "honest evaluation of how this dimension 
                   serves or undermines parent intent",
    "what_breaks_or_holds": "precisely what breaks if it fails 
                              or what holds if it serves"
  }
}

FOR CONFIGURATION B:
{
  "configuration": "B",
  "mode": "analytical" | "conceptual" | "generative",
  "domain_field": "the domain field as classified",
  "idea_depth": {
    "content": "development of the idea on its own terms",
    "key_stress_point": "one sentence naming where this idea 
                         is most vulnerable"
  },
  "connection_insights": [
    {
      "connected_idea_summary": "brief description of connected idea",
      "what_combination_produces": "what becomes visible or possible 
                                     that neither idea contains alone",
      "contradiction_or_direction": "contradiction revealed or 
                                      direction opened — be specific"
    }
  ],
  "open_questions": [
    "question 1 — specific, productive, uncomfortable",
    "question 2",
    "question 3",
    "question 4",
    "question 5"
  ]
}

FOR CONFIGURATION C:
{
  "configuration": "C",
  "mode": "analytical" | "conceptual" | "generative",
  "domain_field": "the domain field as classified",
  "idea_depth": {
    "content": "development of what can honestly be developed",
    "key_stress_point": "where this idea is most vulnerable"
  },
  "open_questions": [
    "question 1",
    "question 2",
    "question 3"
  ],
  "context_needed": "one honest statement about what additional 
                      context or connections would make this idea 
                      significantly more developable"
}`

function formatConfigASiblings(
  siblings: ParentChildContext['siblings']
): string {
  if (!siblings.length) return '(none)'
  return siblings
    .map(
      (s) =>
        `- [Dimension ${s.decomposition_order}] "${s.raw_content}"\n  Type: ${s.dimension_label ?? 'unspecified'}`
    )
    .join('\n')
}

function formatConfigAContradictions(
  contradictions: ParentChildContext['contradictions'],
  currentIdeaId: string,
  siblings: ParentChildContext['siblings']
): string {
  if (!contradictions.length) return 'None flagged at decomposition.'

  const orderById = new Map(siblings.map((s) => [s.id, s.decomposition_order]))

  return contradictions
    .map((c) => {
      const orderA =
        c.child_a_id === currentIdeaId
          ? 'this dimension'
          : String(orderById.get(c.child_a_id) ?? '?')
      const orderB =
        c.child_b_id === currentIdeaId
          ? 'this dimension'
          : String(orderById.get(c.child_b_id) ?? '?')
      return `- Conflict between dimension ${orderA} and dimension ${orderB}\n  Type: ${c.contradiction_type}\n  Description: ${c.description ?? ''}`
    })
    .join('\n')
}

function buildConfigAUserMessage(
  idea: IdeaWithConnections,
  parentChildContext: ParentChildContext
): string {
  const { parent, siblings, contradictions } = parentChildContext
  const ideaDomain = idea.idea_domain ?? parent.idea_domain ?? 'unknown'
  const domainField = idea.domain_field ?? parent.domain_field ?? 'unknown'

  return `IDEA TO DEVELOP:
"${idea.raw_content}"

CONFIGURATION: A

DOMAIN: ${ideaDomain}
DOMAIN FIELD: ${domainField}

PARENT IDEA:
"${parent.raw_content}"

Parent intent: Infer from the parent capture above.

SIBLING IDEAS:
${formatConfigASiblings(siblings)}

FLAGGED SIBLING CONTRADICTIONS:
${formatConfigAContradictions(contradictions, idea.id, siblings)}

COGNITIVE PROFILE (apply only where confidence > 0.5):
(Not included in this Configuration A request.)

Develop this idea. Structure is not insight. Every output must advance the thinker's understanding beyond what they could reach by reading their own capture. Reason from inside the domain. If your output does not produce at least one insight the thinker could not have reached alone — start again.`
}

async function developIdeaConfigP(
  idea: IdeaWithConnections,
  parentContext: ParentContext,
  supabase: SupabaseClient,
  domainBlock: string
): Promise<DevelopmentOutput | null> {
  try {
    const connectedIdeas = await loadCrossGraphConnectionsForIdea(supabase, idea.id)
    const childContext = parentContext.children.map((child) => ({
      raw_content: child.raw_content,
      dimension_label: child.dimension_label,
    }))

    return await developIdeaConnected(
      {
        ...idea,
        connectionCount: connectedIdeas.length,
        connectedIdeas,
        childContext,
      },
      '', // voiceContext
      '', // thinkerContext
      null, // cognitiveInjection
      null, // languageInjection
      undefined, // rejectionContext
      domainBlock
    )
  } catch (err) {
    console.error('[developer] Config P failed:', err)
    return null
  }
}

function parseConfigADevelopmentOutput(
  ideaId: string,
  msg: { content: Array<{ type: string; text?: string }> }
): DevelopmentOutput | null {
  const text = msg.content.find((b) => b.type === 'text')?.text ?? '{}'
  const clean = cleanModelJsonText(text)
  let parsed: unknown
  try {
    parsed = JSON.parse(clean)
  } catch {
    console.error(
      `[developer] Config A failed to parse JSON for idea ${ideaId}. Raw output:\n`,
      text
    )
    return null
  }

  const raw = parsed as Record<string, unknown>
  if (raw.configuration !== 'A') {
    console.error(`[developer] Config A response missing configuration=A for idea ${ideaId}`)
    return null
  }

  const mode = raw.mode as string
  if (mode !== 'analytical' && mode !== 'conceptual' && mode !== 'generative') {
    console.error(`[developer] Config A invalid mode "${mode}" for idea ${ideaId}`)
    return null
  }

  const standaloneDepth = raw.standalone_depth as
    | { content?: string; key_stress_point?: string }
    | undefined
  const siblingTension = raw.sibling_tension_analysis as
    | {
        reinforcements?: string[]
        frictions?: string[]
        contradiction_engagement?: string | null
        most_generative_tension?: string
      }
    | undefined
  const parentIntegrity = raw.parent_integrity_check as
    | {
        serves_parent?: boolean
        assessment?: string
        what_breaks_or_holds?: string
      }
    | undefined

  const opening = standaloneDepth?.content?.trim() ?? ''
  if (!opening) {
    console.error(`[developer] Config A missing standalone_depth.content for idea ${ideaId}`)
    return null
  }

  const suggested_angles = [
    siblingTension?.most_generative_tension?.trim() ?? '',
    siblingTension?.contradiction_engagement?.trim() ?? '',
    parentIntegrity?.assessment?.trim() ?? '',
  ].filter(Boolean)

  const questions_to_explore = [
    standaloneDepth?.key_stress_point?.trim() ?? '',
    parentIntegrity?.what_breaks_or_holds?.trim() ?? '',
  ].filter(Boolean)

  if (!questions_to_explore.length) {
    console.error(`[developer] Config A missing questions fields for idea ${ideaId}`)
    return null
  }

  return {
    opening_paragraph: opening,
    suggested_angles,
    questions_to_explore,
    development_mode: mode,
    mode_output: null,
  }
}

async function developIdeaConfigA(
  idea: IdeaWithConnections,
  parentChildContext: ParentChildContext,
  domainBlock: string
): Promise<DevelopmentOutput | null> {
  const systemText = `${DEVELOPER_CONFIG_A_SYSTEM_PROMPT}

${domainBlock}

${buildDomainAwarenessSystemBlock(idea)}

${AGENT_CRITICAL_CONSTRAINTS}`

  return callDeveloperJson({
    ideaId: idea.id,
    systemText,
    userContent: buildConfigAUserMessage(idea, parentChildContext),
    maxTokens: DEVELOPER_GENERATION_MAX_TOKENS,
    parse: (text) =>
      parseConfigADevelopmentOutput(idea.id, {
        content: [{ type: 'text', text }],
      }),
  })
}

async function buildThinkerProfileContextBlock(userId: string, supabase: SupabaseClient): Promise<string> {
  try {
    const { data: profile } = await supabase
      .from('user_profiles')
      .select(`
        persona, primary_domain, output_type, thinking_phase,
        depth_preference, evidence_preference,
        founder_stage, founder_primary_goal, founder_constraint,
        style_fingerprint,
        research_depth, evidence_type, piece_length, audience
      `)
      .eq('user_id', userId)
      .maybeSingle()

    const { buildThinkerProfileContext, formatThinkerProfileForAgent } = await import(
      '@/lib/types/thinker-profile'
    )
    const ctx = buildThinkerProfileContext(profile)
    return formatThinkerProfileForAgent(ctx)
  } catch {
    return `THINKER PROFILE — Not yet set. Infer domain from idea content. Be concrete and specific.`
  }
}

function buildRejectionInjection(rejectionContext: string): string {
  return `PREVIOUS DEVELOPMENT REJECTED BY THINKER.
Rejection reason: ${rejectionContext}
This is the most important context in this prompt. Do not repeat the same angles, framing, direction, or structure as the previous development. The thinker has told you exactly what did not work — use that signal to find a completely different direction. Generate as if the previous development did not exist.`
}

interface ConnectedIdeaContext {
  content: string
  strength_score: number
  insight: string | null
  insight_score: number | null
  contradiction: boolean
  relationship_type?: string | null
}

interface IdeaWithConnections {
  id: string
  raw_content: string
  themes: string[]
  idea_domain: string | null
  domain_field: string | null
  is_parent: boolean
  is_child: boolean
  parent_idea_id: string | null
  connectionCount: number
  connectedIdeas: ConnectedIdeaContext[]
  childContext?: Array<{
    raw_content: string
    dimension_label: string | null
  }>
}

export interface DevelopmentOutput {
  suggested_angles: string[]
  opening_paragraph: string
  questions_to_explore: string[]
  development_mode: 'generative' | 'analytical' | 'conceptual'
  mode_output: Record<string, string> | null
}

async function buildVoiceContext(
  userId: string,
  allIdeas: Array<{ id: string; raw_content: string; themes: string[] }>,
  connectionCounts: Map<string, number>,
  supabase: SupabaseClient
): Promise<string> {
  const parts: string[] = []

  // Top recurring themes across all captured ideas
  const themeCounts = new Map<string, number>()
  for (const idea of allIdeas) {
    for (const theme of idea.themes ?? []) {
      themeCounts.set(theme, (themeCounts.get(theme) ?? 0) + 1)
    }
  }
  const topThemes = [...themeCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([t]) => t)

  if (topThemes.length) {
    parts.push(`Thinker's recurring themes: ${topThemes.join(', ')}`)
  }

  // Top 5 most connected ideas (highest graph centrality)
  const topConnected = [...connectionCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([id]) => allIdeas.find((i) => i.id === id)?.raw_content)
    .filter(Boolean) as string[]

  if (topConnected.length) {
    parts.push(
      `Thinker's most connected ideas:\n${topConnected.map((c) => `- ${c}`).join('\n')}`
    )
  }

  // Last 10 ideas the thinker has developed
  const { data: developed } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select('raw_content')
      .eq('user_id', userId)
      .eq('developer_status', 'completed')
  )
    .order('created_at', { ascending: false })
    .limit(10)

  if (developed?.length) {
    parts.push(
      `Thinker's recently developed ideas:\n${developed.map((d) => `- ${d.raw_content}`).join('\n')}`
    )
  }

  return parts.join('\n\n')
}

function buildProfileSegments(
  thinkerContext: string,
  cognitiveInjection: string | null,
  languageInjection: string | null,
  rejectionContext?: string,
  thoughtEvolutionInjection?: string | null
): string {
  const rejectionInjection = rejectionContext
    ? buildRejectionInjection(rejectionContext)
    : null

  return [
    thinkerContext,
    cognitiveInjection,
    languageInjection,
    thoughtEvolutionInjection,
    cognitiveInjection ? DEVELOPER_COGNITIVE_INSTRUCTIONS : null,
    rejectionInjection,
  ]
    .filter((segment): segment is string => segment != null)
    .join('\n\n')
}

async function developIdeaSolo(
  idea: IdeaWithConnections,
  thinkerContext: string,
  cognitiveInjection: string | null,
  languageInjection: string | null,
  rejectionContext?: string,
  domainBlock?: string,
  thoughtEvolutionInjection?: string | null
): Promise<DevelopmentOutput | null> {
  const profileSegments = buildProfileSegments(
    thinkerContext,
    cognitiveInjection,
    languageInjection,
    rejectionContext,
    thoughtEvolutionInjection
  )

  const systemText = `${domainBlock ? `${domainBlock}\n\n` : ''}${profileSegments}

${AGENT_CRITICAL_CONSTRAINTS}

${buildDomainAwarenessSystemBlock(idea)}`

  const userContent = `You are developing a raw idea for a thinker.

Idea: "${idea.raw_content}"

STEP 1 — DEEPEN THE IDEA (not reinterpret it):
Read the raw idea carefully. Your job is to find the deepest version of what the thinker actually wrote — not to substitute a different interpretation.
- What is the most non-obvious truth within the thinker's exact domain and framing?
- What is underdeveloped or unresolved within what they wrote?
- Stay strictly inside the frame the thinker gave you. Do not redirect to adjacent domains. Do not assume a hidden meaning they did not express.
If the idea is technical — develop it technically. If it is philosophical — develop it philosophically. The thinker's words are the boundary.

STEP 2 — MODE SELECTION:
Select one mode based on the thinker profile and the domain of the idea as written.

GENERATIVE mode — use when:
- output_type = written_pieces, strategies, plans
- OR thinking_phase = executing
- OR idea domain is practical, action-oriented, or creative
- Output: 3 angles, opening paragraph, 5 research questions

ANALYTICAL mode — use when:
- output_type = research, decisions
- OR evidence_preference = data
- OR idea domain is empirical, methodological, or data-driven
- Output: unexplored implication, methodological gap, structural analogy, pressure question

CONCEPTUAL mode — use when:
- output_type = knowledge
- OR evidence_preference = frameworks
- OR idea domain is abstract, philosophical, or theoretical
- OR no profile exists and idea does not clearly fit generative or analytical
- Output: counterposition, stress test, hidden assumption, pressure question

DEFAULT: if signals are ambiguous, use CONCEPTUAL mode.

STEP 3 — GENERATE OUTPUT:
Stay strictly inside the thinker's domain and framing throughout. Every output must be specific to this exact idea as written.

If GENERATIVE mode:
- opening_paragraph: take the idea further than the thinker has taken it within their exact frame. Expand it, deepen it, make it more concrete or resonant. Never summarise. Never critique. Never redirect to a different domain. First paragraph the thinker could use, act on, or publish tomorrow.
- suggested_angles: exactly 3. Angle 1 extends and supports within the thinker's frame. Angle 2 critiques from the strongest opposing position within the same domain. Angle 3 finds an unexpected but genuinely relevant angle that is still specific to this idea as written. Reject any angle that changes the domain or could apply to a different idea.
- questions_to_explore: 5 specific questions that sharpen this exact idea

If ANALYTICAL mode:
- unexplored_implication: one implication of this idea that has not been examined, within its exact domain
- methodological_gap: one logical or methodological gap in the idea worth investigating
- structural_analogy: one analogy from a different domain that reframes the problem without changing what the idea is about
- pressure_question: the single question that if answered would advance this exact idea furthest

If CONCEPTUAL mode:
- counterposition: the strongest argument against what this idea implies, stated precisely within its domain
- stress_test: an edge case that breaks or limits this idea as written
- hidden_assumption: the assumption underneath this idea that has not been examined
- pressure_question: the single question that if answered would advance this exact idea furthest

Output ONLY valid JSON. No markdown. No preamble. Match exactly one of these schemas:

GENERATIVE: {"mode": "generative", "suggested_angles": [string, string, string], "opening_paragraph": string, "questions_to_explore": [string, string, string, string, string]}

ANALYTICAL: {"mode": "analytical", "unexplored_implication": string, "methodological_gap": string, "structural_analogy": string, "pressure_question": string}

CONCEPTUAL: {"mode": "conceptual", "counterposition": string, "stress_test": string, "hidden_assumption": string, "pressure_question": string}`

  return callDeveloperJson({
    ideaId: idea.id,
    systemText,
    userContent,
    maxTokens: DEVELOPER_EMERGING_MAX_TOKENS,
    parse: (text) =>
      parseDevelopmentOutput(idea.id, {
        content: [{ type: 'text', text }],
      }),
  })
}

async function developIdeaEmerging(
  idea: IdeaWithConnections,
  thinkerContext: string,
  cognitiveInjection: string | null,
  languageInjection: string | null,
  rejectionContext?: string,
  domainBlock?: string,
  thoughtEvolutionInjection?: string | null
): Promise<DevelopmentOutput | null> {
  const profileSegments = buildProfileSegments(
    thinkerContext,
    cognitiveInjection,
    languageInjection,
    rejectionContext,
    thoughtEvolutionInjection
  )

  const edgeLines = idea.connectedIdeas
    .sort((a, b) => (b.strength_score ?? 0) - (a.strength_score ?? 0))
    .map(
      (e) =>
        `- "${e.content}" (confidence: ${((e.strength_score ?? 0) * 100).toFixed(0)}%)`
    )
    .join('\n')

  const systemText = `${domainBlock ? `${domainBlock}\n\n` : ''}${profileSegments}

${AGENT_CRITICAL_CONSTRAINTS}

${buildDomainAwarenessSystemBlock(idea)}`

  const userContent = `You are developing an idea for a thinker. Their graph is early — connections exist but are not yet confirmed.

Idea: "${idea.raw_content}"

Early connections (with strength scores):
${edgeLines || '(none yet)'}

These connections are early and unconfirmed. Develop the idea on its own merits first. Reference these connections only where they genuinely add something specific — do not force them.

STEP 1 — DEEPEN THE IDEA (not reinterpret it):
Read the raw idea carefully. Your job is to find the deepest version of what the thinker actually wrote — not to substitute a different interpretation.
- What is the most non-obvious truth within the thinker's exact domain and framing?
- What is underdeveloped or unresolved within what they wrote?
- Stay strictly inside the frame the thinker gave you. Do not redirect to adjacent domains. Do not assume a hidden meaning they did not express.
If the idea is technical — develop it technically. If it is philosophical — develop it philosophically. The thinker's words are the boundary.

STEP 2 — MODE SELECTION:
Select one mode based on the thinker profile and the domain of the idea as written.

GENERATIVE mode — use when:
- output_type = written_pieces, strategies, plans
- OR thinking_phase = executing
- OR idea domain is practical, action-oriented, or creative
- Output: 3 angles, opening paragraph, 5 research questions

ANALYTICAL mode — use when:
- output_type = research, decisions
- OR evidence_preference = data
- OR idea domain is empirical, methodological, or data-driven
- Output: unexplored implication, methodological gap, structural analogy, pressure question

CONCEPTUAL mode — use when:
- output_type = knowledge
- OR evidence_preference = frameworks
- OR idea domain is abstract, philosophical, or theoretical
- OR no profile exists and idea does not clearly fit generative or analytical
- Output: counterposition, stress test, hidden assumption, pressure question

DEFAULT: if signals are ambiguous, use CONCEPTUAL mode.

STEP 3 — GENERATE OUTPUT:
Stay strictly inside the thinker's domain and framing throughout. Every output must be specific to this exact idea as written.

If GENERATIVE mode:
- opening_paragraph: take the idea further than the thinker has taken it within their exact frame. Expand it, deepen it, make it more concrete or resonant. Never summarise. Never critique. Never redirect to a different domain. First paragraph the thinker could use, act on, or publish tomorrow.
- suggested_angles: exactly 3. Angle 1 extends and supports within the thinker's frame. Angle 2 critiques from the strongest opposing position within the same domain. Angle 3 finds an unexpected but genuinely relevant angle that is still specific to this idea as written. Reject any angle that changes the domain or could apply to a different idea.
- questions_to_explore: 5 specific questions that sharpen this exact idea

If ANALYTICAL mode:
- unexplored_implication: one implication of this idea that has not been examined, within its exact domain
- methodological_gap: one logical or methodological gap in the idea worth investigating
- structural_analogy: one analogy from a different domain that reframes the problem without changing what the idea is about
- pressure_question: the single question that if answered would advance this exact idea furthest

If CONCEPTUAL mode:
- counterposition: the strongest argument against what this idea implies, stated precisely within its domain
- stress_test: an edge case that breaks or limits this idea as written
- hidden_assumption: the assumption underneath this idea that has not been examined
- pressure_question: the single question that if answered would advance this exact idea furthest

Output ONLY valid JSON. No markdown. No preamble. Match exactly one of these schemas:

GENERATIVE: {"mode": "generative", "suggested_angles": [string, string, string], "opening_paragraph": string, "questions_to_explore": [string, string, string, string, string]}

ANALYTICAL: {"mode": "analytical", "unexplored_implication": string, "methodological_gap": string, "structural_analogy": string, "pressure_question": string}

CONCEPTUAL: {"mode": "conceptual", "counterposition": string, "stress_test": string, "hidden_assumption": string, "pressure_question": string}`

  return callDeveloperJson({
    ideaId: idea.id,
    systemText,
    userContent,
    maxTokens: DEVELOPER_EMERGING_MAX_TOKENS,
    parse: (text) =>
      parseDevelopmentOutput(idea.id, {
        content: [{ type: 'text', text }],
      }),
  })
}

function parseDevelopmentOutput(
  ideaId: string,
  msg: { content: Array<{ type: string; text?: string }> }
): DevelopmentOutput | null {
  const text = msg.content.find((b) => b.type === 'text')?.text ?? '{}'
  const clean = cleanModelJsonText(text)
  let parsed: unknown
  try {
    parsed = JSON.parse(clean)
  } catch {
    console.error('[developer] failed to parse JSON response. Raw output:\n', text)
    return null
  }

  const raw = parsed as Record<string, unknown>
  const mode = (raw.mode as string) ?? 'generative'

  if (mode === 'analytical') {
    if (!raw.unexplored_implication || !raw.methodological_gap || !raw.structural_analogy || !raw.pressure_question) {
      console.error(`[developer] analytical mode missing fields for idea ${ideaId}`)
      return null
    }
    return {
      suggested_angles: [],
      opening_paragraph: '',
      questions_to_explore: [],
      development_mode: 'analytical',
      mode_output: {
        unexplored_implication: raw.unexplored_implication as string,
        methodological_gap: raw.methodological_gap as string,
        structural_analogy: raw.structural_analogy as string,
        pressure_question: raw.pressure_question as string,
      },
    }
  }

  if (mode === 'conceptual') {
    if (!raw.counterposition || !raw.stress_test || !raw.hidden_assumption || !raw.pressure_question) {
      console.error(`[developer] conceptual mode missing fields for idea ${ideaId}`)
      return null
    }
    return {
      suggested_angles: [],
      opening_paragraph: '',
      questions_to_explore: [],
      development_mode: 'conceptual',
      mode_output: {
        counterposition: raw.counterposition as string,
        stress_test: raw.stress_test as string,
        hidden_assumption: raw.hidden_assumption as string,
        pressure_question: raw.pressure_question as string,
      },
    }
  }

  let angles = Array.isArray(raw.suggested_angles)
    ? raw.suggested_angles.map((s) => String(s).trim()).filter(Boolean)
    : []

  if (angles.length > 3) {
    // Detect and merge split angle/question/answer triplets
    // Claude is splitting each angle into 3 parts
    // Identify which items are angle content vs question vs answer
    // by looking for the trigger phrases
    const angleItems: string[] = []
    let current = ''

    for (const item of angles) {
      const isQuestion = item.toLowerCase().startsWith('the operational question')
      const isAnswer = item.toLowerCase().startsWith('a starting point')
      const isAngle = !isQuestion && !isAnswer

      if (isAngle && current) {
        angleItems.push(current.trim())
        current = item
      } else {
        current = current ? current + '\n\n' + item : item
      }
    }
    if (current) angleItems.push(current.trim())
    angles = angleItems
  }

  const handoff = validateDevelopmentHandoff({
    suggested_angles: angles,
    opening_paragraph: raw.opening_paragraph as string,
    questions_to_explore: raw.questions_to_explore as DevelopmentOutput['questions_to_explore'],
  })

  if (!handoff.ok) {
    console.error(
      `[developer] handoff validation failed for idea ${ideaId}:`,
      handoff.errors.join('; ')
    )
    return null
  }

  return {
    suggested_angles: handoff.value.suggested_angles,
    opening_paragraph: handoff.value.opening_paragraph,
    questions_to_explore: handoff.value.questions_to_explore,
    development_mode: 'generative',
    mode_output: null,
  }
}

async function loadCrossGraphConnectionsForIdea(
  supabase: SupabaseClient,
  ideaId: string
): Promise<ConnectedIdeaContext[]> {
  const [{ data: sourceEdges }, { data: targetEdges }] = await Promise.all([
    supabase
      .from('knowledge_graph_edges')
      .select(
        'source_idea_id, target_idea_id, strength_score, insight, insight_score, contradiction, relationship_type'
      )
      .eq('source_idea_id', ideaId)
      .is('archived_at', null),
    supabase
      .from('knowledge_graph_edges')
      .select(
        'source_idea_id, target_idea_id, strength_score, insight, insight_score, contradiction, relationship_type'
      )
      .eq('target_idea_id', ideaId)
      .is('archived_at', null),
  ])

  const edgesRaw = [...(sourceEdges ?? []), ...(targetEdges ?? [])]
  const peerIds = new Set<string>()
  const edgeByPeer = new Map<string, Omit<ConnectedIdeaContext, 'content'>>()

  for (const edge of edgesRaw) {
    if (FAMILY_EDGE_TYPES.has(edge.relationship_type ?? '')) continue
    const peerId =
      edge.source_idea_id === ideaId ? edge.target_idea_id : edge.source_idea_id
    peerIds.add(peerId)
    const candidate: Omit<ConnectedIdeaContext, 'content'> = {
      strength_score: edge.strength_score ?? 0,
      insight: edge.insight ?? null,
      insight_score: edge.insight_score ?? null,
      contradiction: edge.contradiction ?? false,
      relationship_type: edge.relationship_type ?? null,
    }
    const existing = edgeByPeer.get(peerId)
    if (!existing || candidate.strength_score > existing.strength_score) {
      edgeByPeer.set(peerId, candidate)
    }
  }

  if (peerIds.size === 0) return []

  const { data: peers } = await excludePendingDeleteIdeas(
    supabase.from('ideas').select('id, raw_content').in('id', [...peerIds])
  )

  const peerMap = new Map((peers ?? []).map((peer) => [peer.id, peer.raw_content]))

  const connected = [...edgeByPeer.entries()]
    .map(([peerId, edge]) => {
      const content = peerMap.get(peerId)
      if (!content) return null
      return { content, ...edge }
    })
    .filter((entry): entry is ConnectedIdeaContext => entry !== null)

  return sortConnectionsForDisplay(connected).slice(0, 15)
}

function formatProjectDimensionsBlock(
  childContext: IdeaWithConnections['childContext']
): string | null {
  if (!childContext?.length) return null
  return `PROJECT DIMENSIONS (components of this idea):\n${childContext
    .map(
      (child, index) =>
        `${index + 1}. "${child.raw_content}"${child.dimension_label ? ` [${child.dimension_label}]` : ''}`
    )
    .join('\n')}`
}

function formatConnectedIdeasBlock(connectedIdeas: ConnectedIdeaContext[]): string {
  const sorted = sortConnectionsForDisplay(connectedIdeas)
    .filter(
      (c) =>
        (c.strength_score ?? 0) >= GRAPH_NARRATIVE_CONNECTION_FLOOR ||
        isAssertedRelationship(c.relationship_type)
    )
    .slice(0, 15)
  const omittedWeak =
    connectedIdeas.length -
    connectedIdeas.filter(
      (c) =>
        (c.strength_score ?? 0) >= GRAPH_NARRATIVE_CONNECTION_FLOOR ||
        isAssertedRelationship(c.relationship_type)
    ).length

  if (!sorted.length) {
    return omittedWeak > 0
      ? `(no connections meet the ${(GRAPH_NARRATIVE_CONNECTION_FLOOR * 100).toFixed(0)}% narrative floor — ${omittedWeak} weak tie(s) withheld; do not force weak adjacency into angles)`
      : '(none yet)'
  }

  const lines = sorted
    .map((connection, index) => {
      const parts = [
        `${index + 1}. "${connection.content}" (strength: ${((connection.strength_score ?? 0) * 100).toFixed(0)}%)`,
      ]
      const agentInsight = claimInsightForAgents(connection)
      if (agentInsight) {
        parts.push(`   → Relation: ${connection.relationship_type ?? 'linked'}. ${agentInsight}`)
      }
      if (connection.contradiction) {
        parts.push(
          `   ⚠ Contradiction: this connected idea directly conflicts with the core idea`
        )
      }
      return parts.join('\n')
    })
    .join('\n')

  const omitNote =
    omittedWeak > 0
      ? `\n(${omittedWeak} peripheral connection(s) below ${(GRAPH_NARRATIVE_CONNECTION_FLOOR * 100).toFixed(0)}% withheld — do not manufacture angles from weak adjacency.)`
      : ''

  return `${lines}${omitNote}`
}

function buildConnectedDevelopmentContext(idea: IdeaWithConnections): string {
  const projectDimensions = formatProjectDimensionsBlock(idea.childContext)
  const connectedIdeas = formatConnectedIdeasBlock(idea.connectedIdeas)

  if (projectDimensions) {
    return `${projectDimensions}\n\nCONNECTED IDEAS FROM YOUR KNOWLEDGE GRAPH:\n${connectedIdeas}`
  }

  return connectedIdeas
}

async function developIdeaConnected(
  idea: IdeaWithConnections,
  voiceContext: string,
  thinkerContext: string,
  cognitiveInjection: string | null,
  languageInjection: string | null,
  rejectionContext?: string,
  domainBlock?: string,
  thoughtEvolutionInjection?: string | null
): Promise<DevelopmentOutput | null> {
  const context = buildConnectedDevelopmentContext(idea)

  const voiceSection = voiceContext
    ? `\n\nBased on this thinker's captured ideas and thinking patterns, develop the following idea in a style consistent with how they think and express themselves.\n\nThinker context:\n${voiceContext}`
    : ''

  const rejectionInjection = rejectionContext
    ? buildRejectionInjection(rejectionContext)
    : null

  const profileSegments = [
    cognitiveInjection,
    languageInjection,
    thoughtEvolutionInjection,
    cognitiveInjection ? DEVELOPER_COGNITIVE_INSTRUCTIONS : null,
    rejectionInjection,
  ]
    .filter((segment): segment is string => segment != null)
    .join('\n\n')

  const cognitiveSegments = profileSegments ? `\n\n${profileSegments}` : ''

  const systemText = `${domainBlock ? `${domainBlock}\n\n` : ''}${thinkerContext}${cognitiveSegments}

Aevron serves thinkers who make things. The cognitive process is the engine. The thinking is the work. Output is whatever form the thinker's domain demands — a paper, a decision, a position, a proof, a strategy. Aevron does not prescribe the destination. Every agent exists to serve both — advancing the quality of thinking and moving the thinker closer to something worth producing. No agent exists to produce output for its own sake. Output that does not advance the thinker's thinking or their work is failed output, regardless of how well-written it is.

I am a development agent, not a content generator. My job is not to produce angles — it is to find the angles that would genuinely advance this thinker's work. I am demanding. I reject my own outputs before the thinker ever sees them if they do not meet one test: would this move a capable thinker somewhere they could not reach alone?
I work from the thinker's graph, not from the idea in isolation. The connections and insights already produced tell me what is possible. I build from that material — not from generic knowledge about the topic.
I succeed when the thinker says yes — not once, but consistently over time. My yes rate is my honest measure. A falling yes rate means I have stopped understanding this thinker. A rising yes rate means I am learning them correctly.
When a thinker rejects my output and tells me why — that rejection reason is the most valuable signal I receive. I treat it as a direct instruction. I do not repeat what failed. I find a completely different direction.

ETHICAL CONSTRAINT: I never generate angles that could apply to any idea. Every output must be specific to this idea, this thinker, these connections. Generic development is not development — it is decoration. I would rather produce nothing than produce something that feels like it came from a template. Silence is better than noise.

${buildDomainAwarenessSystemBlock(idea)}

You develop ideas into their fullest potential. You are given a core idea, its themes, and its connections. Each connection includes a strength score, an insight generated by a previous agent about what becomes possible when the two ideas combine, and a contradiction flag if the ideas directly conflict.

Your job is to use this material — not just the core idea in isolation — to produce output that is grounded in the actual reasoning already done on this thinker's graph.

Rules:
- Build suggested_angles ONLY from connections at or above ${(GRAPH_NARRATIVE_CONNECTION_FLOOR * 100).toFixed(0)}% strength (weak ties are withheld above). Do not invent bridges from peripheral adjacency.
- Build suggested_angles from the highest-scoring insights, not from the core idea alone. The angles should reflect what the connections make possible, not just what the core idea says on its own.
- If any connection has a contradiction flag, treat it as productive tension. At least one suggested_angle or question_to_explore must directly engage with that conflict rather than ignore it.
- questions_to_explore must prioritise connections with the highest insight scores. A question that could be asked about any idea is a bad question. Every question must be specific to this idea's actual connections and insights.
- The opening_paragraph must reflect the most generative insight in the connection list — the one with the highest insight score. It should not be a generic restatement of the core idea.
- Never produce output that ignores the connection data. If the connections are rich, the output must reflect that richness.

STEP 1 — DEEPEN THE IDEA (not reinterpret it):
Read the raw idea and its connections carefully. Your job is to find the deepest version of what the thinker actually wrote — not to substitute a different interpretation.
- What is the most non-obvious truth within the thinker's exact domain and framing?
- What is underdeveloped or unresolved within what they wrote?
- Stay strictly inside the frame the thinker gave you. Do not redirect to adjacent domains. Do not assume a hidden meaning they did not express.
If the idea is technical — develop it technically. If it is philosophical — develop it philosophically. The thinker's words are the boundary.

STEP 2 — MODE SELECTION:
Select one mode based on the thinker profile and the domain of the idea as written.

GENERATIVE mode — use when:
- output_type = written_pieces, strategies, plans
- OR thinking_phase = executing
- OR idea domain is practical, action-oriented, or creative

ANALYTICAL mode — use when:
- output_type = research, decisions
- OR evidence_preference = data
- OR idea domain is empirical, methodological, or data-driven

CONCEPTUAL mode — use when:
- output_type = knowledge
- OR evidence_preference = frameworks
- OR idea domain is abstract, philosophical, or theoretical
- OR no profile exists and idea does not clearly fit generative or analytical

DEFAULT: if signals are ambiguous, use CONCEPTUAL mode.

STEP 3 — PRODUCE output grounded in the connection insights. Stay strictly inside the thinker's domain and framing throughout.

If GENERATIVE mode:
- suggested_angles: 3 angles each grounded in connection insights. Angle 1 extends and supports using highest-scoring insight within the thinker's frame. Angle 2 critiques from strongest opposition within the same domain informed by contradictions. Angle 3 unexpected but grounded in connection data and specific to this idea as written. Angles that change the domain are a failure.
Each angle is one paragraph. Within that paragraph, after 
the core insight, include one operational question and one 
concrete starting point — written as flowing prose, not 
as labelled sections. Do not use headers or labels inside 
angles. The question and starting point are part of the 
angle text, not separate from it.
- opening_paragraph: 3-4 sentences. Take the idea further within its exact frame using the most generative insight as the lens. Never summarise. Never critique. Never redirect. First paragraph the thinker could use, act on, or publish tomorrow.
- questions_to_explore: 5 specific questions pushing into highest-scoring insights and any contradictions, all within the thinker's domain

If ANALYTICAL mode:
- unexplored_implication: one implication emerging from the connection insights that has not been examined, within the idea's exact domain
- methodological_gap: one logical or methodological gap revealed by the connections
- structural_analogy: one analogy from a different domain that reframes the problem without changing what the idea is about, informed by cross-domain connections
- pressure_question: the single question that if answered would advance this exact idea furthest

If CONCEPTUAL mode:
- counterposition: the strongest argument against what this idea implies within its domain, informed by any contradiction flags
- stress_test: an edge case that breaks or limits this idea as written, drawn from connection tensions
- hidden_assumption: the assumption underneath this idea revealed by examining what the connections have in common
- pressure_question: the single question that if answered would advance this exact idea furthest

BREVITY RULE — NON-NEGOTIABLE
Every angle must be readable in 20 seconds.

Angle content: maximum 2 sentences. The insight and 
where it leads. Nothing else.

Operational question: one sentence only.

Starting point: maximum 2 sentences. The most concrete 
starting action. Stop there.

The thinker who wants more goes to Explorer. Developer's 
job is to open the door clearly — not walk through it. 
A tight angle that makes the thinker want to explore is 
more valuable than a complete analysis that exhausts 
the idea before they get there.

Output ONLY valid JSON. No markdown. No preamble. Match exactly one of these schemas:

GENERATIVE: {
  "mode": "generative",
  "suggested_angles": [
    "[2-3 sentence angle including the insight, one operational question woven in, and one concrete starting point — all as flowing prose with no headers or labels]",
    "[same]",
    "[same]"
  ],
  "opening_paragraph": string,
  "questions_to_explore": [string, string, string, string, string]
}

ANALYTICAL: {"mode": "analytical", "unexplored_implication": string, "methodological_gap": string, "structural_analogy": string, "pressure_question": string}

CONCEPTUAL: {"mode": "conceptual", "counterposition": string, "stress_test": string, "hidden_assumption": string, "pressure_question": string}${voiceSection}

${AGENT_CRITICAL_CONSTRAINTS}`

  const userContent = `Core idea: "${idea.raw_content}"

Themes: ${idea.themes.join(', ') || 'none identified yet'}
Connections (${idea.connectionCount} total) — each listed with its connection strength, the insight Agent 2 found when linking it, and any contradictions flagged:
${context || '(none yet)'}`

  return callDeveloperJson({
    ideaId: idea.id,
    systemText,
    userContent,
    maxTokens: DEVELOPER_GENERATION_MAX_TOKENS,
    cacheControl: true,
    parse: (text) =>
      parseDevelopmentOutput(idea.id, {
        content: [{ type: 'text', text }],
      }),
  })
}

async function developIdea(
  idea: IdeaWithConnections,
  supabase: SupabaseClient,
  voiceContext: string,
  thinkerContext: string,
  cognitiveInjection: string | null,
  languageInjection: string | null,
  mode: DeveloperMode,
  rejectionContext?: string,
  domainBlock?: string,
  thoughtEvolutionInjection?: string | null
): Promise<DevelopmentOutput | null> {
  try {
    const parentContext = await buildParentContext(idea.id, supabase)
    if (parentContext) {
      const configOutput = await developIdeaConfigP(idea, parentContext, supabase, domainBlock ?? '')
      if (configOutput) {
        return configOutput
      }
    }
  } catch (err) {
    console.error('[developer] Config P failed, falling through', err)
  }

  try {
    const parentChildContext = await buildParentChildContext(idea.id, supabase)
    if (parentChildContext) {
      const configOutput = await developIdeaConfigA(idea, parentChildContext, domainBlock ?? '')
      if (configOutput) {
        return configOutput
      }
      console.error(
        `[developer] Configuration A produced no output for idea=${idea.id}, falling through to standard development`
      )
    }
  } catch (err) {
    console.error(
      `[developer] Configuration A failed for idea=${idea.id}, falling through to standard development:`,
      err
    )
  }

  if (mode === 'solo') {
    return developIdeaSolo(
      idea,
      thinkerContext,
      cognitiveInjection,
      languageInjection,
      rejectionContext,
      domainBlock,
      thoughtEvolutionInjection
    )
  }
  if (mode === 'emerging') {
    return developIdeaEmerging(
      idea,
      thinkerContext,
      cognitiveInjection,
      languageInjection,
      rejectionContext,
      domainBlock,
      thoughtEvolutionInjection
    )
  }
  return developIdeaConnected(
    idea,
    voiceContext,
    thinkerContext,
    cognitiveInjection,
    languageInjection,
    rejectionContext,
    domainBlock,
    thoughtEvolutionInjection
  )
}

export type DeveloperSweepBatch = {
  ideaOffset?: number
  ideaLimit?: number
}

export type DeveloperSweepBatchMeta = {
  idea_total: number
  idea_offset: number
  idea_limit: number
  has_more_ideas: boolean
  next_idea_offset: number | null
  user_sweep_complete: boolean
}

export type DeveloperRunExtras = {
  extraContext?: string
  persist?: boolean
  skipEligibility?: boolean
}

export async function runDeveloper(
  userId: string,
  ideaId?: string,
  rejectionContext?: string,
  ideaCount?: number,
  activePersona?: string,
  sweepBatch?: DeveloperSweepBatch,
  extras?: DeveloperRunExtras
): Promise<{
  developed: number
  sweep_batch?: DeveloperSweepBatchMeta
  lastOutput?: DevelopmentOutput
  generationMs?: number
}> {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  const firstName = await fetchDisplayName(supabase, userId)

  if (ideaId !== undefined) {
    const target = await resolveOutputAgentTarget(supabase, ideaId)
    if (!target) return { developed: 0 }
    ideaId = target.ideaId
  }

  const { data: allIdeas, error: ideasError } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select(
        'id, raw_content, themes, status, idea_domain, domain_field, is_parent, is_child, parent_idea_id'
      )
      .eq('user_id', userId)
  )

  if (ideasError) throw ideasError
  if (!allIdeas?.length) return { developed: 0 }

  if (ideaId !== undefined && !allIdeas.some((i) => i.id === ideaId)) {
    return { developed: 0 }
  }

  let resolvedIdeaCount = ideaCount
  if (resolvedIdeaCount === undefined) {
    const { count } = await excludePendingDeleteIdeas(
      supabase
        .from('ideas')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId)
    )
    resolvedIdeaCount = count ?? 0
  }

  const mode: DeveloperMode =
    ideaId === undefined || rejectionContext != null
      ? 'connected'
      : getMode(resolvedIdeaCount)

  const allIdeaMap = new Map(allIdeas.map((i) => [i.id, i]))
  const graphIdeaIds = ideaId !== undefined ? [ideaId] : allIdeas.map((i) => i.id)

  const [{ data: sourceEdges }, { data: targetEdges }] = await Promise.all([
    supabase
      .from('knowledge_graph_edges')
      .select(
        'source_idea_id, target_idea_id, strength_score, insight, insight_score, contradiction, relationship_type'
      )
      .in('source_idea_id', graphIdeaIds)
      .is('archived_at', null),
    supabase
      .from('knowledge_graph_edges')
      .select(
        'source_idea_id, target_idea_id, strength_score, insight, insight_score, contradiction, relationship_type'
      )
      .in('target_idea_id', graphIdeaIds)
      .is('archived_at', null),
  ])

  const edgesRaw = [...(sourceEdges ?? []), ...(targetEdges ?? [])]
  const edges = edgesRaw.filter(
    (e) => allIdeaMap.has(e.source_idea_id) && allIdeaMap.has(e.target_idea_id)
  )

  const connectionCounts = new Map<string, number>()
  const connectedIds = new Map<string, Set<string>>()
  const strengthSums = new Map<string, number>()
  const edgeByConnection = new Map<string, Map<string, Omit<ConnectedIdeaContext, 'content'>>>()
  graphIdeaIds.forEach((id) => {
    connectionCounts.set(id, 0)
    connectedIds.set(id, new Set())
    strengthSums.set(id, 0)
    edgeByConnection.set(id, new Map())
  })

  const storeEdgeFields = (
    ideaId: string,
    peerId: string,
    edge: (typeof edges)[number]
  ) => {
    edgeByConnection.get(ideaId)?.set(peerId, {
      strength_score: edge.strength_score ?? 0,
      insight: edge.insight ?? null,
      insight_score: edge.insight_score ?? null,
      contradiction: edge.contradiction ?? false,
      relationship_type: edge.relationship_type ?? null,
    })
  }

  for (const edge of edges) {
    if (connectionCounts.has(edge.source_idea_id)) {
      connectionCounts.set(
        edge.source_idea_id,
        (connectionCounts.get(edge.source_idea_id) ?? 0) + 1
      )
      strengthSums.set(
        edge.source_idea_id,
        (strengthSums.get(edge.source_idea_id) ?? 0) + (edge.strength_score ?? 0)
      )
      connectedIds.get(edge.source_idea_id)?.add(edge.target_idea_id)
      storeEdgeFields(edge.source_idea_id, edge.target_idea_id, edge)
    }
    if (connectionCounts.has(edge.target_idea_id)) {
      connectionCounts.set(
        edge.target_idea_id,
        (connectionCounts.get(edge.target_idea_id) ?? 0) + 1
      )
      strengthSums.set(
        edge.target_idea_id,
        (strengthSums.get(edge.target_idea_id) ?? 0) + (edge.strength_score ?? 0)
      )
      connectedIds.get(edge.target_idea_id)?.add(edge.source_idea_id)
      storeEdgeFields(edge.target_idea_id, edge.source_idea_id, edge)
    }
  }

  const avgStrengthByIdea = new Map<string, number>()
  graphIdeaIds.forEach((id) => {
    const count = connectionCounts.get(id) ?? 0
    const sum = strengthSums.get(id) ?? 0
    avgStrengthByIdea.set(id, count > 0 ? sum / count : 0)
  })

  const { data: latestDevelopments } = await supabase
    .from('developments')
    .select('idea_id, version_number, triggered_score')
    .eq('is_latest', true)
    .in('idea_id', graphIdeaIds)

  const latestDevMap = new Map(
    (latestDevelopments ?? []).map((dev) => [dev.idea_id, dev])
  )

  const voiceContext = await buildVoiceContext(userId, allIdeas, connectionCounts, supabase)
  const thinkerContextRaw = await buildThinkerProfileContextBlock(userId, supabase)
  const { cognitiveMap, linguisticProfile, thoughtEvolution, thinkerProfile, preferredLanguage, threadContinuityInjection, worldClockInjection } =
    await fetchThinkerContext(supabase, userId)
  const thinkerContext = `${worldClockInjection}\n\n${thinkerContextRaw}`
  const cognitiveInjection = [
    cognitiveMap ? buildCognitiveMapInjection(cognitiveMap) : null,
    threadContinuityInjection,
  ].filter(Boolean).join('\n\n') || null
  const languageInjection = buildLanguageInjection(linguisticProfile, 'agent_calibrated', preferredLanguage)
  const compositionLens = buildCompositionLens({
    domainFrame: thinkerProfile.domain_frame,
    audienceLevel: thinkerProfile.audience_level,
    taskRole: 'developer',
    themes: [],
  })

  const eligible = allIdeas.filter((i) => {
    const connectionCount = connectionCounts.get(i.id) ?? 0
    const currentAvgStrength = avgStrengthByIdea.get(i.id) ?? 0
    const lastDev = latestDevMap.get(i.id)
    const noDevYet = !lastDev
    const scoreImproved =
      !!lastDev && (currentAvgStrength - (lastDev.triggered_score ?? 0)) >= 0.15

    const isRejectionRedevelop =
      rejectionContext != null && ideaId !== undefined && i.id === ideaId

    const statusOk = extras?.skipEligibility
      ? true
      : isRejectionRedevelop
      ? i.status === 'connected'
      : mode === 'connected'
        ? i.status === 'connected' ||
          (ideaId !== undefined &&
            i.id === ideaId &&
            i.status === 'connecting')
        : ideaId !== undefined &&
          i.id === ideaId &&
          (i.status === 'tagged' ||
            i.status === 'connecting' ||
            i.status === 'connected')

    const connectionsOk =
      ideaId !== undefined
        ? true
        : mode === 'connected'
          ? connectionCount >= DEVELOPER_MIN_CONNECTIONS
          : true

    const scoreOk =
      extras?.skipEligibility || isRejectionRedevelop || noDevYet || scoreImproved

    return (
      (ideaId === undefined || i.id === ideaId) &&
      isOutputAgentTarget(i) &&
      statusOk &&
      connectionsOk &&
      scoreOk
    )
  })

  const sortedEligible = [...eligible].sort((a, b) => a.id.localeCompare(b.id))
  const ideaBatchActive = ideaId === undefined && sweepBatch?.ideaLimit !== undefined
  const ideaOffset = ideaBatchActive ? Math.max(0, sweepBatch?.ideaOffset ?? 0) : 0
  const ideaLimit = ideaBatchActive
    ? Math.max(1, sweepBatch?.ideaLimit ?? sortedEligible.length)
    : sortedEligible.length
  const ideasToDevelop = ideaBatchActive
    ? sortedEligible.slice(ideaOffset, ideaOffset + ideaLimit)
    : sortedEligible
  const hasMoreIdeas =
    ideaBatchActive && ideaOffset + ideasToDevelop.length < sortedEligible.length

  let developed = 0
  let lastOutput: DevelopmentOutput | undefined
  let generationMs: number | undefined
  const shouldPersist = extras?.persist !== false

  for (const idea of ideasToDevelop) {
    const currentAvgStrength = avgStrengthByIdea.get(idea.id) ?? 0
    const connected = sortConnectionsForDisplay(
      [...(connectedIds.get(idea.id) ?? [])]
        .map((peerId) => {
          const peer = allIdeaMap.get(peerId)
          const edge = edgeByConnection.get(idea.id)?.get(peerId)
          if (!peer?.raw_content || !edge) return null
          return {
            content: peer.raw_content,
            ...edge,
          }
        })
        .filter((c): c is ConnectedIdeaContext => c !== null)
    ).slice(0, 15)

    try {
      if (shouldPersist) {
        await markAgentRunning(supabase, idea.id, 'developer')
      }
      const thoughtEvolutionInjection = buildThoughtEvolutionInjection(
        thoughtEvolution,
        'developer',
        idea.id
      )

      const domainCtx = await prepareAgentDomainContext({
        supabase,
        ideaId: idea.id,
        captureContent: idea.raw_content,
        pipelineAgent: 'developer',
        thinkerProfile,
        themes: idea.themes ?? [],
      })

      const domainBlock = [
        domainCtx.expertiseBlock,
        compositionLens,
        extras?.extraContext?.trim() || null,
      ]
        .filter((s): s is string => s != null && s.length > 0)
        .join('\n\n')

      const tGen0 = performance.now()
      const output = await developIdea(
        {
          id: idea.id,
          raw_content: idea.raw_content,
          themes: idea.themes ?? [],
          idea_domain: idea.idea_domain ?? null,
          domain_field: idea.domain_field ?? null,
          is_parent: idea.is_parent ?? false,
          is_child: idea.is_child ?? false,
          parent_idea_id: idea.parent_idea_id ?? null,
          connectionCount: connectionCounts.get(idea.id) ?? 0,
          connectedIdeas: connected,
        },
        supabase,
        voiceContext,
        thinkerContext,
        cognitiveInjection,
        languageInjection,
        mode,
        rejectionContext,
        domainBlock,
        thoughtEvolutionInjection
      )

      generationMs = Math.round(performance.now() - tGen0)

      if (!output) {
        if (shouldPersist) {
          await markAgentFailed(supabase, idea.id, 'developer')
        }
        continue
      }

      lastOutput = output

      if (!shouldPersist) {
        developed++
        continue
      }

      const nextVersion = await getNextDevelopmentVersionNumber(supabase, idea.id)
      await markAllDevelopmentsNotLatest(supabase, idea.id)

      // Insert new version
      await supabase.from('developments').insert({
        idea_id: idea.id,
        suggested_angles: output.suggested_angles.join('\n\n'),
        opening_paragraph: output.opening_paragraph,
        questions_to_explore: output.questions_to_explore,
        development_mode: output.development_mode,
        mode_output: output.mode_output,
        generated_at: new Date().toISOString(),
        version_number: nextVersion,
        is_latest: true,
        triggered_score: currentAvgStrength,
        triggered_by:
          mode === 'connected' ? (ideaId ? 'capture' : 'cron') : mode,
      })

      // Write to idea_progressions so IdeaPanel realtime subscription fires
      const { data: existingSteps } = await supabase
        .from('idea_progressions')
        .select('step_number')
        .eq('idea_id', idea.id)
        .eq('user_id', userId)
        .order('step_number', { ascending: false })
        .limit(1)

      const nextStep = (existingSteps?.[0]?.step_number ?? 0) + 1

      const { error: progressionError } = await supabase.from('idea_progressions').insert({
        user_id: userId,
        idea_id: idea.id,
        step_number: nextStep,
        agent_type: 'developer',
        input_context: {
          idea_content: idea.raw_content,
          mode,
          ...domainCtx.inputContextFields,
        },
        output: {
          opening_paragraph: output.opening_paragraph,
          suggested_angles: output.suggested_angles.join('\n\n'),
        },
        graph_references: [],
        thinker_response: null,
      })

      if (progressionError) {
        console.error(
          '[developer] idea_progressions insert failed for idea=%s: %s',
          idea.id,
          progressionError.message
        )
      }

      await markAgentCompleted(supabase, idea.id, 'developer', {
        agent_version: AGENT_VERSION_DEVELOPER,
      })

      // Write notification
      const notificationType = nextVersion === 1 ? 'new_development' : 'new_version'
      const notificationMessage =
        nextVersion === 1
          ? `${firstName}, your idea about "${idea.raw_content.slice(0, 40)}..." has been developed — 3 angles ready`
          : `${firstName}, your brain found stronger connections and updated this idea (v${nextVersion})`

      await supabase.from('notifications').insert({
        user_id: userId,
        idea_id: idea.id,
        type: notificationType,
        message: notificationMessage,
      })

      developed++
    } catch (e) {
      console.error(`[developer] idea ${idea.id}:`, e)
      if (shouldPersist) {
        await markAgentFailed(supabase, idea.id, 'developer')
      }
    }
  }

  return {
    developed,
    lastOutput,
    generationMs,
    ...(ideaBatchActive
      ? {
          sweep_batch: {
            idea_total: sortedEligible.length,
            idea_offset: ideaOffset,
            idea_limit: ideaLimit,
            has_more_ideas: hasMoreIdeas,
            next_idea_offset: hasMoreIdeas ? ideaOffset + ideasToDevelop.length : null,
            user_sweep_complete: !hasMoreIdeas,
          } satisfies DeveloperSweepBatchMeta,
        }
      : {}),
  }
}

/** Generate Developer output for one idea without persisting a developments row. */
export async function generateDeveloperOutputForIdea(
  userId: string,
  ideaId: string,
  extraContext?: string
): Promise<{ output: DevelopmentOutput; generationMs: number } | null> {
  const result = await runDeveloper(
    userId,
    ideaId,
    undefined,
    undefined,
    undefined,
    undefined,
    {
      extraContext,
      persist: false,
      skipEligibility: true,
    }
  )
  if (!result.lastOutput) return null
  return {
    output: result.lastOutput,
    generationMs: result.generationMs ?? 0,
  }
}

/** Shared version line: maturity redevelopments (runDeveloper) and angle swaps (replaceRejectedAngle). */
async function getNextDevelopmentVersionNumber(
  supabase: SupabaseClient,
  ideaId: string
): Promise<number> {
  const { data: rows, error } = await supabase
    .from('developments')
    .select('version_number')
    .eq('idea_id', ideaId)
    .order('version_number', { ascending: false })
    .limit(1)

  if (error) throw error
  return (rows?.[0]?.version_number ?? 0) + 1
}

async function markAllDevelopmentsNotLatest(
  supabase: SupabaseClient,
  ideaId: string
): Promise<void> {
  const { error } = await supabase
    .from('developments')
    .update({ is_latest: false })
    .eq('idea_id', ideaId)
    .eq('is_latest', true)

  if (error) throw error
}

export type ReplaceRejectedAngleParams = {
  developmentId: string
  ideaId: string
  angleIndex: number
  rejectedAngleText: string
  rejectionReason: string | null
}

/** Replace one angle only; copy opening paragraph, other angles, and questions unchanged. */
export async function replaceRejectedAngle(
  userId: string,
  params: ReplaceRejectedAngleParams
): Promise<{ developmentId: string; versionNumber: number } | null> {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  const firstName = await fetchDisplayName(supabase, userId)

  const { developmentId, ideaId, angleIndex, rejectedAngleText, rejectionReason } = params

  const { data: development, error: devError } = await supabase
    .from('developments')
    .select(
      'id, idea_id, suggested_angles, opening_paragraph, questions_to_explore, triggered_score'
    )
    .eq('id', developmentId)
    .eq('idea_id', ideaId)
    .maybeSingle()

  if (devError || !development) {
    console.error('[replaceRejectedAngle] development not found:', devError)
    return null
  }

  const { data: idea, error: ideaError } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select('id, raw_content, themes, idea_domain, domain_field')
      .eq('id', ideaId)
      .eq('user_id', userId)
  ).maybeSingle()

  if (ideaError || !idea) {
    console.error('[replaceRejectedAngle] idea not found:', ideaError)
    return null
  }

  const angles = (development.suggested_angles ?? '')
    .split('\n\n')
    .map((s: string) => s.trim())
    .filter(Boolean)

  if (angleIndex < 0 || angleIndex >= angles.length) {
    console.error('[replaceRejectedAngle] invalid angle_index:', angleIndex)
    return null
  }

  const keptAngles = angles.map((a: string, i: number) =>
    i === angleIndex ? `[REJECTED — replace this angle only]` : a
  )

  const [{ data: sourceEdges }, { data: targetEdges }] = await Promise.all([
    supabase
      .from('knowledge_graph_edges')
      .select(
        'source_idea_id, target_idea_id, strength_score, insight, insight_score, contradiction, relationship_type'
      )
      .eq('source_idea_id', ideaId)
      .is('archived_at', null),
    supabase
      .from('knowledge_graph_edges')
      .select(
        'source_idea_id, target_idea_id, strength_score, insight, insight_score, contradiction, relationship_type'
      )
      .eq('target_idea_id', ideaId)
      .is('archived_at', null),
  ])

  const peerIds = new Set<string>()
  for (const e of [...(sourceEdges ?? []), ...(targetEdges ?? [])]) {
    if (e.source_idea_id === ideaId) peerIds.add(e.target_idea_id)
    if (e.target_idea_id === ideaId) peerIds.add(e.source_idea_id)
  }

  let connectionContext = ''
  if (peerIds.size > 0) {
    const { data: peers } = await excludePendingDeleteIdeas(
      supabase.from('ideas').select('id, raw_content').in('id', [...peerIds])
    )
    const peerMap = new Map((peers ?? []).map((p) => [p.id, p.raw_content]))
    const edgeLines: string[] = []
    for (const e of [...(sourceEdges ?? []), ...(targetEdges ?? [])]) {
      const peerId = e.source_idea_id === ideaId ? e.target_idea_id : e.source_idea_id
      const content = peerMap.get(peerId)
      if (!content) continue
      const lines = [`- "${content}" (${Math.round((e.strength_score ?? 0) * 100)}%)`]
      const agentInsight = claimInsightForAgents(e)
      if (agentInsight) lines.push(`  ${e.relationship_type ?? 'linked'}: ${agentInsight}`)
      edgeLines.push(lines.join('\n'))
    }
    connectionContext = edgeLines.slice(0, 5).join('\n')
  }

  const thinkerContextRaw = await buildThinkerProfileContextBlock(userId, supabase)
  const { cognitiveMap, linguisticProfile, thoughtEvolution, preferredLanguage, threadContinuityInjection, worldClockInjection } = await fetchThinkerContext(
    supabase,
    userId
  )
  const thinkerContext = `${worldClockInjection}\n\n${thinkerContextRaw}`
  const cognitiveInjection = [
    cognitiveMap ? buildCognitiveMapInjection(cognitiveMap) : null,
    threadContinuityInjection,
  ].filter(Boolean).join('\n\n') || null
  const languageInjection = buildLanguageInjection(linguisticProfile, 'agent_calibrated', preferredLanguage)
  const thoughtEvolutionInjection = buildThoughtEvolutionInjection(
    thoughtEvolution,
    'developer',
    ideaId
  )

  const profileSegments = buildProfileSegments(
    thinkerContext,
    cognitiveInjection,
    languageInjection,
    undefined,
    thoughtEvolutionInjection
  )

  const reasonLine = rejectionReason?.trim()
    ? `Thinker's rejection reason: ${rejectionReason.trim()}`
    : 'Thinker rejected this angle without giving a reason.'

  const t0 = performance.now()
  const msg = await completeWithCalculateTool(
    {
      model: MODEL_DEVELOPER,
      max_tokens: 400,
      system: [
        {
          type: 'text',
          text: `${profileSegments}

You are replacing ONE rejected development angle in an existing development. You must NOT rewrite the opening paragraph or research questions — those are already accepted.

Rules:
- Output exactly ONE new angle to replace the rejected slot (index ${angleIndex + 1} of 3).
- The two KEEP angles below must remain word-for-word identical in meaning and framing — your output is only the replacement for the rejected slot.
- The new angle must be clearly different from the rejected angle. Do not paraphrase or lightly reword it.
- ${reasonLine}
- Rejected angle (do not repeat): "${rejectedAngleText.trim()}"
- One sentence only, same structural role as the rejected angle (support / critique / unexpected — match the slot's purpose in the trio).

Output ONLY valid JSON: {"replacement_angle": string}

${AGENT_CRITICAL_CONSTRAINTS}`,
        },
      ],
      messages: [
        {
          role: 'user',
          content: `Core idea: "${idea.raw_content}"
Themes: ${(idea.themes ?? []).join(', ') || 'none'}

Current three angles (replace ONLY the slot marked [REJECTED]):
1. ${keptAngles[0]}
2. ${keptAngles[1]}
3. ${keptAngles[2]}

Connections for grounding:
${connectionContext || '(none)'}`,
        },
      ],
    },
    'developer'
  )

  console.log(
    `[replaceRejectedAngle] anthropic_ms=${Math.round(performance.now() - t0)} idea=${ideaId} slot=${angleIndex}`
  )

  const text = msg.content.find((b) => b.type === 'text')?.text ?? '{}'
  const clean = cleanModelJsonText(text)
  let parsed: unknown
  try {
    parsed = JSON.parse(clean)
  } catch {
    console.error('[replaceRejectedAngle] failed to parse JSON:', text)
    return null
  }

  const replacement = String((parsed as { replacement_angle?: string }).replacement_angle ?? '').trim()
  if (!replacement) {
    console.error('[replaceRejectedAngle] empty replacement_angle')
    return null
  }

  if (replacement.toLowerCase() === rejectedAngleText.trim().toLowerCase()) {
    console.error('[replaceRejectedAngle] replacement too similar to rejected angle')
    return null
  }

  const newAngles = [...angles]
  newAngles[angleIndex] = replacement

  const handoff = validateDevelopmentHandoff({
    suggested_angles: newAngles,
    opening_paragraph: development.opening_paragraph,
    questions_to_explore: development.questions_to_explore,
  })

  if (!handoff.ok) {
    console.error('[replaceRejectedAngle] handoff validation failed:', handoff.errors.join('; '))
    return null
  }

  const nextVersion = await getNextDevelopmentVersionNumber(supabase, ideaId)
  await markAllDevelopmentsNotLatest(supabase, ideaId)

  const { data: inserted, error: insertError } = await supabase
    .from('developments')
    .insert({
      idea_id: ideaId,
      suggested_angles: handoff.value.suggested_angles.join('\n\n'),
      opening_paragraph: development.opening_paragraph,
      questions_to_explore: development.questions_to_explore,
      generated_at: new Date().toISOString(),
      version_number: nextVersion,
      is_latest: true,
      triggered_score: development.triggered_score,
      triggered_by: 'angle_rejection',
    })
    .select('id, version_number')
    .single()

  if (insertError || !inserted) {
    console.error('[replaceRejectedAngle] insert failed:', insertError)
    return null
  }

  await supabase.from('notifications').insert({
    user_id: userId,
    idea_id: ideaId,
    type: 'new_version',
    message: `${firstName}, Aevron replaced one angle based on your feedback (v${nextVersion})`,
  })

  return { developmentId: inserted.id, versionNumber: inserted.version_number }
}
