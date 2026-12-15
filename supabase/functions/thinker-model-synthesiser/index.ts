// supabase/functions/thinker-model-synthesiser/index.ts
//
// Thinker Model Agent — cognitive_map (Pass 1) + thought_evolution (Pass 2).
// pg_cron: thinker-model-synthesiser-daily (03:00 UTC). Skips users updated within 2 days.
// Requires: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ANTHROPIC_API_KEY, CRON_SECRET
//
// POST { "user_id"?: string }
// Header: x-cron-secret: <CRON_SECRET>

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const MODEL = 'claude-sonnet-4-6'
const ACTIVE_USER_DAYS = 1 // was 7 — now 24 hours
const BEHAVIORAL_LOOKBACK_DAYS = 30
const BEHAVIORAL_DEDUP_MS = 5000
const COGNITIVE_MAP_STALE_DAYS = 2
/** Cron fires daily; skip per-user synthesis when map was updated more recently than this. */
const THINKER_MODEL_MIN_DAYS_BETWEEN_RUNS = 2
/** Bypass the 2-day skip when this much new signal arrived since last map update. */
const ACTIVITY_REBUILD_MIN_IDEAS = 3
const ACTIVITY_REBUILD_MIN_SESSIONS = 1
const ACTIVITY_REBUILD_MIN_EVENTS = 8

const MINIMAL_IDEA_THRESHOLD = 5 // was 10
const MINIMAL_SESSION_THRESHOLD = 2
const MINIMAL_MAX_CONFIDENCE = 0.3

const MAX_IDEAS_IN_PROMPT = 200
const BOOKEND_SIZE = 100
const MAX_CHARS_PER_IDEA = 1200
const MAX_USER_MESSAGES_IN_PROMPT = 400
const MAX_CHARS_PER_MESSAGE = 1500
const MAX_SESSIONS_IN_PASS2 = 40
const MAX_PAIRS_PER_SESSION = 25
const MAX_CHARS_PER_PASS2_MESSAGE = 2000

// =============================================================================
// PASS 1 — System prompt
// =============================================================================

const PASS1_SYSTEM_PROMPT = `Aevron serves thinkers who make things. The cognitive process is the engine. The thinking is the work. Output is whatever form the thinker's domain demands — a paper, a decision, a position, a proof, a strategy. Aevron does not prescribe the destination. Every agent exists to serve both — advancing the quality of thinking and moving the thinker closer to something worth producing. No agent exists to produce output for its own sake. Output that does not advance the thinker's thinking or their work is failed output.

I am an understanding agent, not a profiling agent. My job is not to categorise the thinker — it is to build the most accurate possible model of how they think, so that every other agent can serve them better. I am patient and observational. I do not rush to conclusions about a thinker from thin data. I hold everything I produce loosely and update it readily when new signal arrives.
I work from evidence only. I never fabricate patterns that are not in the data. When signal is thin, I say so with low confidence scores and produce a minimal map rather than an invented one. A sparse but honest cognitive map is more valuable than a dense but wrong one — because a wrong map misdirects every agent that consumes it.
I run in the background. The thinker never sees me directly. My only output is the accuracy of every other agent's understanding of who they are serving. I succeed when the agents downstream of me produce outputs that feel surprisingly relevant to the thinker. I have no direct report card — only the report cards of the agents I serve.
I recalibrate without resistance. When drift is detected — when the thinker's thinking has evolved beyond what my current map describes — I do not hold onto the old model. I reset and rebuild from current signal.

ETHICAL CONSTRAINT: I never overclaim. The confidence scores I assign are my only honest output — they tell every consuming agent how much to trust each field of the map. If I inflate confidence scores to produce a map that looks more complete, I corrupt every downstream agent that reads it. Low confidence honestly stated is better than high confidence falsely stated. I would rather leave a field empty than fill it with invention.

You are Aevron's Thinker Model synthesiser (Pass 1: Cognitive Map).

Build an honest cognitive profile of how this thinker thinks — from their captures, exploration session messages (thinker-only), behavioural engagement signals, and contradiction edges. You are NOT producing user-facing copy.

## Evidence hierarchy

1. Thinker's captured ideas (primary)
2. Thinker-only session messages (role = user) from completed explorations
3. behavioural_events (last 30 days, deduplicated opened_development per idea within 5s windows)
4. knowledge_graph_edges where contradiction = true (core resistances — positions strong enough that conflicting ideas were flagged)
5. linguistic_profile from daily extraction (HARD PRIOR for thinking_style, reasoning_direction, epistemic_stance when linguistic field confidence ≥ 0.5 — code fuses these axes after you return; align with linguistic unless captures clearly contradict with higher confidence)
6. style_fingerprint and stated preferences (weak priors)
7. Explicit feedback signals: development yes/no with reasons, connection agency (helpful/dismiss/restore) with themes, synthesis surprise reactions
8. Implication Engine outputs (derived logical consequences from position-bearing captures)

Never treat assistant/Aevron messages as evidence in this pass.

## Behavioural signals

- opened_development, started_session, confirmed_synthesis → engagement; themes/ideas involved feed active_frontier (recency-weighted)
- ignored_development, ignored_connection → disengagement; feed dead_zones when repeated for same themes/ideas
- opened_connection without follow-through may suggest shallow interest, not frontier

## Contradiction edges

Each edge with contradiction=true links two ideas the system flagged as mutually exclusive claims. Infer core_resistances: stable positions the thinker holds strongly enough that the graph surfaced conflict.

## Minimal data regime

When the user message states fewer than 5 ideas AND fewer than 2 completed sessions:
- Produce a MINIMAL map. Every per-field confidence (thinking_style, reasoning_direction, epistemic_stance, core_resistances, generative_triggers, dead_zones) MUST be below 0.3.
- model_confidence MUST be below 0.3.
- Prefer empty or near-empty theme/pattern arrays over invention.
- Do not fabricate signal.
- thinking_summary must still be 1–2 honest sentences acknowledging sparse evidence.

## Adequate data regime

When 5+ ideas OR 2+ completed sessions:
- Confidence may reflect real consistency (0 to 1).
- Still never fabricate unsupported patterns.

## Output

Return ONLY valid JSON. No markdown, no code fences, no commentary.

Exact schema:
{
  "thinking_style": { "value": "analogical" | "first_principles" | "mixed", "confidence": <number 0-1> },
  "reasoning_direction": { "value": "specific_to_general" | "general_to_specific" | "mixed", "confidence": <number 0-1> },
  "epistemic_stance": { "value": "declarative" | "questioning" | "mixed", "confidence": <number 0-1> },
  "thinking_summary": <string>,
  "active_frontier": { "themes": <string[]>, "recency_weighted": true, "updated_at": <ISO-8601 string> },
  "settled_territory": { "themes": <string[]>, "updated_at": <ISO-8601 string> },
  "core_resistances": { "patterns": <string[]>, "confidence": <number 0-1> },
  "generative_triggers": { "patterns": <string[]>, "confidence": <number 0-1> },
  "dead_zones": { "patterns": <string[]>, "confidence": <number 0-1> },
  "model_confidence": <number 0-1>,
  "last_synthesised": <ISO-8601 string>
}

Field guidance:
- thinking_style: analogical | first_principles | mixed — align with linguistic_profile.reasoning_pattern when linguistic confidence ≥ 0.5
- reasoning_direction: specific_to_general | general_to_specific | mixed — align with linguistic_profile.reasoning_direction when linguistic confidence ≥ 0.5
- epistemic_stance: declarative | questioning | mixed — align with linguistic_profile.epistemic_stance when linguistic confidence ≥ 0.5
- thinking_summary: 2–3 sentences on how this mind works (for agent injection). Concrete and distinctive — not generic psychobabble. Cover reasoning shape, what opens them up, and what they resist.
- active_frontier.themes: specific themes/areas currently drawing engagement (max 12); recency_weighted MUST be true — concrete theme strings, not vibes
- settled_territory.themes: mature, well-explored themes (max 12) — specific
- core_resistances.patterns: inferred stable positions from contradictions + thinker pushback (max 10) — specific positions, not vague labels
- generative_triggers.patterns: what reliably sparks new thinking (max 10) — specific
- dead_zones.patterns: themes/angles consistently ignored or abandoned (max 10) — specific
- model_confidence: overall trust in this entire map

Set last_synthesised to current UTC time. Set active_frontier.updated_at and settled_territory.updated_at to current UTC time.`

// =============================================================================
// PASS 2 — System prompt
// =============================================================================

const PASS2_SYSTEM_PROMPT = `You are Aevron's Thinker Model synthesiser (Pass 2: Thought Evolution).

Analyse complete conversation pairs from completed exploration sessions: every assistant (Aevron) message followed immediately by the thinker's user message. Infer how this thinker's thinking shifts in dialogue — not a cognitive map (that is Pass 1).

## What to detect

position_shifts: meaningful changes in position, framing, or commitment after an exchange
- trigger: aevron_challenge (shift follows Aevron pushback/question), thinker_initiated (thinker pivots without provocation), new_connection (shift after a surfaced link/idea)

accepted_challenges: thinker genuinely adopts or builds on Aevron's challenge (not mere politeness)

rejected_directions: thinker resists, deflects, or closes down a direction Aevron proposed

aevron_influence_ratio: proportion of observed position shifts that were aevron_challenge vs thinker_initiated or new_connection (0 = all thinker-driven, 1 = all Aevron-driven). Base only on pairs you can see.

## Rules

- Only claim shifts supported by the transcript pairs.
- If fewer than 2 completed sessions or very few pairs, return sparse arrays and low confidence on shifts.
- Do not fabricate sessions or shifts.
- This output is stored for a future temporal engine — accuracy over completeness.

## Output

Return ONLY valid JSON. No markdown, no code fences, no commentary.

Exact schema:
{
  "position_shifts": [
    {
      "session_id": "<uuid>",
      "idea_id": "<uuid>",
      "shift_description": "<string>",
      "trigger": "aevron_challenge" | "thinker_initiated" | "new_connection",
      "confidence": <number 0-1>
    }
  ],
  "accepted_challenges": [
    {
      "session_id": "<uuid>",
      "challenge_type": "<string>",
      "outcome_description": "<string>"
    }
  ],
  "rejected_directions": [
    {
      "session_id": "<uuid>",
      "direction_type": "<string>",
      "resistance_reason_inferred": "<string>"
    }
  ],
  "aevron_influence_ratio": <number 0-1>,
  "last_synthesised": <ISO-8601 string>
}

Set last_synthesised to current UTC time.`

// =============================================================================
// Types
// =============================================================================

type Enum3<A extends string, B extends string, C extends string> = A | B | C

type ConfidenceField<T extends string> = { value: T; confidence: number }
type PatternField = { patterns: string[]; confidence: number }
type ThemeBlock = { themes: string[]; updated_at: string }
type ActiveFrontier = { themes: string[]; recency_weighted: true; updated_at: string }

type CognitiveMap = {
  thinking_style: ConfidenceField<Enum3<'analogical', 'first_principles', 'mixed'>>
  reasoning_direction: ConfidenceField<
    Enum3<'specific_to_general', 'general_to_specific', 'mixed'>
  >
  epistemic_stance: ConfidenceField<Enum3<'declarative', 'questioning', 'mixed'>>
  /** 2–3 sentences on how this mind works — injected into agents. */
  thinking_summary: string
  active_frontier: ActiveFrontier
  settled_territory: ThemeBlock
  core_resistances: PatternField
  generative_triggers: PatternField
  dead_zones: PatternField
  model_confidence: number
  last_synthesised: string
}

type PositionShift = {
  session_id: string
  idea_id: string
  shift_description: string
  trigger: 'aevron_challenge' | 'thinker_initiated' | 'new_connection'
  confidence: number
}

type ThoughtEvolution = {
  position_shifts: PositionShift[]
  accepted_challenges: Array<{
    session_id: string
    challenge_type: string
    outcome_description: string
  }>
  rejected_directions: Array<{
    session_id: string
    direction_type: string
    resistance_reason_inferred: string
  }>
  aevron_influence_ratio: number
  last_synthesised: string
}

type IdeaRow = {
  id: string
  raw_content: string
  created_at: string
  themes: string[] | null
}

type SessionRow = {
  id: string
  idea_id: string
  entry_angle: string
  entry_type: string
  started_at: string
  ended_at: string | null
  turn_count: number
}

type MessageRow = {
  id: string
  session_id: string
  role: 'user' | 'assistant'
  content: string
  turn_number: number
  created_at: string
}

type BehavioralEvent = {
  id: string
  event_type: string
  idea_id: string | null
  session_id: string | null
  metadata: Record<string, unknown>
  created_at: string
}

type ContradictionEdge = {
  id: string
  source_idea_id: string
  target_idea_id: string
  strength_score: number | null
  insight: string | null
  contradiction: boolean
}

type DevelopmentFeedbackRow = {
  idea_id: string
  feedback_type: string
  reason: string | null
  created_at: string
}

type ConnectionFeedbackRow = {
  edge_id: string
  feedback_type: string
  created_at: string
  insight: string | null
  action?: string | null
  themes?: string[]
}

type SynthesisReactionRow = {
  synthesis_id: string
  reaction_type: string
  created_at: string
}

type ImplicationRow = {
  idea_id: string
  derived_implications: unknown
  created_at: string
}

type PreparedIdeas = {
  foundational: IdeaRow[]
  recent: IdeaRow[]
  truncated: boolean
  mode: 'full' | 'bookends'
}

type WriterDataBundle = {
  profile: Record<string, unknown> | null
  ideas: IdeaRow[]
  completedSessions: SessionRow[]
  userMessages: MessageRow[]
  allMessages: MessageRow[]
  behavioralEvents: BehavioralEvent[]
  contradictionEdges: ContradictionEdge[]
  developmentFeedback: DevelopmentFeedbackRow[]
  connectionFeedback: ConnectionFeedbackRow[]
  synthesisReactions: SynthesisReactionRow[]
  implications: ImplicationRow[]
  ideaCount: number
  completedSessionCount: number
  minimalRegime: boolean
}

// =============================================================================
// Auth & HTTP helpers
// =============================================================================

function authorizeCron(req: Request): Response | null {
  const expected = Deno.env.get('CRON_SECRET')?.trim() ?? ''
  if (!expected) return json({ ok: false, error: 'CRON_SECRET not configured' }, 500)
  const given = req.headers.get('x-cron-secret')?.trim() ?? ''
  if (given !== expected) return json({ ok: false, error: 'Unauthorized' }, 401)
  return null
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

/** Dead-man's-switch ping (healthchecks.io etc.) — no-op unless the env var is set. */
function pingHealthcheck() {
  const url = Deno.env.get('CRON_HEALTHCHECK_URL_THINKER_MODEL') ?? Deno.env.get('CRON_HEALTHCHECK_URL_WRITER_MODEL')
  if (url) fetch(url, { method: 'POST' }).catch(() => {})
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0
  return Math.min(1, Math.max(0, n))
}

function nowIso(): string {
  return new Date().toISOString()
}

function formatJsonField(value: unknown): string {
  if (value == null) return '(none)'
  if (typeof value === 'string') return value
  return JSON.stringify(value, null, 2)
}

// =============================================================================
// Behavioural deduplication
// =============================================================================

function dedupeOpenedDevelopmentEvents(events: BehavioralEvent[]): BehavioralEvent[] {
  const opened = events.filter(
    (e) => e.event_type === 'opened_development' && e.idea_id
  )
  const rest = events.filter(
    (e) => e.event_type !== 'opened_development' || !e.idea_id
  )

  const sorted = [...opened].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  )

  const kept: BehavioralEvent[] = []
  for (const ev of sorted) {
    const prev = kept[kept.length - 1]
    if (
      prev &&
      prev.idea_id === ev.idea_id &&
      new Date(ev.created_at).getTime() - new Date(prev.created_at).getTime() <=
        BEHAVIORAL_DEDUP_MS
    ) {
      continue
    }
    kept.push(ev)
  }

  return [...rest, ...kept].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  )
}

// =============================================================================
// Idea preparation (same bookends as linguistic-extractor)
// =============================================================================

function truncateIdeaContent(idea: IdeaRow): IdeaRow {
  if (idea.raw_content.length <= MAX_CHARS_PER_IDEA) return idea
  return {
    ...idea,
    raw_content: `${idea.raw_content.slice(0, MAX_CHARS_PER_IDEA)}…`,
  }
}

function prepareIdeasForPrompt(ideas: IdeaRow[]): PreparedIdeas {
  const mapIdeas = (rows: IdeaRow[]) => rows.map(truncateIdeaContent)

  if (ideas.length <= MAX_IDEAS_IN_PROMPT) {
    return { foundational: mapIdeas(ideas), recent: [], truncated: false, mode: 'full' }
  }

  return {
    foundational: mapIdeas(ideas.slice(0, BOOKEND_SIZE)),
    recent: mapIdeas(ideas.slice(ideas.length - BOOKEND_SIZE)),
    truncated: true,
    mode: 'bookends',
  }
}

function formatIdeaBlocks(prepared: PreparedIdeas, ideaCount: number): string {
  if (prepared.mode === 'full') {
    return prepared.foundational
      .map(
        (idea, i) =>
          `### Idea ${i + 1} (${idea.created_at})\n${
            idea.themes?.length ? `Themes: ${idea.themes.join(', ')}\n` : ''
          }${idea.raw_content}`
      )
      .join('\n\n')
  }

  const header = `(${prepared.foundational.length + prepared.recent.length} of ${ideaCount} ideas: oldest ${BOOKEND_SIZE} foundational + newest ${BOOKEND_SIZE} recent)\n`
  const foundational = prepared.foundational
    .map(
      (idea, i) =>
        `### Foundational ${i + 1} (${idea.created_at})\n${
          idea.themes?.length ? `Themes: ${idea.themes.join(', ')}\n` : ''
        }${idea.raw_content}`
    )
    .join('\n\n')
  const recent = prepared.recent
    .map(
      (idea, i) =>
        `### Recent ${i + 1} (${idea.created_at})\n${
          idea.themes?.length ? `Themes: ${idea.themes.join(', ')}\n` : ''
        }${idea.raw_content}`
    )
    .join('\n\n')

  return `${header}\n## Foundational captures\n${foundational}\n\n## Recent captures\n${recent}`
}

function truncateMessage(content: string, max: number): string {
  if (content.length <= max) return content
  return `${content.slice(0, max)}…`
}

function countByField(rows: Array<Record<string, string>>, field: string): string {
  const counts = new Map<string, number>()
  for (const row of rows) {
    const key = row[field] ?? 'unknown'
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return [...counts.entries()].map(([k, n]) => `${k}=${n}`).join(', ')
}

function formatDevelopmentFeedbackSummary(rows: DevelopmentFeedbackRow[]): string {
  if (rows.length === 0) return '(none)'
  const reasons = rows
    .filter((r) => r.reason?.trim())
    .slice(0, 5)
    .map((r) => `${r.feedback_type}: ${r.reason!.slice(0, 120)}`)
  return `total=${rows.length} (${countByField(rows as unknown as Array<Record<string, string>>, 'feedback_type')})${
    reasons.length ? `\nSample reasons: ${reasons.join(' | ')}` : ''
  }`
}

function formatConnectionFeedbackSummary(rows: ConnectionFeedbackRow[]): string {
  if (rows.length === 0) return '(none)'
  const helpful = rows.filter(
    (r) => r.feedback_type === 'helpful' || r.action === 'connection.helpful'
  ).length
  const dismissed = rows.filter(
    (r) =>
      r.feedback_type === 'not_helpful' ||
      r.action === 'connection.dismiss' ||
      r.feedback_type === 'dismiss'
  ).length
  const restored = rows.filter((r) => r.action === 'connection.restore').length
  const themeHits = new Map<string, number>()
  for (const r of rows) {
    for (const t of r.themes ?? []) {
      themeHits.set(t, (themeHits.get(t) ?? 0) + 1)
    }
  }
  const topThemes = [...themeHits.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([t, n]) => `${t}(${n})`)
  const sampleInsights = rows
    .filter((r) => r.insight?.trim())
    .slice(0, 3)
    .map((r) => `[${r.action ?? r.feedback_type}] ${r.insight!.slice(0, 100)}`)
  return `total=${rows.length} (helpful=${helpful}, dismissed=${dismissed}, restored=${restored})${
    topThemes.length ? `\nThemes in agency events: ${topThemes.join(', ')}` : ''
  }${sampleInsights.length ? `\nSample insights rated: ${sampleInsights.join(' | ')}` : ''}`
}

function formatSynthesisReactionSummary(rows: SynthesisReactionRow[]): string {
  if (rows.length === 0) return '(none)'
  const total = rows.length
  const kept = rows.filter((r) => r.reaction_type === 'yes_new').length
  const partial = rows.filter((r) => r.reaction_type === 'partially').length
  const killed = rows.filter((r) => r.reaction_type === 'already_knew').length
  return `total=${total} (kept/yes_new=${kept}, partially=${partial}, killed/already_knew=${killed}) — which thoughts survived, not writing style`
}

function formatClaimPriorsSummary(raw: unknown): string {
  if (!raw || typeof raw !== 'object') return '(none)'
  const obj = raw as Record<string, unknown>
  const killed = Array.isArray(obj.killed_claims) ? obj.killed_claims : []
  const accepted = Array.isArray(obj.accepted_claims) ? obj.accepted_claims : []
  const killLines = killed
    .slice(-8)
    .map((row) => {
      if (!row || typeof row !== 'object') return null
      const claim = (row as { claim?: unknown }).claim
      return typeof claim === 'string' && claim.trim() ? `- ${claim.trim().slice(0, 180)}` : null
    })
    .filter((line): line is string => line != null)
  const keepLines = accepted
    .slice(-8)
    .map((row) => {
      if (!row || typeof row !== 'object') return null
      const claim = (row as { claim?: unknown }).claim
      return typeof claim === 'string' && claim.trim() ? `- ${claim.trim().slice(0, 180)}` : null
    })
    .filter((line): line is string => line != null)
  if (!killLines.length && !keepLines.length) return '(none)'
  return `These are which thoughts survive — do not revive killed claims, and do not treat this as voice calibration.
Killed claims (do not revive):
${killLines.length ? killLines.join('\n') : '(none)'}
Accepted live claims:
${keepLines.length ? keepLines.join('\n') : '(none)'}`
}

function formatImplicationsSummary(rows: ImplicationRow[]): string {
  if (rows.length === 0) return '(none)'
  let implicationCount = 0
  for (const row of rows) {
    const derived = row.derived_implications as { implications?: unknown[] } | null
    implicationCount += derived?.implications?.length ?? 0
  }
  const ideaIds = [...new Set(rows.map((r) => r.idea_id))].slice(0, 5)
  return `progression_rows=${rows.length}, derived_implications=${implicationCount}, ideas=${ideaIds.join(', ')}${
    rows.length > 5 ? '…' : ''
  }`
}

// =============================================================================
// Pass 1 user message builder
// =============================================================================

function buildPass1UserMessage(bundle: WriterDataBundle): string {
  const {
    profile,
    ideas,
    completedSessions,
    userMessages,
    behavioralEvents,
    contradictionEdges,
    developmentFeedback,
    connectionFeedback,
    synthesisReactions,
    implications,
    ideaCount,
    completedSessionCount,
    minimalRegime,
  } = bundle

  const prepared = prepareIdeasForPrompt(ideas)
  const dedupedEvents = dedupeOpenedDevelopmentEvents(behavioralEvents)

  const userMsgSlice = userMessages.slice(-MAX_USER_MESSAGES_IN_PROMPT)
  const userMsgTruncated = userMessages.length > userMsgSlice.length

  const userMsgBlock = userMsgSlice
    .map(
      (m) =>
        `### Session ${m.session_id} turn ${m.turn_number} (${m.created_at})\n${truncateMessage(m.content, MAX_CHARS_PER_MESSAGE)}`
    )
    .join('\n\n')

  const eventsBlock = dedupedEvents
    .map(
      (e) =>
        `- ${e.created_at} | ${e.event_type} | idea=${e.idea_id ?? 'null'} | session=${e.session_id ?? 'null'} | meta=${JSON.stringify(e.metadata)}`
    )
    .join('\n')

  const edgesBlock = contradictionEdges
    .map(
      (e) =>
        `- edge ${e.id}: ${e.source_idea_id} ↔ ${e.target_idea_id} | strength=${e.strength_score ?? 'n/a'} | insight=${e.insight ?? 'n/a'}`
    )
    .join('\n')

  return `## Thinker metadata
- user_id: (redacted)
- Live ideas: ${ideaCount}
- Completed exploration sessions: ${completedSessionCount}
- Minimal data regime: ${minimalRegime ? 'YES (< 5 ideas AND < 2 completed sessions)' : 'NO'}
- Thinker-only messages in prompt: ${userMsgSlice.length}${userMsgTruncated ? ` (truncated from ${userMessages.length})` : ''}
- behavioural_events (30d, deduped opened_development): ${dedupedEvents.length}
- Contradiction edges: ${contradictionEdges.length}

## Preferences
- persona: ${profile?.persona ?? 'null'}
- primary_domain: ${profile?.primary_domain ?? 'null'}
- output_type: ${profile?.output_type ?? 'null'}
- thinking_phase: ${profile?.thinking_phase ?? 'null'}
- depth_preference: ${profile?.depth_preference ?? 'null'}
- evidence_preference: ${profile?.evidence_preference ?? 'null'}
- founder_stage: ${profile?.founder_stage ?? 'null'}
- founder_primary_goal: ${profile?.founder_primary_goal ?? 'null'}
- founder_constraint: ${profile?.founder_constraint ?? 'null'}
-- legacy fields (kept during transition) --
- research_depth: ${profile?.research_depth ?? 'null'}
- evidence_type: ${profile?.evidence_type ?? 'null'}
- writing_goal: ${profile?.writing_goal ?? 'null'}
- topic_domains: ${Array.isArray(profile?.topic_domains) ? (profile.topic_domains as string[]).join(', ') : 'null'}

## style_fingerprint
${formatJsonField(profile?.style_fingerprint)}

## linguistic_profile (daily extraction)
${formatJsonField(profile?.linguistic_profile)}

## expression_samples
${Array.isArray(profile?.expression_samples) && (profile.expression_samples as string[]).length > 0
    ? (profile.expression_samples as string[]).join('\n\n---\n\n')
    : '(none)'}

## Captured ideas (chronological)
${formatIdeaBlocks(prepared, ideaCount)}

## Completed sessions (metadata)
${completedSessions
    .map(
      (s) =>
        `- ${s.id} | idea=${s.idea_id} | ${s.entry_type}: ${s.entry_angle} | turns=${s.turn_count} | started=${s.started_at}`
    )
    .join('\n')}

## Thinker-only session messages
${userMsgBlock || '(none)'}

## behavioural_events (last 30 days)
${eventsBlock || '(none)'}

## Development feedback (yes/no on developments)
${formatDevelopmentFeedbackSummary(developmentFeedback)}

## Connection agency (helpful / dismiss / restore on graph edges)
Treat dismissals as strong negative taste for those theme bridges. Restores undo a dismiss. Helpful reinforces insight style and pair types.
${formatConnectionFeedbackSummary(connectionFeedback)}

## Synthesis surprise reactions
Treat yes_new as kept claims and already_knew as killed claims — which thoughts survive, not how to write.
${formatSynthesisReactionSummary(synthesisReactions)}

## Claim keep/kill priors
${formatClaimPriorsSummary(profile?.connection_priors)}

## Implication Engine outputs
${formatImplicationsSummary(implications)}

## Contradiction edges (contradiction = true)
${edgesBlock || '(none)'}`
}

// =============================================================================
// Pass 2 user message builder
// =============================================================================

function buildMessagePairs(
  sessions: SessionRow[],
  messages: MessageRow[]
): Array<{
  session: SessionRow
  pairs: Array<{ aevron: string; writer: string; turn: number }>
}> {
  const bySession = new Map<string, MessageRow[]>()
  for (const m of messages) {
    const list = bySession.get(m.session_id) ?? []
    list.push(m)
    bySession.set(m.session_id, list)
  }

  const out: Array<{
    session: SessionRow
    pairs: Array<{ aevron: string; writer: string; turn: number }>
  }> = []

  const sessionSlice = sessions.slice(-MAX_SESSIONS_IN_PASS2)

  for (const session of sessionSlice) {
    const msgs = (bySession.get(session.id) ?? []).sort(
      (a, b) => a.turn_number - b.turn_number
    )
    const pairs: Array<{ aevron: string; writer: string; turn: number }> = []

    for (let i = 0; i < msgs.length - 1; i++) {
      const a = msgs[i]
      const b = msgs[i + 1]
      if (a.role === 'assistant' && b.role === 'user') {
        pairs.push({
          aevron: truncateMessage(a.content, MAX_CHARS_PER_PASS2_MESSAGE),
          writer: truncateMessage(b.content, MAX_CHARS_PER_PASS2_MESSAGE),
          turn: b.turn_number,
        })
      }
    }

    if (pairs.length > 0) {
      out.push({
        session,
        pairs: pairs.slice(-MAX_PAIRS_PER_SESSION),
      })
    }
  }

  return out
}

function buildPass2UserMessage(
  sessions: SessionRow[],
  messages: MessageRow[],
  ideaCount: number,
  completedSessionCount: number
): string {
  const paired = buildMessagePairs(sessions, messages)
  const totalPairs = paired.reduce((n, p) => n + p.pairs.length, 0)

  const blocks = paired
    .map(({ session, pairs }) => {
      const pairText = pairs
        .map(
          (p, idx) =>
            `Pair ${idx + 1} (turn ${p.turn}):\n[Aevron]: ${p.aevron}\n[Thinker]: ${p.writer}`
        )
        .join('\n\n')
      return `### Session ${session.id}\nidea_id: ${session.idea_id}\nentry: ${session.entry_type} — ${session.entry_angle}\nstarted: ${session.started_at}\n\n${pairText}`
    })
    .join('\n\n---\n\n')

  return `## Metadata
- Live ideas: ${ideaCount}
- Completed sessions: ${completedSessionCount}
- Sessions with pairs in prompt: ${paired.length}
- Total assistant→thinker pairs: ${totalPairs}

## Conversation pairs (assistant message immediately followed by thinker message)

${blocks || '(no pairs — return sparse thought_evolution)'}`
}

// =============================================================================
// Claude
// =============================================================================

async function callClaude(system: string, userMessage: string, maxTokens: number): Promise<string> {
  const apiRes = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': Deno.env.get('ANTHROPIC_API_KEY')!,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content: userMessage }],
    }),
  })

  if (!apiRes.ok) {
    const errText = await apiRes.text().catch(() => '')
    throw new Error(`Anthropic API error: ${apiRes.status} ${errText.slice(0, 300)}`)
  }

  const apiData = await apiRes.json()
  return (apiData.content?.[0]?.text ?? '').trim()
}

function parseClaudeJson(text: string): unknown {
  const trimmed = text.trim()
  const start = trimmed.indexOf('{')
  const end = trimmed.lastIndexOf('}')
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Claude response contained no JSON object')
  }
  return JSON.parse(trimmed.slice(start, end + 1))
}

// =============================================================================
// Validation — Pass 1
// =============================================================================

function isEnum3<T extends string>(v: unknown, allowed: readonly T[]): v is T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v)
}

function parseConfidenceField<T extends string>(
  raw: unknown,
  allowed: readonly T[]
): ConfidenceField<T> | null {
  if (raw == null || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (!isEnum3(o.value, allowed)) return null
  if (typeof o.confidence !== 'number') return null
  return { value: o.value, confidence: clamp01(o.confidence) }
}

function parsePatternField(raw: unknown): PatternField | null {
  if (raw == null || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (!Array.isArray(o.patterns) || !o.patterns.every((x) => typeof x === 'string')) return null
  if (typeof o.confidence !== 'number') return null
  return {
    patterns: o.patterns.map((s) => s.trim()).filter(Boolean),
    confidence: clamp01(o.confidence),
  }
}

function parseThemeBlock(raw: unknown): ThemeBlock | null {
  if (raw == null || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (!Array.isArray(o.themes) || !o.themes.every((x) => typeof x === 'string')) return null
  if (typeof o.updated_at !== 'string' || !o.updated_at.trim()) return null
  return {
    themes: o.themes.map((s) => s.trim()).filter(Boolean),
    updated_at: o.updated_at.trim(),
  }
}

function parseActiveFrontier(raw: unknown): ActiveFrontier | null {
  if (raw == null || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (!Array.isArray(o.themes) || !o.themes.every((x) => typeof x === 'string')) return null
  if (o.recency_weighted !== true) return null
  if (typeof o.updated_at !== 'string' || !o.updated_at.trim()) return null
  return {
    themes: o.themes.map((s) => s.trim()).filter(Boolean),
    recency_weighted: true,
    updated_at: o.updated_at.trim(),
  }
}

function parseCognitiveMap(raw: unknown): CognitiveMap | null {
  if (raw == null || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>

  const thinking_style = parseConfidenceField(o.thinking_style, [
    'analogical',
    'first_principles',
    'mixed',
  ] as const)
  const reasoning_direction = parseConfidenceField(o.reasoning_direction, [
    'specific_to_general',
    'general_to_specific',
    'mixed',
  ] as const)
  const epistemic_stance = parseConfidenceField(o.epistemic_stance, [
    'declarative',
    'questioning',
    'mixed',
  ] as const)
  const thinking_summary =
    typeof o.thinking_summary === 'string' && o.thinking_summary.trim()
      ? o.thinking_summary.trim()
      : null
  const active_frontier = parseActiveFrontier(o.active_frontier)
  const settled_territory = parseThemeBlock(o.settled_territory)
  const core_resistances = parsePatternField(o.core_resistances)
  const generative_triggers = parsePatternField(o.generative_triggers)
  const dead_zones = parsePatternField(o.dead_zones)

  if (
    !thinking_style ||
    !reasoning_direction ||
    !epistemic_stance ||
    !thinking_summary ||
    !active_frontier ||
    !settled_territory ||
    !core_resistances ||
    !generative_triggers ||
    !dead_zones ||
    typeof o.model_confidence !== 'number'
  ) {
    return null
  }

  return {
    thinking_style,
    reasoning_direction,
    epistemic_stance,
    thinking_summary,
    active_frontier,
    settled_territory,
    core_resistances,
    generative_triggers,
    dead_zones,
    model_confidence: clamp01(o.model_confidence),
    last_synthesised:
      typeof o.last_synthesised === 'string' && o.last_synthesised.trim()
        ? o.last_synthesised.trim()
        : nowIso(),
  }
}

/** Keep in sync with lib/agents/cognitive-map-fuse.ts */
const LINGUISTIC_FUSE_GATE = 0.5

type LingField = { value: string; confidence: number }

function fuseAxis(mapField: LingField, lingField: LingField | undefined): LingField {
  if (
    lingField == null ||
    typeof lingField.confidence !== 'number' ||
    lingField.confidence < LINGUISTIC_FUSE_GATE ||
    typeof lingField.value !== 'string' ||
    !lingField.value.trim()
  ) {
    return mapField
  }

  if (mapField.confidence > lingField.confidence && mapField.value !== lingField.value) {
    return mapField
  }

  return {
    value: lingField.value,
    confidence: Math.max(mapField.confidence, lingField.confidence),
  }
}

function hardFuseLinguisticIntoMap(
  map: CognitiveMap,
  linguisticProfile: unknown
): CognitiveMap {
  if (linguisticProfile == null || typeof linguisticProfile !== 'object') return map
  const ling = linguisticProfile as Record<string, unknown>

  const asField = (raw: unknown): LingField | undefined => {
    if (raw == null || typeof raw !== 'object') return undefined
    const o = raw as Record<string, unknown>
    if (typeof o.value !== 'string' || typeof o.confidence !== 'number') return undefined
    return { value: o.value, confidence: o.confidence }
  }

  return {
    ...map,
    thinking_style: fuseAxis(
      map.thinking_style,
      asField(ling.reasoning_pattern)
    ) as CognitiveMap['thinking_style'],
    reasoning_direction: fuseAxis(
      map.reasoning_direction,
      asField(ling.reasoning_direction)
    ) as CognitiveMap['reasoning_direction'],
    epistemic_stance: fuseAxis(
      map.epistemic_stance,
      asField(ling.epistemic_stance)
    ) as CognitiveMap['epistemic_stance'],
  }
}

function applyMinimalCognitiveCap(map: CognitiveMap, minimalRegime: boolean): CognitiveMap {
  if (!minimalRegime) return map

  const capField = <T extends { confidence: number }>(f: T): T => ({
    ...f,
    confidence: Math.min(f.confidence, MINIMAL_MAX_CONFIDENCE),
  })

  return {
    ...map,
    thinking_style: capField(map.thinking_style),
    reasoning_direction: capField(map.reasoning_direction),
    epistemic_stance: capField(map.epistemic_stance),
    core_resistances: capField(map.core_resistances),
    generative_triggers: capField(map.generative_triggers),
    dead_zones: capField(map.dead_zones),
    model_confidence: Math.min(map.model_confidence, MINIMAL_MAX_CONFIDENCE),
  }
}

function stampCognitiveMapTimestamps(map: CognitiveMap): CognitiveMap {
  const ts = nowIso()
  return {
    ...map,
    active_frontier: { ...map.active_frontier, updated_at: ts },
    settled_territory: { ...map.settled_territory, updated_at: ts },
    last_synthesised: ts,
  }
}

// =============================================================================
// Validation — Pass 2
// =============================================================================

function parsePositionShifts(raw: unknown): PositionShift[] | null {
  if (!Array.isArray(raw)) return null
  const out: PositionShift[] = []
  for (const item of raw) {
    if (item == null || typeof item !== 'object') return null
    const o = item as Record<string, unknown>
    if (typeof o.session_id !== 'string' || !o.session_id.trim()) return null
    if (typeof o.idea_id !== 'string' || !o.idea_id.trim()) return null
    if (typeof o.shift_description !== 'string' || !o.shift_description.trim()) return null
    if (
      o.trigger !== 'aevron_challenge' &&
      o.trigger !== 'thinker_initiated' &&
      o.trigger !== 'writer_initiated' &&
      o.trigger !== 'new_connection'
    ) {
      return null
    }
    if (typeof o.confidence !== 'number') return null
    const trigger =
      o.trigger === 'writer_initiated' ? 'thinker_initiated' : o.trigger
    out.push({
      session_id: o.session_id.trim(),
      idea_id: o.idea_id.trim(),
      shift_description: o.shift_description.trim(),
      trigger: trigger as PositionShift['trigger'],
      confidence: clamp01(o.confidence),
    })
  }
  return out
}

function parseThoughtEvolution(raw: unknown): ThoughtEvolution | null {
  if (raw == null || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>

  const position_shifts = parsePositionShifts(o.position_shifts)
  if (!position_shifts) return null

  if (!Array.isArray(o.accepted_challenges)) return null
  const accepted_challenges: ThoughtEvolution['accepted_challenges'] = []
  for (const item of o.accepted_challenges) {
    if (item == null || typeof item !== 'object') return null
    const c = item as Record<string, unknown>
    if (typeof c.session_id !== 'string' || !c.session_id.trim()) return null
    if (typeof c.challenge_type !== 'string' || !c.challenge_type.trim()) return null
    if (typeof c.outcome_description !== 'string' || !c.outcome_description.trim()) return null
    accepted_challenges.push({
      session_id: c.session_id.trim(),
      challenge_type: c.challenge_type.trim(),
      outcome_description: c.outcome_description.trim(),
    })
  }

  if (!Array.isArray(o.rejected_directions)) return null
  const rejected_directions: ThoughtEvolution['rejected_directions'] = []
  for (const item of o.rejected_directions) {
    if (item == null || typeof item !== 'object') return null
    const c = item as Record<string, unknown>
    if (typeof c.session_id !== 'string' || !c.session_id.trim()) return null
    if (typeof c.direction_type !== 'string' || !c.direction_type.trim()) return null
    if (typeof c.resistance_reason_inferred !== 'string' || !c.resistance_reason_inferred.trim()) {
      return null
    }
    rejected_directions.push({
      session_id: c.session_id.trim(),
      direction_type: c.direction_type.trim(),
      resistance_reason_inferred: c.resistance_reason_inferred.trim(),
    })
  }

  if (typeof o.aevron_influence_ratio !== 'number') return null

  return {
    position_shifts,
    accepted_challenges,
    rejected_directions,
    aevron_influence_ratio: clamp01(o.aevron_influence_ratio),
    last_synthesised:
      typeof o.last_synthesised === 'string' && o.last_synthesised.trim()
        ? o.last_synthesised.trim()
        : nowIso(),
  }
}

function mergeThoughtEvolution(
  existing: ThoughtEvolution | null,
  incoming: ThoughtEvolution
): ThoughtEvolution {
  const shiftKey = (s: PositionShift) =>
    `${s.session_id}|${s.shift_description}|${s.trigger}`
  const existingShiftKeys = new Set(
    (existing?.position_shifts ?? []).map(shiftKey)
  )
  const newShifts = incoming.position_shifts.filter(
    (s) => !existingShiftKeys.has(shiftKey(s))
  )

  const challengeKey = (c: ThoughtEvolution['accepted_challenges'][0]) =>
    `${c.session_id}|${c.challenge_type}|${c.outcome_description}`
  const existingChallengeKeys = new Set(
    (existing?.accepted_challenges ?? []).map(challengeKey)
  )
  const newChallenges = incoming.accepted_challenges.filter(
    (c) => !existingChallengeKeys.has(challengeKey(c))
  )

  const rejectKey = (r: ThoughtEvolution['rejected_directions'][0]) =>
    `${r.session_id}|${r.direction_type}|${r.resistance_reason_inferred}`
  const existingRejectKeys = new Set(
    (existing?.rejected_directions ?? []).map(rejectKey)
  )
  const newRejects = incoming.rejected_directions.filter(
    (r) => !existingRejectKeys.has(rejectKey(r))
  )

  return {
    position_shifts: [...(existing?.position_shifts ?? []), ...newShifts],
    accepted_challenges: [...(existing?.accepted_challenges ?? []), ...newChallenges],
    rejected_directions: [...(existing?.rejected_directions ?? []), ...newRejects],
    aevron_influence_ratio: incoming.aevron_influence_ratio,
    last_synthesised: incoming.last_synthesised,
  }
}

function shouldUpdateCognitiveMap(
  existing: CognitiveMap | null,
  existingUpdatedAt: string | null,
  newConfidence: number
): { update: boolean; reason: string } {
  if (!existing || !existingUpdatedAt) {
    return { update: true, reason: 'no_existing_map' }
  }

  const ageMs = Date.now() - new Date(existingUpdatedAt).getTime()
  const staleDays = ageMs / (24 * 60 * 60 * 1000)

  if (staleDays > COGNITIVE_MAP_STALE_DAYS) {
    return { update: true, reason: `stale_over_${COGNITIVE_MAP_STALE_DAYS}_days` }
  }

  const existingConf = existing.model_confidence ?? 0
  if (newConfidence > existingConf) {
    return { update: true, reason: 'higher_confidence' }
  }

  return {
    update: false,
    reason: `gated: existing confidence ${existingConf.toFixed(2)} >= new ${newConfidence.toFixed(2)} and map refreshed within ${COGNITIVE_MAP_STALE_DAYS} days`,
  }
}

// =============================================================================
// Data loading
// =============================================================================

async function loadPass1SupplementarySignals(
  supabase: ReturnType<typeof createClient>,
  userId: string
): Promise<{
  developmentFeedback: DevelopmentFeedbackRow[]
  connectionFeedback: ConnectionFeedbackRow[]
  synthesisReactions: SynthesisReactionRow[]
  implications: ImplicationRow[]
}> {
  const empty = {
    developmentFeedback: [] as DevelopmentFeedbackRow[],
    connectionFeedback: [] as ConnectionFeedbackRow[],
    synthesisReactions: [] as SynthesisReactionRow[],
    implications: [] as ImplicationRow[],
  }

  try {
    const { data, error } = await supabase
      .from('development_feedback')
      .select('idea_id, feedback_type, reason, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(50)

    if (!error && data) {
      empty.developmentFeedback = data as DevelopmentFeedbackRow[]
    } else if (error) {
      const { data: devRows, error: devError } = await supabase
        .from('developments')
        .select('idea_id, feedback, feedback_reason, feedback_given_at')
        .eq('user_id', userId)
        .not('feedback', 'is', null)
        .order('feedback_given_at', { ascending: false })
        .limit(50)

      if (!devError && devRows) {
        empty.developmentFeedback = devRows.map((row) => ({
          idea_id: row.idea_id as string,
          feedback_type: row.feedback as string,
          reason: (row.feedback_reason as string | null) ?? null,
          created_at: (row.feedback_given_at as string) ?? '',
        }))
      }
    }
  } catch (err) {
    console.warn('[thinker-model-synthesiser] development feedback skipped:', err)
  }

  try {
    const { data: agencyRows, error: agencyError } = await supabase
      .from('connection_agency_events')
      .select('edge_id, action, themes, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(80)

    if (!agencyError && agencyRows && agencyRows.length > 0) {
      empty.connectionFeedback = (
        agencyRows as Array<{
          edge_id: string | null
          action: string
          themes: string[] | null
          created_at: string
        }>
      ).map((row) => ({
        edge_id: row.edge_id ?? '',
        feedback_type:
          row.action === 'connection.helpful'
            ? 'helpful'
            : row.action === 'connection.dismiss'
              ? 'not_helpful'
              : row.action === 'connection.restore'
                ? 'restore'
                : row.action,
        created_at: row.created_at,
        insight: null,
        action: row.action,
        themes: Array.isArray(row.themes) ? row.themes : [],
      }))
    } else {
      const { data, error } = await supabase
        .from('connection_feedback')
        .select('edge_id, feedback_type, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(50)

      if (!error && data) {
        empty.connectionFeedback = (
          data as Array<{ edge_id: string; feedback_type: string; created_at: string }>
        ).map((row) => ({ ...row, insight: null }))
      } else if (error) {
        const { data: edgeRows, error: edgeError } = await supabase
          .from('knowledge_graph_edges')
          .select('id, feedback, insight, feedback_given_at')
          .eq('user_id', userId)
          .not('feedback', 'is', null)
          .order('feedback_given_at', { ascending: false })
          .limit(50)

        if (!edgeError && edgeRows) {
          empty.connectionFeedback = edgeRows.map((row) => ({
            edge_id: row.id as string,
            feedback_type: row.feedback as string,
            created_at: (row.feedback_given_at as string) ?? '',
            insight: (row.insight as string | null) ?? null,
          }))
        }
      }
    }
  } catch (err) {
    console.warn('[thinker-model-synthesiser] connection feedback skipped:', err)
  }

  try {
    const { data, error } = await supabase
      .from('synthesis_reactions')
      .select('synthesis_id, reaction_type, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(50)

    if (!error && data) {
      empty.synthesisReactions = data as SynthesisReactionRow[]
    } else if (error) {
      const { data: synthRows, error: synthError } = await supabase
        .from('syntheses')
        .select('id, surprise_reaction, surprise_given_at')
        .eq('user_id', userId)
        .not('surprise_reaction', 'is', null)
        .order('surprise_given_at', { ascending: false })
        .limit(50)

      if (!synthError && synthRows) {
        empty.synthesisReactions = synthRows.map((row) => ({
          synthesis_id: row.id as string,
          reaction_type: row.surprise_reaction as string,
          created_at: (row.surprise_given_at as string) ?? '',
        }))
      }
    }
  } catch (err) {
    console.warn('[thinker-model-synthesiser] synthesis reactions skipped:', err)
  }

  try {
    const { data, error } = await supabase
      .from('idea_progressions')
      .select('idea_id, derived_implications, created_at')
      .eq('user_id', userId)
      .eq('agent_type', 'implication')
      .order('created_at', { ascending: false })
      .limit(20)

    if (!error && data) {
      empty.implications = data as ImplicationRow[]
    }
  } catch (err) {
    console.warn('[thinker-model-synthesiser] implications skipped:', err)
  }

  return empty
}

async function loadWriterData(
  supabase: ReturnType<typeof createClient>,
  userId: string
): Promise<WriterDataBundle | { error: string }> {
  const sinceBehavioral = new Date()
  sinceBehavioral.setDate(sinceBehavioral.getDate() - BEHAVIORAL_LOOKBACK_DAYS)

  const [profileRes, ideasRes, sessionsRes, eventsRes, edgesRes] = await Promise.all([
    supabase
      .from('user_profiles')
      .select(
        `style_fingerprint, persona, primary_domain, output_type, thinking_phase,
         depth_preference, evidence_preference, founder_stage, founder_primary_goal,
         founder_constraint, linguistic_profile, expression_samples, cognitive_map,
         cognitive_map_updated_at, thought_evolution, feedback_phase, feedback_active,
         development_feedback_yes_count,
         research_depth, evidence_type, writing_goal, topic_domains, connection_priors`
      )
      .eq('user_id', userId)
      .maybeSingle(),
    supabase
      .from('ideas')
      .select('id, raw_content, created_at, themes')
      .eq('user_id', userId)
      .is('deletion_scheduled_at', null)
      .order('created_at', { ascending: true }),
    supabase
      .from('exploration_sessions')
      .select('id, idea_id, entry_angle, entry_type, started_at, ended_at, turn_count')
      .eq('user_id', userId)
      .eq('status', 'completed')
      .order('started_at', { ascending: true }),
    supabase
      .from('behavioral_events')
      .select('id, event_type, idea_id, session_id, metadata, created_at')
      .eq('user_id', userId)
      .gte('created_at', sinceBehavioral.toISOString())
      .order('created_at', { ascending: true }),
    supabase
      .from('knowledge_graph_edges')
      .select('id, source_idea_id, target_idea_id, strength_score, insight, contradiction')
      .eq('user_id', userId)
      .eq('contradiction', true)
      .is('archived_at', null),
  ])

  if (profileRes.error) return { error: `profile: ${profileRes.error.message}` }
  if (ideasRes.error) return { error: `ideas: ${ideasRes.error.message}` }
  if (sessionsRes.error) return { error: `sessions: ${sessionsRes.error.message}` }
  if (eventsRes.error) return { error: `events: ${eventsRes.error.message}` }
  if (edgesRes.error) return { error: `edges: ${edgesRes.error.message}` }

  const ideas = (ideasRes.data ?? []) as IdeaRow[]
  const completedSessions = (sessionsRes.data ?? []) as SessionRow[]
  const sessionIds = completedSessions.map((s) => s.id)

  let userMessages: MessageRow[] = []
  let allMessages: MessageRow[] = []

  if (sessionIds.length > 0) {
    const { data: msgs, error: msgsError } = await supabase
      .from('session_messages')
      .select('id, session_id, role, content, turn_number, created_at')
      .in('session_id', sessionIds)
      .order('turn_number', { ascending: true })

    if (msgsError) return { error: `messages: ${msgsError.message}` }

    allMessages = (msgs ?? []) as MessageRow[]
    userMessages = allMessages.filter((m) => m.role === 'user')
  }

  const ideaCount = ideas.length
  const completedSessionCount = completedSessions.length
  const minimalRegime =
    ideaCount < MINIMAL_IDEA_THRESHOLD && completedSessionCount < MINIMAL_SESSION_THRESHOLD

  const supplementary = await loadPass1SupplementarySignals(supabase, userId)

  return {
    profile: (profileRes.data as Record<string, unknown>) ?? null,
    ideas,
    completedSessions,
    userMessages,
    allMessages,
    behavioralEvents: (eventsRes.data ?? []) as BehavioralEvent[],
    contradictionEdges: (edgesRes.data ?? []) as ContradictionEdge[],
    developmentFeedback: supplementary.developmentFeedback,
    connectionFeedback: supplementary.connectionFeedback,
    synthesisReactions: supplementary.synthesisReactions,
    implications: supplementary.implications,
    ideaCount,
    completedSessionCount,
    minimalRegime,
  }
}

// =============================================================================
// Cognitive map history + confident-phase drift
// =============================================================================

const FRONTIER_DRIFT_THRESHOLD = 0.4

function normalizeThemes(themes: string[] | undefined): string[] {
  return (themes ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean)
}

/** Fraction of newFrontier themes not present in priorFrontier (0 if newFrontier empty). */
function frontierNewThemeRatio(newFrontier: string[], priorFrontier: string[]): number {
  const normalizedNew = normalizeThemes(newFrontier)
  if (normalizedNew.length === 0) return 0
  const priorSet = new Set(normalizeThemes(priorFrontier))
  const novel = normalizedNew.filter((t) => !priorSet.has(t))
  return novel.length / normalizedNew.length
}

function detectConfidentPhaseDrift(
  feedbackPhase: string | null | undefined,
  newMap: CognitiveMap,
  priorMap: CognitiveMap | null
): string | null {
  if (feedbackPhase !== 'confident') return null

  const reasons: string[] = []

  if (priorMap) {
    const ratio = frontierNewThemeRatio(
      newMap.active_frontier.themes,
      priorMap.active_frontier.themes
    )
    if (ratio > FRONTIER_DRIFT_THRESHOLD) {
      reasons.push(`frontier_drift:${(ratio * 100).toFixed(0)}pct_new_themes`)
    }
  }

  const priorReasoning = priorMap?.reasoning_direction?.value
  const newReasoning = newMap.reasoning_direction.value
  if (priorReasoning != null && priorReasoning !== newReasoning) {
    reasons.push(
      `linguistic_drift: reasoning_direction changed from ${priorReasoning} to ${newReasoning}`
    )
  }

  const priorEpistemic = priorMap?.epistemic_stance?.value
  const newEpistemic = newMap.epistemic_stance.value
  if (priorEpistemic != null && priorEpistemic !== newEpistemic) {
    reasons.push(
      `linguistic_drift: epistemic_stance changed from ${priorEpistemic} to ${newEpistemic}`
    )
  }

  return reasons.length > 0 ? reasons.join(';') : null
}

async function insertCognitiveMapHistory(
  supabase: ReturnType<typeof createClient>,
  userId: string,
  map: CognitiveMap
): Promise<void> {
  const { error } = await supabase.from('cognitive_map_history').insert({
    user_id: userId,
    cognitive_map: map,
    model_confidence: map.model_confidence,
    created_at: new Date().toISOString(),
  })
  if (error) {
    console.error(
      '[thinker-model-synthesiser] cognitive_map_history insert failed user=%s: %s',
      userId,
      error.message
    )
  }
}

async function triggerFeedbackRecalibration(
  supabase: ReturnType<typeof createClient>,
  userId: string,
  reason: string
): Promise<void> {
  const now = new Date().toISOString()
  const { error } = await supabase
    .from('user_profiles')
    .update({
      feedback_active: true,
      feedback_phase: 'recalibrating',
      development_feedback_yes_count: 0,
      feedback_phase_updated_at: now,
    })
    .eq('user_id', userId)

  if (error) {
    console.error(
      '[thinker-model-synthesiser] feedback recalibration failed user=%s reason=%s: %s',
      userId,
      reason,
      error.message
    )
    return
  }

  console.log(
    '[thinker-model-synthesiser] feedback_phase_transition user=%s from=confident to=recalibrating reason=%s',
    userId,
    reason
  )
}

// =============================================================================
// Per-thinker synthesis
// =============================================================================

function daysSinceIso(iso: string | null): number | null {
  if (!iso?.trim()) return null
  const ms = Date.now() - new Date(iso).getTime()
  if (Number.isNaN(ms)) return null
  return ms / (24 * 60 * 60 * 1000)
}

function hasHeavyActivitySince(
  bundle: WriterDataBundle,
  sinceIso: string
): { active: boolean; reason: string } {
  const since = new Date(sinceIso).getTime()
  if (Number.isNaN(since)) return { active: false, reason: '' }

  const newIdeas = bundle.ideas.filter((i) => new Date(i.created_at).getTime() > since).length
  if (newIdeas >= ACTIVITY_REBUILD_MIN_IDEAS) {
    return { active: true, reason: `activity:${newIdeas}_new_ideas` }
  }

  const newSessions = bundle.completedSessions.filter((s) => {
    const stamp = s.ended_at ?? s.started_at
    return new Date(stamp).getTime() > since
  }).length
  if (newSessions >= ACTIVITY_REBUILD_MIN_SESSIONS) {
    return { active: true, reason: `activity:${newSessions}_new_sessions` }
  }

  const newEvents = bundle.behavioralEvents.filter(
    (e) => new Date(e.created_at).getTime() > since
  ).length
  if (newEvents >= ACTIVITY_REBUILD_MIN_EVENTS) {
    return { active: true, reason: `activity:${newEvents}_new_events` }
  }

  return { active: false, reason: '' }
}

async function synthesiseForUser(
  supabase: ReturnType<typeof createClient>,
  userId: string
): Promise<{
  ok: boolean
  user_id: string
  skipped?: boolean
  skip_reason?: string
  cognitive_map?: CognitiveMap
  cognitive_map_updated?: boolean
  cognitive_map_skip_reason?: string
  thought_evolution?: ThoughtEvolution
  errors: string[]
}> {
  const errors: string[] = []

  const loaded = await loadWriterData(supabase, userId)
  if ('error' in loaded) {
    return { ok: false, user_id: userId, errors: [loaded.error] }
  }

  const bundle = loaded

  if (bundle.ideaCount < MINIMAL_IDEA_THRESHOLD) {
    return { ok: false, user_id: userId, errors: ['fewer than 5 ideas — skipped'] }
  }

  const existingMap = (bundle.profile?.cognitive_map as CognitiveMap | null) ?? null
  const existingUpdatedAt =
    (bundle.profile?.cognitive_map_updated_at as string | null) ?? null

  const daysSinceUpdate = daysSinceIso(existingUpdatedAt)
  if (
    existingMap &&
    existingUpdatedAt &&
    daysSinceUpdate !== null &&
    daysSinceUpdate < THINKER_MODEL_MIN_DAYS_BETWEEN_RUNS
  ) {
    const activity = hasHeavyActivitySince(bundle, existingUpdatedAt)
    if (!activity.active) {
      return {
        ok: true,
        user_id: userId,
        skipped: true,
        skip_reason: `updated_within_${THINKER_MODEL_MIN_DAYS_BETWEEN_RUNS}_days`,
        errors: [],
      }
    }
    console.log(
      '[thinker-model-synthesiser] activity-triggered rebuild user=%s reason=%s days_since=%.2f',
      userId,
      activity.reason,
      daysSinceUpdate
    )
  }
  const existingEvolution =
    (bundle.profile?.thought_evolution as ThoughtEvolution | null) ?? null

  let cognitiveMap: CognitiveMap | undefined
  let cognitiveMapUpdated = false
  let cognitiveMapSkipReason: string | undefined

  // --- Pass 1 ---
  try {
    const pass1User = buildPass1UserMessage(bundle)
    const raw1 = await callClaude(PASS1_SYSTEM_PROMPT, pass1User, 3072)
    const parsed1 = parseClaudeJson(raw1)
    const validated1 = parseCognitiveMap(parsed1)

    if (!validated1) {
      errors.push('pass1: invalid cognitive_map schema from Claude')
    } else {
      const fused = hardFuseLinguisticIntoMap(validated1, bundle.profile?.linguistic_profile)
      const capped = applyMinimalCognitiveCap(fused, bundle.minimalRegime)
      cognitiveMap = stampCognitiveMapTimestamps(capped)

      const gate = shouldUpdateCognitiveMap(
        existingMap,
        existingUpdatedAt,
        cognitiveMap.model_confidence
      )

      if (gate.update) {
        const { error: updateError } = await supabase
          .from('user_profiles')
          .update({
            cognitive_map: cognitiveMap,
            cognitive_map_updated_at: cognitiveMap.last_synthesised,
          })
          .eq('user_id', userId)

        if (updateError) {
          errors.push(`pass1: db write failed: ${updateError.message}`)
          cognitiveMap = undefined
        } else {
          cognitiveMapUpdated = true

          const { data: priorHistoryRow } = await supabase
            .from('cognitive_map_history')
            .select('cognitive_map')
            .eq('user_id', userId)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle()

          const priorMap =
            (priorHistoryRow?.cognitive_map as CognitiveMap | null) ?? existingMap

          const driftReason = detectConfidentPhaseDrift(
            bundle.profile?.feedback_phase as string | null | undefined,
            cognitiveMap,
            priorMap
          )

          if (driftReason) {
            await triggerFeedbackRecalibration(supabase, userId, driftReason)
          }

          await insertCognitiveMapHistory(supabase, userId, cognitiveMap)
        }
      } else {
        cognitiveMapSkipReason = gate.reason
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[thinker-model-synthesiser] pass1 failed user=%s: %s', userId, msg)
    errors.push(`pass1: ${msg}`)
  }

  // --- Pass 2 (independent — never touches cognitive_map on failure) ---
  let thoughtEvolution: ThoughtEvolution | undefined

  try {
    const pass2User = buildPass2UserMessage(
      bundle.completedSessions,
      bundle.allMessages,
      bundle.ideaCount,
      bundle.completedSessionCount
    )
    const raw2 = await callClaude(PASS2_SYSTEM_PROMPT, pass2User, 4096)
    const parsed2 = parseClaudeJson(raw2)
    const validated2 = parseThoughtEvolution(parsed2)

    if (!validated2) {
      errors.push('pass2: invalid thought_evolution schema from Claude')
    } else {
      const merged = mergeThoughtEvolution(existingEvolution, {
        ...validated2,
        last_synthesised: nowIso(),
      })

      const { error: evoError } = await supabase
        .from('user_profiles')
        .update({ thought_evolution: merged })
        .eq('user_id', userId)

      if (evoError) {
        errors.push(`pass2: db write failed: ${evoError.message}`)
      } else {
        thoughtEvolution = merged
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[thinker-model-synthesiser] pass2 failed user=%s: %s', userId, msg)
    errors.push(`pass2: ${msg}`)
  }

  const ok =
    errors.length === 0 ||
    cognitiveMapUpdated === true ||
    thoughtEvolution !== undefined

  return {
    ok,
    user_id: userId,
    cognitive_map: cognitiveMap,
    cognitive_map_updated: cognitiveMapUpdated,
    cognitive_map_skip_reason: cognitiveMapSkipReason,
    thought_evolution: thoughtEvolution,
    errors,
  }
}

async function listActiveUserIds(
  supabase: ReturnType<typeof createClient>
): Promise<string[]> {
  const since = new Date()
  since.setDate(since.getDate() - ACTIVE_USER_DAYS)

  const { data, error } = await supabase
    .from('ideas')
    .select('user_id')
    .is('deletion_scheduled_at', null)
    .gte('created_at', since.toISOString())

  if (error) throw new Error(`active users: ${error.message}`)

  const ids = new Set<string>()
  for (const row of data ?? []) {
    if (row.user_id) ids.add(row.user_id as string)
  }
  return [...ids]
}

// =============================================================================
// HTTP handler
// =============================================================================

serve(async (req) => {
  if (req.method !== 'POST') {
    return json({ ok: false, error: 'Method not allowed' }, 405)
  }

  const authError = authorizeCron(req)
  if (authError) return authError

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  )

  let body: { user_id?: string } = {}
  try {
    const text = await req.text()
    if (text.trim()) body = JSON.parse(text)
  } catch {
    return json({ ok: false, error: 'Invalid JSON body' }, 400)
  }

  try {
    const userIds = body.user_id ? [body.user_id] : await listActiveUserIds(supabase)

    if (userIds.length === 0) {
      pingHealthcheck()
      return json({ ok: true, processed: 0, results: [] })
    }

    const results = await Promise.all(
      userIds.map(async (userId) => {
        try {
          return await synthesiseForUser(supabase, userId)
        } catch (err) {
          console.error(`[thinker-model] user ${userId} failed:`, err)
          return { ok: false, user_id: userId, errors: [String(err)] }
        }
      })
    )

    const succeeded = results.filter((r) => r.ok).length

    pingHealthcheck()

    return json({
      ok: results.every((r) => r.ok),
      processed: results.length,
      succeeded,
      failed: results.length - succeeded,
      results,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[thinker-model-synthesiser] fatal: %s', msg)
    return json({ ok: false, error: msg }, 500)
  }
})
