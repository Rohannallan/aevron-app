import { getAnthropic } from '@/lib/anthropic/client'
import type {
  RetrievedIdea,
  SessionState,
  StaticContextBlock,
} from '@/app/agents/explorer-types'
import type {
  PersonalizationAnchor,
  PersonalizationAnchorKind,
  PersonalizationBundle,
  PersonalizationShape,
  WorldFrame,
} from '@/app/agents/explorer-turn-types'

const HAIKU_MODEL = 'claude-haiku-4-5-20251001'

const SHAPE_LIMITS: Record<
  Exclude<PersonalizationShape, 'calibrated_reply'>,
  { min: number; max: number; includeWorldFrame: boolean }
> = {
  artifact_synthesis: { min: 4, max: 6, includeWorldFrame: true },
  analysis_synthesis: { min: 3, max: 5, includeWorldFrame: true },
  connection_forward: { min: 2, max: 4, includeWorldFrame: true },
  reframe_pivot: { min: 1, max: 2, includeWorldFrame: false },
}

const DELIVER_ANCHOR_SYSTEM = `You extract personalization anchors for an Aevron deliver turn. Output ONLY raw JSON — no markdown.

{
  "world_frame": { "framework": "named method or structure from world knowledge", "rationale": "one sentence why it fits this request" } | null,
  "anchors": [
    { "kind": "capture" | "contradiction" | "persona" | "session_position" | "belief_arc", "label": "3-6 word label", "detail": "one sentence: how this must shape a specific decision inside the deliverable" }
  ]
}

Rules:
- Produce 4-6 anchors. Each must cite SPECIFIC material from the inputs.
- Anchors are authored DECISIONS inside the artifact — not decorative mentions.
- world_frame: external method/structure that organizes the deliverable.
- Never invent captures or history not present in inputs.
- If retrieved ideas exist, at least two anchors must reference them by substance.`

const CONNECTION_ANCHOR_SYSTEM = `You extract graph-forward personalization anchors for an Aevron explore/challenge turn. Output ONLY raw JSON — no markdown.

{
  "world_frame": { "framework": "counterexample lens or framework to sharpen the graph thread", "rationale": "one sentence" } | null,
  "anchors": [
    { "kind": "capture" | "contradiction" | "persona" | "session_position" | "belief_arc", "label": "3-6 word label", "detail": "one sentence: how this must lead the response — arc, contradiction, or connection" }
  ]
}

Rules:
- Produce 2-4 anchors focused on belief arcs, contradictions, returns, and cross-idea connections.
- Graph material must LEAD; world_frame supports but does not replace graph reasoning.
- Never invent history not in inputs.`

const REFRAME_ANCHOR_SYSTEM = `You extract a single graph pivot for an Aevron reframe turn. Output ONLY raw JSON — no markdown.

{
  "world_frame": null,
  "anchors": [
    { "kind": "capture" | "belief_arc" | "session_position", "label": "3-6 word label", "detail": "one sentence: the past capture or arc that IS the reframe pivot" }
  ]
}

Rules:
- Produce 1-2 anchors only. The anchor must be quotable graph history.`

const ANALYSIS_ANCHOR_SYSTEM = `You extract load-bearing anchors for an Aevron analysis_synthesis turn. Output ONLY raw JSON — no markdown.

{
  "world_frame": { "framework": "external method, precedent, or evidence lens", "rationale": "one sentence why it changes a decision" } | null,
  "anchors": [
    { "kind": "capture" | "contradiction" | "persona" | "session_position" | "belief_arc", "label": "3-6 word label", "detail": "one sentence: load-bearing assumption or graph fact — if wrong, analysis collapses" }
  ]
}

Rules:
- Produce 3-5 anchors. Each must be load-bearing — decorative callbacks fail.
- At least one anchor must name a falsifiable assumption or contradiction.
- world_frame: external evidence/method that sharpens the thesis — required when search or prior agent outputs exist.
- Never invent captures or history not present in inputs.`

const VALID_KINDS = new Set<PersonalizationAnchorKind>([
  'capture',
  'contradiction',
  'persona',
  'session_position',
  'belief_arc',
])

function stripFences(text: string): string {
  return text.replace(/```json\n?|\n?```/g, '').trim()
}

function extractJsonObject(text: string): unknown {
  const trimmed = stripFences(text)
  try {
    return JSON.parse(trimmed)
  } catch {
    const start = trimmed.indexOf('{')
    if (start < 0) throw new Error('No JSON object')
    let depth = 0
    let inString = false
    let escaped = false
    for (let i = start; i < trimmed.length; i++) {
      const ch = trimmed[i]
      if (inString) {
        if (escaped) escaped = false
        else if (ch === '\\') escaped = true
        else if (ch === '"') inString = false
        continue
      }
      if (ch === '"') inString = true
      else if (ch === '{') depth++
      else if (ch === '}') {
        depth--
        if (depth === 0) return JSON.parse(trimmed.slice(start, i + 1))
      }
    }
    throw new Error('Unbalanced JSON')
  }
}

function parseAnchor(raw: unknown): PersonalizationAnchor | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  const kind = row.kind
  const label = row.label
  const detail = row.detail
  if (
    typeof kind !== 'string' ||
    !VALID_KINDS.has(kind as PersonalizationAnchorKind) ||
    typeof label !== 'string' ||
    label.trim().length === 0 ||
    typeof detail !== 'string' ||
    detail.trim().length === 0
  ) {
    return null
  }
  return { kind: kind as PersonalizationAnchorKind, label: label.trim(), detail: detail.trim() }
}

function parseWorldFrame(raw: unknown): WorldFrame | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  if (typeof row.framework !== 'string' || typeof row.rationale !== 'string') return null
  if (!row.framework.trim() || !row.rationale.trim()) return null
  return { framework: row.framework.trim(), rationale: row.rationale.trim() }
}

function parseBundle(raw: unknown, minAnchors: number, maxAnchors: number): PersonalizationBundle | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  if (!Array.isArray(row.anchors)) return null
  const anchors = row.anchors.map(parseAnchor).filter((a): a is PersonalizationAnchor => a != null)
  if (anchors.length < minAnchors) return null
  return {
    anchors: anchors.slice(0, maxAnchors),
    world_frame: parseWorldFrame(row.world_frame),
  }
}

function anchorSystemForShape(shape: PersonalizationShape): string | null {
  if (shape === 'artifact_synthesis') return DELIVER_ANCHOR_SYSTEM
  if (shape === 'analysis_synthesis') return ANALYSIS_ANCHOR_SYSTEM
  if (shape === 'connection_forward') return CONNECTION_ANCHOR_SYSTEM
  if (shape === 'reframe_pivot') return REFRAME_ANCHOR_SYSTEM
  return null
}

function inferConnectionWorldFrame(message: string): WorldFrame {
  if (/mirror|expand|loss function/i.test(message)) {
    return {
      framework: 'Optimization objective / reference-point critique',
      rationale: 'Stress-tests whether adaptation differs from mirroring without an external reference.',
    }
  }
  if (/analogy|same for|sequence/i.test(message)) {
    return {
      framework: 'Cross-domain analogy validity check',
      rationale: 'Separates surface similarity from load-bearing inferential bridges.',
    }
  }
  return {
    framework: 'Steel-man then counterexample',
    rationale: 'Sharpens graph-grounded claims with external challenge without replacing personal history.',
  }
}

/** Coerce prompt fields. Objects/arrays become '' so .trim never throws. */
function asText(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return ''
}

function truncate(value: unknown, max = 120): string {
  const t = asText(value).trim()
  if (!t) return ''
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`
}

function inferWorldFrame(message: string): WorldFrame {
  const lower = message.toLowerCase()
  if (/\b(month|week|day)\s+plan\b|\b10[- ]day\b|\bdaily\b/.test(lower)) {
    return {
      framework: 'Spaced deliberate practice with bottleneck identification',
      rationale: 'Structures phased skill-building plans where constraints and feedback loops are explicit.',
    }
  }
  if (/\bcampaign\b|\bgtm\b|\bgo[- ]to[- ]market\b/.test(lower)) {
    return {
      framework: 'Campaign architecture (strategy → channels → execution cadence)',
      rationale: 'Separates positioning, channel logic, and operational sequencing for go-to-market work.',
    }
  }
  if (/\bstrategy\b|\bpositioning\b|\broadmap\b/.test(lower)) {
    return {
      framework: 'Jobs-to-be-done / strategic choice cascade',
      rationale: 'Forces explicit tradeoffs and sequencing instead of undifferentiated feature lists.',
    }
  }
  return {
    framework: 'Structured artifact decomposition',
    rationale: 'Breaks the request into phased, decision-bearing sections rather than generic advice.',
  }
}

function derivePersonalizationAnchorsFallback(params: {
  message: string
  state: SessionState
  staticContext: StaticContextBlock
  retrievedIdeas: RetrievedIdea[]
  shape: Exclude<PersonalizationShape, 'calibrated_reply'>
}): PersonalizationBundle {
  const message = asText(params.message)
  const { state, staticContext, retrievedIdeas } = params
  const limits = SHAPE_LIMITS[params.shape] ?? SHAPE_LIMITS.connection_forward
  const anchors: PersonalizationAnchor[] = []

  for (const idea of retrievedIdeas.slice(0, 2)) {
    const label = truncate(idea.content, 40)
    if (!label) continue
    anchors.push({
      kind: 'capture',
      label,
      detail: `Use this capture to choose a concrete example, exercise, or constraint inside the deliverable — not as a passing mention.`,
    })
  }

  for (const contradiction of state.contradictions_flagged.slice(0, 2)) {
    const detail = truncate(contradiction, 100)
    if (!detail) continue
    anchors.push({
      kind: 'contradiction',
      label: 'Session contradiction',
      detail: `Design around or explicitly address: ${detail}`,
    })
  }

  for (const position of state.positions_taken.slice(0, 2)) {
    const detail = truncate(position, 100)
    if (!detail) continue
    anchors.push({
      kind: 'session_position',
      label: 'Position taken',
      detail: `Instantiate recommendations respecting: ${detail}`,
    })
  }

  const profile = staticContext.thinker_profile ?? staticContext.writer_profile
  if (profile?.founder_constraint) {
    anchors.push({
      kind: 'persona',
      label: 'Founder constraint',
      detail: `Shape scope and pacing around their constraint: ${profile.founder_constraint}`,
    })
  } else if (profile?.founder_primary_goal) {
    anchors.push({
      kind: 'persona',
      label: 'Primary goal',
      detail: `Orient the deliverable toward: ${profile.founder_primary_goal}`,
    })
  } else if (profile?.persona) {
    anchors.push({
      kind: 'persona',
      label: 'Persona',
      detail: `Calibrate tone and stakes for a ${profile.persona} thinker.`,
    })
  }

  const coreIdea = truncate(staticContext.idea_content, 80)
  if (coreIdea) {
    anchors.push({
      kind: 'capture',
      label: 'Session core idea',
      detail: `Ground the artifact in their core idea: "${coreIdea}"`,
    })
  }

  if (anchors.length < limits.min && staticContext.connected_ideas.length > 0) {
    const connectedLabel = truncate(staticContext.connected_ideas[0]?.content, 80)
    if (connectedLabel) {
      anchors.push({
        kind: 'belief_arc',
        label: 'Connected idea',
        detail: `Pull a specific exercise or example from: "${connectedLabel}"`,
      })
    }
  }

  const deduped = anchors.filter(
    (anchor, index, list) =>
      list.findIndex((a) => a.label === anchor.label && a.detail === anchor.detail) === index
  )

  while (deduped.length < limits.min) {
    deduped.push({
      kind: 'session_position',
      label: 'Entry angle',
      detail: `Tie material directly to the session entry: "${truncate(message, 80)}"`,
    })
    if (deduped.length >= limits.min) break
  }

  const world_frame =
    params.shape === 'artifact_synthesis'
      ? inferWorldFrame(message)
      : params.shape === 'analysis_synthesis' || params.shape === 'connection_forward'
        ? inferConnectionWorldFrame(message)
        : null

  return {
    anchors: deduped.slice(0, limits.max),
    world_frame: limits.includeWorldFrame ? world_frame : null,
  }
}

function formatStaticPersona(staticContext: StaticContextBlock): string {
  const p = (staticContext.thinker_profile ?? staticContext.writer_profile)
  const lines = [
    p.persona ? `persona: ${p.persona}` : null,
    p.founder_stage ? `founder_stage: ${p.founder_stage}` : null,
    p.founder_primary_goal ? `founder_primary_goal: ${p.founder_primary_goal}` : null,
    p.founder_constraint ? `founder_constraint: ${p.founder_constraint}` : null,
    p.thinking_phase ? `thinking_phase: ${p.thinking_phase}` : null,
    p.top_themes?.length ? `themes: ${p.top_themes.slice(0, 5).join(', ')}` : null,
  ].filter(Boolean)
  return lines.length > 0 ? lines.join('\n') : '(minimal persona)'
}

export function serializePersonalizationBundle(
  bundle: PersonalizationBundle,
  shape: PersonalizationShape
): string {
  const header =
    shape === 'artifact_synthesis'
      ? 'DUAL-SOURCE SYNTHESIS (mandatory for this deliver turn)'
      : shape === 'analysis_synthesis'
        ? 'ANALYSIS SYNTHESIS (mandatory — load-bearing graph + falsifiers)'
      : shape === 'connection_forward'
        ? 'GRAPH-FORWARD PERSONALIZATION (mandatory for this explore/challenge turn)'
        : 'GRAPH PIVOT (mandatory for this reframe turn)'

  const lines: string[] = [
    header,
    '',
    shape === 'artifact_synthesis'
      ? 'World knowledge supplies structure and method. Graph and persona supply every non-trivial choice inside the artifact.'
      : shape === 'analysis_synthesis'
        ? 'Graph thesis and load-bearing assumptions lead. World evidence and prior agent work sharpen — never replace graph reasoning.'
      : shape === 'connection_forward'
        ? 'Graph history leads this response. World knowledge sharpens after graph material — never replaces it.'
        : 'The anchor below IS the reframe — quote their capture, then pivot.',
    'If removing these anchors would leave an interchangeable response, the turn has failed.',
    '',
  ]

  if (bundle.world_frame) {
    lines.push('WORLD FRAME')
    lines.push(`Framework: ${bundle.world_frame.framework}`)
    lines.push(`Why: ${bundle.world_frame.rationale}`)
    lines.push('')
  }

  const anchorLabel =
    shape === 'artifact_synthesis'
      ? 'each must shape a specific decision in the artifact body'
      : shape === 'analysis_synthesis'
        ? 'each must be load-bearing — remove any and the analysis collapses'
      : shape === 'connection_forward'
        ? 'each must lead the reasoning (arc, contradiction, connection)'
        : 'must be the pivot of the reframe'

  lines.push(
    `PERSONALIZATION ANCHORS (${bundle.anchors.length} required — ${anchorLabel})`
  )
  bundle.anchors.forEach((anchor, i) => {
    lines.push(`${i + 1}. [${anchor.kind}] ${anchor.label} — ${anchor.detail}`)
  })

  return lines.join('\n')
}

export function appendPersonalizationToTurnPlan(
  turnInstructions: string,
  bundle: PersonalizationBundle,
  shape: PersonalizationShape
): string {
  return `${turnInstructions}\n\n${serializePersonalizationBundle(bundle, shape)}`
}

/** Count how many anchors have signal in generated output (for regression gates). */
export function countAnchorHits(output: string, anchors: PersonalizationAnchor[]): number {
  const lower = output.toLowerCase()
  let hits = 0
  for (const anchor of anchors) {
    const tokens = `${anchor.label} ${anchor.detail}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 4)
    const unique = [...new Set(tokens)].slice(0, 6)
    if (unique.some((token) => lower.includes(token))) hits++
  }
  return hits
}

export async function derivePersonalizationAnchors(params: {
  message: string
  state: SessionState
  staticContext: StaticContextBlock
  retrievedIdeas: RetrievedIdea[]
  shape: Exclude<PersonalizationShape, 'calibrated_reply'>
}): Promise<PersonalizationBundle> {
  const { message, state, staticContext, retrievedIdeas, shape } = params
  const limits = SHAPE_LIMITS[shape]
  const system = anchorSystemForShape(shape)
  if (!system) return derivePersonalizationAnchorsFallback(params)

  const requestLabel =
    shape === 'artifact_synthesis'
      ? 'DELIVERABLE REQUEST'
      : shape === 'analysis_synthesis'
        ? 'ANALYSIS REQUEST'
      : shape === 'connection_forward'
        ? 'EXPLORE/CHALLENGE MESSAGE'
        : 'REFRAME MESSAGE'

  const userBlock = [
    `${requestLabel}:\n${message}`,
    '',
    `SESSION ENTRY:\n"${staticContext.idea_content || '(free exploration)'}"`,
    '',
    `POSITIONS TAKEN:\n${
      state.positions_taken.length > 0
        ? state.positions_taken.map((p) => `- ${p}`).join('\n')
        : '(none)'
    }`,
    '',
    `FLAGGED CONTRADICTIONS:\n${
      state.contradictions_flagged.length > 0
        ? state.contradictions_flagged.map((c) => `- ${c}`).join('\n')
        : '(none)'
    }`,
    '',
    `RETRIEVED IDEAS:\n${
      retrievedIdeas.length > 0
        ? retrievedIdeas.map((idea, i) => `${i + 1}. "${idea.content}"`).join('\n')
        : '(none)'
    }`,
    '',
    `CONNECTED IDEAS (session open):\n${
      staticContext.connected_ideas.length > 0
        ? staticContext.connected_ideas
            .slice(0, 5)
            .map((idea, i) => `${i + 1}. "${idea.content}"`)
            .join('\n')
        : '(none)'
    }`,
    '',
    `PERSONA:\n${formatStaticPersona(staticContext)}`,
  ].join('\n')

  try {
    const response = await getAnthropic().messages.create({
      model: HAIKU_MODEL,
      max_tokens: 600,
      system,
      messages: [{ role: 'user', content: userBlock }],
    })

    const text = response.content
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('')

    const parsed = parseBundle(extractJsonObject(text), limits.min, limits.max)
    if (parsed) {
      if (!parsed.world_frame && limits.includeWorldFrame) {
        parsed.world_frame =
          shape === 'artifact_synthesis'
            ? inferWorldFrame(message)
            : inferConnectionWorldFrame(message)
      }
      return parsed
    }
  } catch (error) {
    console.error('[explorer-personalization-anchors] failed:', error)
  }

  return derivePersonalizationAnchorsFallback(params)
}

const EMPTY_PERSONALIZATION_BUNDLE: PersonalizationBundle = {
  anchors: [],
  world_frame: null,
}

/** Deterministic fallback for tests and when Haiku fails. Must not throw. */
export function derivePersonalizationAnchorsHeuristic(params: {
  message: string
  state: SessionState
  staticContext: StaticContextBlock
  retrievedIdeas: RetrievedIdea[]
  shape?: Exclude<PersonalizationShape, 'calibrated_reply'>
}): PersonalizationBundle {
  try {
    return derivePersonalizationAnchorsFallback({
      ...params,
      shape: params.shape ?? 'artifact_synthesis',
    })
  } catch (error) {
    console.warn('[explorer-personalization-anchors] heuristic failed:', error)
    return EMPTY_PERSONALIZATION_BUNDLE
  }
}
