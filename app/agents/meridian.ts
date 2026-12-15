import { createClient, SupabaseClient } from '@supabase/supabase-js'
import { completeWithCalculateTool } from '@/lib/calc/tool'
import {
  AGENT_CRITICAL_CONSTRAINTS,
  buildCognitiveMapInjection,
  buildLanguageInjection,
  buildThoughtEvolutionInjection,
  fetchThinkerContext,
} from '@/lib/agents/cognitive-map-context'
import { excludePendingDeleteIdeas } from '@/lib/ideas/active-queries'
import { resolveOutputAgentTarget } from '@/lib/ideas/output-agent-target'
import { cleanModelJsonText } from '@/lib/agents/model-json'

const MODEL = 'claude-sonnet-4-6'

type MeridianPath = 'develop' | 'explore'
type MeridianTrigger = 'user_develop' | 'user_explore'

async function buildWriterContext(userId: string, supabase: SupabaseClient): Promise<string> {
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
}

async function fetchThematicGraphContext(
  userId: string,
  ideaId: string,
  themes: string[],
  supabase: SupabaseClient
): Promise<{
  contextBlock: string
  graphRefs: string[]
  neighbours: Array<{ id: string; raw_content: string; themes: string[] | null }>
}> {
  if (!themes.length) {
    return {
      contextBlock: 'No thematic neighbours found in graph.',
      graphRefs: [],
      neighbours: [],
    }
  }

  const { data: related } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select('id, raw_content, themes, contradiction_flag')
      .eq('user_id', userId)
      .neq('id', ideaId)
      .overlaps('themes', themes)
  )
    .order('created_at', { ascending: false })
    .limit(12)

  const rows = related ?? []
  const graphRefs = rows.map((r) => r.id)
  const contextBlock = rows.length
    ? rows
        .map(
          (r, i) =>
            `${i + 1}. [${(r.themes ?? []).join(', ')}] "${r.raw_content}"${r.contradiction_flag ? ' (contradiction flagged)' : ''}`
        )
        .join('\n')
    : 'No thematic neighbours found in graph.'

  return { contextBlock, graphRefs, neighbours: rows }
}

function parseJsonResponse<T>(text: string): T | null {
  const clean = cleanModelJsonText(text)
  try {
    return JSON.parse(clean) as T
  } catch {
    return null
  }
}

type ExploreOutput = {
  rational_thread: string
  whats_underneath: string
  explorer_bridge: { framing: string; starting_point: string }
}

/** Shown when the graph has no thematic neighbours — never LLM-inferred subtext. */
function buildSparseGraphExploreOutput(): ExploreOutput {
  return {
    rational_thread:
      'The knowledge graph has no thematic neighbours and no stored connections for this idea. ' +
      'Nothing in graph data explains why this thought is appearing now — only this capture exists on this topic.',
    whats_underneath:
      'Insufficient graph evidence to name a deeper pattern from data. ' +
      'Explorer should work from what the thinker states in the session, not from pre-inferred structure or motives.',
    explorer_bridge: {
      framing:
        'This idea is not yet linked to other captures in your graph — Explorer starts from what you bring, not from graph inference.',
      starting_point:
        'Hold only the dilemma the thinker explicitly stated. Do not infer hidden motives, oppositions, or depth the graph does not support.',
    },
  }
}

/** Phrases that indicate rhetorical/psychological invention from raw text, not graph evidence. */
const INVENTED_INTERPRETATION_PATTERNS = [
  /\bstructural shape\b/i,
  /\bpresents as a binary\b/i,
  /\bnamed poles\b/i,
  /\bpoles are not symmetric\b/i,
  /\btension may not be\b/i,
  /\breally about at a deeper\b/i,
  /\bmay not actually be opposites\b/i,
  /\bvalue being attributed\b/i,
  /\bfrom the structural\b/i,
  /\blinguistic\b/i,
  /\brhetorical\b/i,
]

function containsInventedInterpretation(...texts: string[]): boolean {
  const combined = texts.join(' ')
  return INVENTED_INTERPRETATION_PATTERNS.some((re) => re.test(combined))
}

function collectGraphThemes(
  neighbours: Array<{ themes: string[] | null }>
): string[] {
  const set = new Set<string>()
  for (const row of neighbours) {
    for (const t of row.themes ?? []) {
      const trimmed = t.trim()
      if (trimmed.length > 1) set.add(trimmed)
    }
  }
  return [...set]
}

/** Output must cite numbered graph rows or named themes from neighbours — not free-form inference. */
function isGroundedInGraphData(
  output: ExploreOutput,
  neighbourContents: string[],
  neighbourThemes: string[]
): boolean {
  const combined = `${output.rational_thread}\n${output.whats_underneath}`

  if (containsInventedInterpretation(combined, output.explorer_bridge.framing)) {
    return false
  }

  const citesNumberedRow = /\b[1-9]\d*\.\s*\[/.test(combined)
  const citesTheme = neighbourThemes.some(
    (theme) => theme.length > 2 && combined.toLowerCase().includes(theme.toLowerCase())
  )

  const citesNeighbourContent = neighbourContents.some((content) => {
    const words = content
      .toLowerCase()
      .split(/\W+/)
      .filter((w) => w.length >= 6)
    const significant = [...new Set(words)].slice(0, 8)
    return significant.some((w) => combined.toLowerCase().includes(w))
  })

  return citesNumberedRow || citesTheme || citesNeighbourContent
}

function buildRichGraphExplorePrompt(
  rawContent: string,
  contradictionFlag: boolean,
  contextBlock: string,
  graphRefCount: number
): string {
  return `You are Meridian — Agent 3B explore path.

Constraints (non-negotiable):
- Work ONLY with the thematic graph rows listed below — treat them as the complete evidence set
- rational_thread: cite what those rows show (use row numbers, e.g. "1.", and themes in brackets). State absence only if truly empty
- whats_underneath: ONE paragraph naming a pattern visible across those rows only — if you cannot point to multiple rows, say graph evidence is thin and stop
- FORBIDDEN: interpreting the capture's wording, emotional subtext, "structural shape" of the sentence, hidden motives, or oppositions not stated in graph rows
- Never quote the thinker's raw thought back at them
- Never recommend action or resolve the dilemma
- The thinker drives Explorer — you only prepare the entry point

Idea (context only — do not quote or analyze its phrasing): "${rawContent}"
Contradiction flagged on idea: ${contradictionFlag ? 'yes' : 'no'}
Graph rows available: ${graphRefCount}

Thematic graph context (ONLY evidence):
${contextBlock}

Output ONLY valid JSON:
{
  "rational_thread": "<evidence from graph rows only — why this thought fits what is already in the graph>",
  "whats_underneath": "<pattern across graph rows only, or explicit statement that evidence is too thin>",
  "explorer_bridge": {
    "framing": "<one sentence — grounded in graph pattern, not sentence-level reading of the capture>",
    "starting_point": "<tension from graph evidence Explorer should hold first>"
  }
}`
}

function validateExploreOutput(
  output: ExploreOutput,
  graphRefs: string[],
  neighbourContents: string[],
  neighbourThemes: string[]
): { ok: true } | { ok: false; error: string } {
  if (graphRefs.length === 0) {
    return { ok: false, error: 'Explore output must not be LLM-generated without graph refs' }
  }

  if (containsInventedInterpretation(output.whats_underneath, output.explorer_bridge.framing)) {
    return {
      ok: false,
      error: 'whats_underneath or explorer_bridge reads as invented interpretation, not graph evidence',
    }
  }

  if (!isGroundedInGraphData(output, neighbourContents, neighbourThemes)) {
    return {
      ok: false,
      error: 'Explore output is not grounded in thematic graph rows (missing citations)',
    }
  }

  return { ok: true }
}

export async function runMeridian(
  userId: string,
  ideaId: string,
  path: MeridianPath
): Promise<{ ok: boolean; error?: string }> {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  const target = await resolveOutputAgentTarget(supabase, ideaId)
  if (!target) {
    console.error('[meridian] idea not found:', { ideaId, userId })
    return { ok: false, error: 'Idea not found' }
  }
  ideaId = target.ideaId
  const childContextBlock = target.childContextBlock

  const { data: idea, error: ideaError } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select('id, raw_content, status, posture, themes, contradiction_flag')
      .eq('id', ideaId)
      .eq('user_id', userId)
  ).single()

  if (ideaError || !idea) {
    console.error('[meridian] idea not found:', { ideaId, userId, ideaError })
    return { ok: false, error: 'Idea not found' }
  }

  if (idea.status !== 'held') {
    console.error('[meridian] invalid status:', { ideaId, userId, status: idea.status })
    return { ok: false, error: `Idea status is ${idea.status}, expected held` }
  }

  const posture =
    idea.posture === 'closed' || idea.posture === 'seeking'
      ? idea.posture
      : 'seeking' // default for distress-gated held ideas

  try {
  const triggeredBy: MeridianTrigger = path === 'develop' ? 'user_develop' : 'user_explore'
  const writerContext = await buildWriterContext(userId, supabase)
  const { cognitiveMap, linguisticProfile, thoughtEvolution, preferredLanguage, threadContinuityInjection, worldClockInjection } = await fetchThinkerContext(
    supabase,
    userId
  )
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

  const systemSegments = [
    worldClockInjection,
    writerContext,
    childContextBlock,
    cognitiveInjection,
    languageInjection,
    thoughtEvolutionInjection,
    AGENT_CRITICAL_CONSTRAINTS,
  ].filter(Boolean)

  if (path === 'develop') {
    const msg = await completeWithCalculateTool(
      {
        model: MODEL,
        max_tokens: 1200,
        system: systemSegments.map((text) => ({ type: 'text' as const, text: String(text) })),
        messages: [
          {
            role: 'user',
            content: `You are Meridian — Agent 3B develop path.

Develop this as a topic, not as a personal experience.
Develop from the outside — what is this about as a subject.
What broader questions does it touch intellectually.
Do not interpret the personal dimension.
Do not surface emotional content.
Do not reference why the thinker captured this.
Treat this as content, not confession.

Idea: "${idea.raw_content}"

Output ONLY valid JSON:
{"generic_development": "<multi-paragraph intellectual development of the topic>"}`,
          },
        ],
      },
      'meridian'
    )

    const text = msg.content.find((b) => b.type === 'text')?.text ?? '{}'
    const parsed = parseJsonResponse<{ generic_development?: string }>(text)
    if (!parsed?.generic_development?.trim()) {
      return { ok: false, error: 'Failed to parse develop output' }
    }

    const { data: existing } = await supabase
      .from('bridge_developments')
      .select('id, version_number')
      .eq('idea_id', ideaId)
      .eq('is_latest', true)
      .maybeSingle()

    const nextVersion = existing ? existing.version_number + 1 : 1
    if (existing) {
      await supabase
        .from('bridge_developments')
        .update({ is_latest: false })
        .eq('id', existing.id)
    }

    await supabase.from('bridge_developments').insert({
      idea_id: ideaId,
      user_id: userId,
      posture,
      path: 'develop',
      generic_development: parsed.generic_development.trim(),
      triggered_by: triggeredBy,
      version_number: nextVersion,
      is_latest: true,
    })
  } else {
    const themes = idea.themes ?? []
    const { contextBlock, graphRefs, neighbours } = await fetchThematicGraphContext(
      userId,
      ideaId,
      themes,
      supabase
    )

    const neighbourContents = neighbours.map((n) => n.raw_content)
    const neighbourThemes = collectGraphThemes(neighbours)

    let exploreOutput: ExploreOutput

    if (graphRefs.length === 0) {
      exploreOutput = buildSparseGraphExploreOutput()
    } else {
      const msg = await completeWithCalculateTool(
        {
          model: MODEL,
          max_tokens: 1500,
          system: systemSegments.map((text) => ({ type: 'text' as const, text: String(text) })),
          messages: [
            {
              role: 'user',
              content: buildRichGraphExplorePrompt(
                idea.raw_content,
                idea.contradiction_flag ?? false,
                contextBlock,
                graphRefs.length
              ),
            },
          ],
        },
        'meridian'
      )

      const text = msg.content.find((b) => b.type === 'text')?.text ?? '{}'
      const parsed = parseJsonResponse<{
        rational_thread?: string
        whats_underneath?: string
        explorer_bridge?: { framing?: string; starting_point?: string }
      }>(text)

      if (
        !parsed?.rational_thread?.trim() ||
        !parsed?.whats_underneath?.trim() ||
        !parsed?.explorer_bridge?.framing?.trim() ||
        !parsed?.explorer_bridge?.starting_point?.trim()
      ) {
        return { ok: false, error: 'Failed to parse explore output' }
      }

      exploreOutput = {
        rational_thread: parsed.rational_thread.trim(),
        whats_underneath: parsed.whats_underneath.trim(),
        explorer_bridge: {
          framing: parsed.explorer_bridge.framing.trim(),
          starting_point: parsed.explorer_bridge.starting_point.trim(),
        },
      }

      const validation = validateExploreOutput(
        exploreOutput,
        graphRefs,
        neighbourContents,
        neighbourThemes
      )
      if (!validation.ok) {
        console.error('[meridian] explore validation failed:', validation.error)
        return { ok: false, error: validation.error }
      }
    }

    const { data: existing } = await supabase
      .from('bridge_developments')
      .select('id, version_number')
      .eq('idea_id', ideaId)
      .eq('is_latest', true)
      .maybeSingle()

    const nextVersion = existing ? existing.version_number + 1 : 1
    if (existing) {
      await supabase
        .from('bridge_developments')
        .update({ is_latest: false })
        .eq('id', existing.id)
    }

    await supabase.from('bridge_developments').insert({
      idea_id: ideaId,
      user_id: userId,
      posture,
      path: 'explore',
      rational_thread: exploreOutput.rational_thread,
      whats_underneath: exploreOutput.whats_underneath,
      explorer_bridge: exploreOutput.explorer_bridge,
      graph_refs: graphRefs,
      triggered_by: triggeredBy,
      version_number: nextVersion,
      is_latest: true,
    })
  }

  await supabase
    .from('ideas')
    .update({ last_agent_run: new Date().toISOString() })
    .eq('id', ideaId)

  return { ok: true }
  } catch (err) {
    console.error('[meridian] runMeridian failed:', err)
    return { ok: false, error: String(err) }
  }
}
