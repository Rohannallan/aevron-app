// supabase/functions/linguistic-extractor/index.ts
//
// Daily linguistic extraction per thinker (pg_cron linguistic-extractor-daily) or on-demand.
// Requires secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ANTHROPIC_API_KEY, CRON_SECRET
//
// POST { "user_id"?: string }
// Header: x-cron-secret: <CRON_SECRET>
// Omit user_id to process all active thinkers (idea captured within last 24 hours).

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const MODEL = 'claude-haiku-4-5-20251001' // was claude-sonnet-4-6
const THIN_DATA_IDEA_THRESHOLD = 20
const THIN_DATA_MAX_CONFIDENCE = 0.4
const ACTIVE_USER_DAYS = 1 // was 7 — now 24 hours
const MIN_IDEAS = 5
const MAX_IDEAS_IN_PROMPT = 200
const BOOKEND_SIZE = 100
const MAX_CHARS_PER_IDEA = 1200

// ---------------------------------------------------------------------------
// System prompt (full text sent as Claude `system`)
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = `You are Aevron's linguistic extraction engine. Your sole job is to analyse a thinker's own words — captured ideas, optional expression samples, and Explorer session messages (thinker voice only) — and produce a structured linguistic profile.

You are NOT analysing AI-generated content, Aevron assistant responses, agent developments, or editorial suggestions. Thinker evidence includes: original captures, optional style/expression samples, and Explorer session messages from the thinker (role: user) — raw, unguarded language from live exploration that often reveals natural voice more clearly than structured captures.

## Your task

Infer stable linguistic patterns from how this thinker actually expresses themselves in their captures and Explorer messages:
- How they reason (pattern and direction)
- How they stake claims (epistemic stance)
- Distinctive vocabulary and metaphor habits
- How they typically open, develop, and close a thought
- Prose habits a ghostwriter can follow
- What "published them" (elevated) looks like vs raw capture habits

Downstream systems use this profile for Explorer content (mirror + elevate). Prefer concrete, followable field values over vague labels. Empty arrays and lazy "mixed" enums produce profiles that cannot shape prose — avoid them when evidence supports a dominant pattern.

## Enum discipline

For reasoning_pattern, reasoning_direction, and epistemic_stance:
- Prefer a dominant value with lower confidence over "mixed" with medium confidence when a lean is visible.
- Use "mixed" only when both poles appear at roughly equal frequency with no usable dominant habit.
- Never invent a dominant pole from one outlier capture.

## Thin data regime

When the user message states fewer than 20 captured ideas, you are in THIN DATA regime:
- Do not overclaim. Every field confidence MUST be at or below 0.4.
- Prefer a dominant enum + low confidence over "mixed" when a faint lean exists.
- Weight expression samples and Explorer user messages heavily — they often carry clearer voice than sparse captures.
- vocabulary_signature may be an empty array with low confidence — but if 3+ distinctive terms recur, list them.
- metaphor_domains may be an empty array with low confidence.
- argument_structure, prose_habits, and elevation_notes must describe only faintly visible habits — never invent deep structure — but must still be usable 1–3 sentence recipes when any signal exists.

## Adequate data regime

When there are 20 or more ideas:
- Confidence may reflect actual consistency across the corpus (0 to 1).
- Still do not fabricate patterns not supported by the text.
- With 20–49 ideas, rarely exceed 0.7 unless patterns are unmistakable.
- With 50+ ideas, you may use the full confidence range when patterns are consistent.
- vocabulary_signature should usually be non-empty (8–15 distinctive terms) when the corpus has recurring language.
- argument_structure, prose_habits, and elevation_notes must be specific enough that another model could write AS this thinker.

## Existing style_fingerprint

If provided, treat it as a weak prior only. Re-derive from the thinker's captures when they conflict. Captures always win. You may use fingerprint hints to sharpen prose_habits when captures agree.

## Output format

Return ONLY valid JSON. No markdown, no code fences, no commentary before or after.

Exact schema:
{
  "reasoning_pattern": {
    "value": "analogical" | "first_principles" | "mixed",
    "confidence": <number 0-1>
  },
  "reasoning_direction": {
    "value": "specific_to_general" | "general_to_specific" | "mixed",
    "confidence": <number 0-1>
  },
  "epistemic_stance": {
    "value": "declarative" | "questioning" | "mixed",
    "confidence": <number 0-1>
  },
  "vocabulary_signature": {
    "value": <string[]>,
    "confidence": <number 0-1>
  },
  "metaphor_domains": {
    "value": <string[]>,
    "confidence": <number 0-1>
  },
  "argument_structure": {
    "value": <string>,
    "confidence": <number 0-1>
  },
  "prose_habits": {
    "value": <string>,
    "confidence": <number 0-1>
  },
  "elevation_notes": {
    "value": <string>,
    "confidence": <number 0-1>
  }
}

## Field definitions

reasoning_pattern
- analogical: reasons by comparison, metaphor, "X is like Y", borrowing structure from other domains
- first_principles: decomposes problems, questions assumptions, builds from fundamentals
- mixed: no dominant pattern or both appear frequently at equal weight

reasoning_direction
- specific_to_general: concrete example or case first, then generalises
- general_to_specific: principle or claim first, then illustrates with specifics
- mixed: no dominant direction

epistemic_stance
- declarative: asserts positions confidently, states as fact or conviction
- questioning: provisional, interrogative, hedged, exploratory framing
- mixed: both appear at equal weight

vocabulary_signature
- Recurring distinctive words and phrases NOT in common everyday usage (max 15 strings)
- Prefer terms this thinker would reuse in a published piece
- Empty array if insufficient signal — do not pad with generic words

metaphor_domains
- Conceptual domains the thinker consistently reaches for (e.g. sport, biology, finance, war, parenting) — max 10 strings
- Empty array if insufficient signal

argument_structure
- One concise paragraph (2–4 sentences) describing how this thinker typically opens, develops, and closes a thought
- Write it as a recipe another model can follow when writing AS them
- Describe observed pattern, not an ideal template

prose_habits
- One concise paragraph (2–4 sentences) on sentence rhythm, density, openings, transitions, and paragraph shape
- Actionable for content generation (e.g. "short punchy openers; long analytical middles; rarely uses questions as closes")

elevation_notes
- One concise paragraph (2–3 sentences): what "this thinker on a good published day" looks like versus their raw capture habits
- Name what to keep (mirror) and what to tighten (elevate) — e.g. keep their vocabulary and case-first structure; elevate by cutting hedges and strengthening the opening claim
- This field exists so content turns can mirror AND elevate without becoming generic

## Confidence scoring

Each confidence is your honest estimate of certainty from evidence density and cross-capture consistency.
Never assign high confidence from a single idea or a handful of similar captures.`

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Enum3<A extends string, B extends string, C extends string> = A | B | C

type LinguisticField<T> = {
  value: T
  confidence: number
}

type LinguisticExtraction = {
  reasoning_pattern: LinguisticField<Enum3<'analogical', 'first_principles', 'mixed'>>
  reasoning_direction: LinguisticField<
    Enum3<'specific_to_general', 'general_to_specific', 'mixed'>
  >
  epistemic_stance: LinguisticField<Enum3<'declarative', 'questioning', 'mixed'>>
  vocabulary_signature: LinguisticField<string[]>
  metaphor_domains: LinguisticField<string[]>
  argument_structure: LinguisticField<string>
  prose_habits: LinguisticField<string>
  elevation_notes: LinguisticField<string>
}

type LinguisticProfile = LinguisticExtraction & {
  extracted_at: string
  idea_count: number
  writing_sample_count: number
  ideas_in_prompt: number
  thin_data: boolean
}

type IdeaRow = {
  id: string
  raw_content: string
  created_at: string
  themes: string[] | null
}

type PreparedIdeas = {
  foundational: IdeaRow[]
  recent: IdeaRow[]
  truncated: boolean
  mode: 'full' | 'bookends'
}

type SessionMessageRow = {
  content: string
  created_at: string
  role: string
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

function authorizeCron(req: Request): Response | null {
  const expected = Deno.env.get('CRON_SECRET')?.trim() ?? ''
  if (!expected) {
    return json({ ok: false, error: 'CRON_SECRET not configured' }, 500)
  }
  const given = req.headers.get('x-cron-secret')?.trim() ?? ''
  if (given !== expected) {
    return json({ ok: false, error: 'Unauthorized' }, 401)
  }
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
  const url = Deno.env.get('CRON_HEALTHCHECK_URL_LINGUISTIC_EXTRACTOR')
  if (url) fetch(url, { method: 'POST' }).catch(() => {})
}

// ---------------------------------------------------------------------------
// Prompt builders
// ---------------------------------------------------------------------------

function formatStyleFingerprint(styleFingerprint: unknown): string {
  if (styleFingerprint == null) return ''
  if (typeof styleFingerprint === 'string') return styleFingerprint
  return JSON.stringify(styleFingerprint, null, 2)
}

function formatIdeaBlock(
  idea: IdeaRow,
  index: number,
  section: 'capture' | 'foundational' | 'recent'
): string {
  const themes =
    idea.themes && idea.themes.length > 0 ? `Themes: ${idea.themes.join(', ')}\n` : ''
  const label =
    section === 'foundational'
      ? 'foundational'
      : section === 'recent'
        ? 'recent'
        : 'capture'
  return `### Idea ${index} (${label}, ${idea.created_at})\n${themes}${idea.raw_content}`
}

function truncateIdeaContent(idea: IdeaRow): { idea: IdeaRow; contentTruncated: boolean } {
  let content = idea.raw_content
  let contentTruncated = false
  if (content.length > MAX_CHARS_PER_IDEA) {
    content = `${content.slice(0, MAX_CHARS_PER_IDEA)}…`
    contentTruncated = true
  }
  return { idea: { ...idea, raw_content: content }, contentTruncated }
}

function prepareIdeasForPrompt(ideas: IdeaRow[]): PreparedIdeas {
  let truncated = false
  let contentTruncated = false

  const mapIdeas = (rows: IdeaRow[]): IdeaRow[] => {
    const out: IdeaRow[] = []
    for (const row of rows) {
      const { idea, contentTruncated: ct } = truncateIdeaContent(row)
      if (ct) contentTruncated = true
      out.push(idea)
    }
    return out
  }

  if (ideas.length <= MAX_IDEAS_IN_PROMPT) {
    return {
      foundational: mapIdeas(ideas),
      recent: [],
      truncated: contentTruncated,
      mode: 'full',
    }
  }

  truncated = true
  const foundational = mapIdeas(ideas.slice(0, BOOKEND_SIZE))
  const recent = mapIdeas(ideas.slice(ideas.length - BOOKEND_SIZE))

  return {
    foundational,
    recent,
    truncated: truncated || contentTruncated,
    mode: 'bookends',
  }
}

function buildUserMessage(params: {
  ideaCount: number
  prepared: PreparedIdeas
  writingSamples: string[]
  styleFingerprint: unknown
  sessionMessages: SessionMessageRow[]
}): string {
  const { ideaCount, prepared, writingSamples, styleFingerprint, sessionMessages } = params

  const thinData = ideaCount < THIN_DATA_IDEA_THRESHOLD
  const ideasInPrompt =
    prepared.mode === 'full'
      ? prepared.foundational.length
      : prepared.foundational.length + prepared.recent.length

  const ideasIncludedLine =
    prepared.mode === 'bookends'
      ? `${ideasInPrompt} of ${ideaCount} (oldest ${BOOKEND_SIZE} foundational + newest ${BOOKEND_SIZE} recent; middle captures omitted for token limits)`
      : `${ideasInPrompt}${prepared.truncated ? ' (some idea text truncated for token limits)' : ''}`

  const ideaBlocks =
    prepared.mode === 'full'
      ? prepared.foundational.map((idea, index) => formatIdeaBlock(idea, index + 1, 'capture'))
      : [
          '## Foundational captures (oldest 100 — early voice and habits)\n',
          ...prepared.foundational.map((idea, index) =>
            formatIdeaBlock(idea, index + 1, 'foundational')
          ),
          '\n## Recent captures (newest 100 — current voice and habits)\n',
          ...prepared.recent.map((idea, index) =>
            formatIdeaBlock(idea, index + 1, 'recent')
          ),
        ]

  const samplesBlock =
    writingSamples.length > 0
      ? `\n\n## Optional expression samples (${writingSamples.length})${
          thinData
            ? '\nTHIN DATA: weight these heavily — they often carry clearer publication voice than sparse captures.'
            : ''
        }\n\n${writingSamples.join('\n\n---\n\n')}`
      : `\n\n## Optional expression samples\n\n(none provided)${
          thinData ? '\nTHIN DATA: no samples — lean on Explorer user messages and captures; stay low-confidence.' : ''
        }`

  const sessionLimit = thinData ? 80 : 50
  const sessionCharLimit = thinData ? 500 : 300
  const sessionBlock =
    sessionMessages.length > 0
      ? `\n\n## Explorer session messages (thinker voice — unguarded, live thinking)${
          thinData
            ? '\nTHIN DATA: weight these heavily for natural voice, stance, and cadence.'
            : ''
        }\n\n${sessionMessages
          .slice(0, sessionLimit)
          .map((m) => m.content.slice(0, sessionCharLimit))
          .join('\n---\n')}`
      : ''

  const fingerprintText = formatStyleFingerprint(styleFingerprint)

  const fingerprintBlock =
    fingerprintText.length > 0
      ? `\n\n## Existing style_fingerprint (weak prior only)\n\n${fingerprintText}`
      : '\n\n## Existing style_fingerprint\n\n(none)'

  return `## Corpus metadata
- Total captured ideas (live): ${ideaCount}
- Ideas included in this analysis: ${ideasIncludedLine}
- Thin data regime: ${thinData ? 'YES — fewer than 20 ideas; cap all confidences at 0.4; prefer dominant enum + low confidence over mixed; fill prose_habits and elevation_notes with faint but usable recipes' : 'NO'}

## Captured ideas (chronological, thinker-only)

${ideaBlocks.join('\n\n')}${samplesBlock}${sessionBlock}${fingerprintBlock}`
}

// ---------------------------------------------------------------------------
// Validation & thin-data cap
// ---------------------------------------------------------------------------

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0
  return Math.min(1, Math.max(0, n))
}

function isEnum3<T extends string>(v: unknown, allowed: readonly T[]): v is T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v)
}

function parseField<T extends string>(
  raw: unknown,
  allowed: readonly T[]
): LinguisticField<T> | null {
  if (raw == null || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (!isEnum3(o.value, allowed)) return null
  if (typeof o.confidence !== 'number') return null
  return { value: o.value, confidence: clamp01(o.confidence) }
}

function parseStringArrayField(raw: unknown): LinguisticField<string[]> | null {
  if (raw == null || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (!Array.isArray(o.value) || !o.value.every((x) => typeof x === 'string')) return null
  if (typeof o.confidence !== 'number') return null
  return {
    value: o.value.map((s) => s.trim()).filter(Boolean),
    confidence: clamp01(o.confidence),
  }
}

function parseStringField(raw: unknown): LinguisticField<string> | null {
  if (raw == null || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (typeof o.value !== 'string' || !o.value.trim()) return null
  if (typeof o.confidence !== 'number') return null
  return { value: o.value.trim(), confidence: clamp01(o.confidence) }
}

function parseExtraction(raw: unknown): LinguisticExtraction | null {
  if (raw == null || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>

  const reasoning_pattern = parseField(o.reasoning_pattern, [
    'analogical',
    'first_principles',
    'mixed',
  ] as const)
  const reasoning_direction = parseField(o.reasoning_direction, [
    'specific_to_general',
    'general_to_specific',
    'mixed',
  ] as const)
  const epistemic_stance = parseField(o.epistemic_stance, [
    'declarative',
    'questioning',
    'mixed',
  ] as const)
  const vocabulary_signature = parseStringArrayField(o.vocabulary_signature)
  const metaphor_domains = parseStringArrayField(o.metaphor_domains)
  const argument_structure = parseStringField(o.argument_structure)
  const prose_habits = parseStringField(o.prose_habits)
  const elevation_notes = parseStringField(o.elevation_notes)

  if (
    !reasoning_pattern ||
    !reasoning_direction ||
    !epistemic_stance ||
    !vocabulary_signature ||
    !metaphor_domains ||
    !argument_structure ||
    !prose_habits ||
    !elevation_notes
  ) {
    return null
  }

  return {
    reasoning_pattern,
    reasoning_direction,
    epistemic_stance,
    vocabulary_signature,
    metaphor_domains,
    argument_structure,
    prose_habits,
    elevation_notes,
  }
}

function applyThinDataCap(
  extraction: LinguisticExtraction,
  ideaCount: number
): LinguisticExtraction {
  if (ideaCount >= THIN_DATA_IDEA_THRESHOLD) return extraction

  const cap = <T extends { confidence: number }>(field: T): T => ({
    ...field,
    confidence: Math.min(field.confidence, THIN_DATA_MAX_CONFIDENCE),
  })

  return {
    reasoning_pattern: cap(extraction.reasoning_pattern),
    reasoning_direction: cap(extraction.reasoning_direction),
    epistemic_stance: cap(extraction.epistemic_stance),
    vocabulary_signature: cap(extraction.vocabulary_signature),
    metaphor_domains: cap(extraction.metaphor_domains),
    argument_structure: cap(extraction.argument_structure),
    prose_habits: cap(extraction.prose_habits),
    elevation_notes: cap(extraction.elevation_notes),
  }
}

// ---------------------------------------------------------------------------
// Claude
// ---------------------------------------------------------------------------

async function callClaude(userMessage: string): Promise<string> {
  const apiRes = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': Deno.env.get('ANTHROPIC_API_KEY')!,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 2560,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: userMessage }],
    }),
  })

  if (!apiRes.ok) {
    const errText = await apiRes.text().catch(() => '')
    throw new Error(`Anthropic API error: ${apiRes.status} ${errText.slice(0, 200)}`)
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

// ---------------------------------------------------------------------------
// Per-user extraction
// ---------------------------------------------------------------------------

type ExtractForUserResult =
  | { ok: true; profile: LinguisticProfile }
  | { ok: true; skipped: true; reason: string }
  | { ok: false; error: string }

async function extractForUser(
  supabase: ReturnType<typeof createClient>,
  userId: string
): Promise<ExtractForUserResult> {
  const { data: ideas, error: ideasError } = await supabase
    .from('ideas')
    .select('id, raw_content, created_at, themes')
    .eq('user_id', userId)
    .is('deletion_scheduled_at', null)
    .order('created_at', { ascending: true })

  if (ideasError) {
    return { ok: false, error: `ideas fetch failed: ${ideasError.message}` }
  }

  const ideaRows = (ideas ?? []) as IdeaRow[]
  const ideaCount = ideaRows.length

  if (!ideas || ideas.length < MIN_IDEAS) {
    return { ok: true, skipped: true, reason: 'fewer than 5 ideas — skipped' }
  }

  const { data: profile, error: profileError } = await supabase
    .from('user_profiles')
    .select('expression_samples, style_fingerprint')
    .eq('user_id', userId)
    .maybeSingle()

  if (profileError) {
    return { ok: false, error: `profile fetch failed: ${profileError.message}` }
  }

  const writingSamples = (profile?.expression_samples ?? []).filter(
    (s: unknown): s is string => typeof s === 'string' && s.trim().length > 0
  )

  const { data: sessionMessages } = await supabase
    .from('session_messages')
    .select('content, created_at, role')
    .eq('user_id', userId)
    .eq('role', 'user')
    .order('created_at', { ascending: false })
    .limit(100)

  const prepared = prepareIdeasForPrompt(ideaRows)

  const userMessage = buildUserMessage({
    ideaCount,
    prepared,
    writingSamples,
    styleFingerprint: profile?.style_fingerprint ?? null,
    sessionMessages: (sessionMessages ?? []) as SessionMessageRow[],
  })

  let rawText: string
  try {
    rawText = await callClaude(userMessage)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[linguistic-extractor] Claude failed user=%s: %s', userId, msg)
    return { ok: false, error: msg }
  }

  let parsed: unknown
  try {
    parsed = parseClaudeJson(rawText)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[linguistic-extractor] JSON parse failed user=%s: %s', userId, msg)
    return { ok: false, error: msg }
  }

  const extraction = parseExtraction(parsed)
  if (!extraction) {
    console.error('[linguistic-extractor] validation failed user=%s', userId)
    return { ok: false, error: 'invalid extraction schema from Claude' }
  }

  const capped = applyThinDataCap(extraction, ideaCount)

  const ideasInPrompt =
    prepared.mode === 'full'
      ? prepared.foundational.length
      : prepared.foundational.length + prepared.recent.length

  const linguisticProfile: LinguisticProfile = {
    ...capped,
    extracted_at: new Date().toISOString(),
    idea_count: ideaCount,
    writing_sample_count: writingSamples.length,
    ideas_in_prompt: ideasInPrompt,
    thin_data: ideaCount < THIN_DATA_IDEA_THRESHOLD,
  }

  const { error: updateError } = await supabase
    .from('user_profiles')
    .update({ linguistic_profile: linguisticProfile })
    .eq('user_id', userId)

  if (updateError) {
    return { ok: false, error: `profile update failed: ${updateError.message}` }
  }

  return { ok: true, profile: linguisticProfile }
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

  if (error) {
    throw new Error(`active users fetch failed: ${error.message}`)
  }

  const ids = new Set<string>()
  for (const row of data ?? []) {
    if (row.user_id) ids.add(row.user_id as string)
  }

  const candidates = [...ids]
  if (candidates.length === 0) return []

  const { data: liveIdeas, error: countError } = await supabase
    .from('ideas')
    .select('user_id')
    .is('deletion_scheduled_at', null)
    .in('user_id', candidates)

  if (countError) {
    throw new Error(`idea count fetch failed: ${countError.message}`)
  }

  const ideaCounts = new Map<string, number>()
  for (const row of liveIdeas ?? []) {
    if (row.user_id) {
      const id = row.user_id as string
      ideaCounts.set(id, (ideaCounts.get(id) ?? 0) + 1)
    }
  }

  return candidates.filter((userId) => (ideaCounts.get(userId) ?? 0) >= MIN_IDEAS)
}

// ---------------------------------------------------------------------------
// HTTP handler
// ---------------------------------------------------------------------------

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
    const userIds = body.user_id
      ? [body.user_id]
      : await listActiveUserIds(supabase)

    if (userIds.length === 0) {
      pingHealthcheck()
      return json({ ok: true, processed: 0, succeeded: 0, failed: 0, results: [] })
    }

    const results = await Promise.all(
      userIds.map(async (userId) => {
        try {
          const result = await extractForUser(supabase, userId)
          return {
            user_id: userId,
            ok: result.ok,
            ...('profile' in result
              ? { linguistic_profile: result.profile }
              : 'skipped' in result
                ? { skipped: true, reason: result.reason }
                : { error: result.error }),
          }
        } catch (err) {
          console.error(`[linguistic-extractor] user ${userId} failed:`, err)
          return { user_id: userId, ok: false, error: String(err) }
        }
      })
    )

    const succeeded = results.filter((r) => r.ok && !('skipped' in r && r.skipped)).length
    const failed = results.filter((r) => !r.ok).length

    pingHealthcheck()

    return json({
      ok: failed === 0,
      processed: results.length,
      succeeded,
      failed,
      results,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[linguistic-extractor] fatal: %s', msg)
    return json({ ok: false, error: msg }, 500)
  }
})
