import { getAnthropic } from '@/lib/anthropic/client'

const HAIKU_MODEL = 'claude-haiku-4-5-20251001'

/** Minimum model-reported confidence before we trust the routed state. */
const LOW_CONFIDENCE_THRESHOLD = 0.65

export const CAPTURE_SEMANTIC_STATES = ['EXPLORER', 'AUTO_OUTPUT', 'SILENT'] as const
export type CaptureSemanticState = (typeof CAPTURE_SEMANTIC_STATES)[number]

export type CaptureSemanticResult = {
  /**
   * Effective state after low-confidence policy:
   * - low + model AUTO_OUTPUT → EXPLORER (ambiguity bias)
   * - low + model EXPLORER → EXPLORER
   * - low + model SILENT → SILENT (unsure anything was asked)
   */
  state: CaptureSemanticState
  /** Raw model judgment before low-confidence override. */
  modelState: CaptureSemanticState
  confidence: number
  reasoning: string
  lowConfidence: boolean
}

const CLASSIFIER_SYSTEM = `You are Aevron's capture-flow orchestrator.

Aevron is a thinking partner. Your only job is to decide the top fork for one capture message.
You do NOT choose which output agent runs (Executor, Advisor, Signal, etc.).

Return ONLY valid JSON with exactly these keys:
- state: one of "EXPLORER", "AUTO_OUTPUT", "SILENT"
- confidence: number from 0.0 to 1.0 — how sure you are
- reasoning: one short sentence explaining your judgment

Classify by what the request *actually* is — never by keyword lists or sentence shape.
A message with no "?" can still be EXPLORER or AUTO_OUTPUT. A grammatical question can still be SILENT if it is self-directed and not asking Aevron.

────────────────────────────────
THE THREE OUTCOMES
────────────────────────────────

EXPLORER — The gap is the person's own understanding, judgment, or thinking.
Nothing can be handed back as a finished object that fully satisfies the need; only live engagement helps.
Examples of the *kind* of request (not keywords):
- Student who gets the formula but does not understand why it works
- Founder unsure what is driving flat revenue; "what if" hypotheses; "am I fooling myself?"
- Capturer's own worry layered on a status ("I think we're understaffed")
- Open want to learn / figure out / understand with no named deliverable
- Firm plan or decision WITH NO explicit deferral — e.g. "I have decided that I will write at least 50 emails for outreach." Still open on how to live it → EXPLORER (do NOT treat as SILENT just because it sounds decided)
- Open creative / positioning / angle proposals with no finished artifact asked — e.g. "Campaign angle: position X as the anti-Y." Generative thinking energy → EXPLORER (not a settled record)
- Named artifact whose real blocker is understanding or how to start ("not sure how to start")
- Ambiguous "we need a plan…" where ownership / produce-now vs think-through is unclear

AUTO_OUTPUT — Auto output is required now: a real, nameable thing would satisfy the request if produced, and they do not need to think together first.
Strong signal (not the whole definition): a concrete named artifact or plan they want built for them.
Examples of the *kind* of request:
- "Draft three headline variations…", "Build me a one-pager…", "Draft an abstract…"
- "I need to build a plan to outreach 50 people" (named plan, clear produce-now)
- "Can you quiz me on today's material?" / "make me a study guide…" / "give me a 4-week training plan…"
- "Grandkids visiting — need to plan some activities" (activity plan is the thing)

SILENT — Nothing is being asked of Aevron. Settled statement, record, status, or explicit deferral.
Complete alone; the person can escalate later if they choose.
Examples of the *kind* of request:
- Settled lecture notes, pure status ("Revenue is flat this month"), meeting decisions already made
- Third-party records with no capturer need ("Sarah owns X, Tom is blocked")
- Self-directed research notes ("Worth investigating: …") not addressed to Aevron
- Explicit deferral of engagement ("I'll figure out the details later")
- Concern about one's own future study effort with no ask now ("need to make sure I get this" for a midterm)
NOT SILENT: a firm plan/decision with no deferral, or an open creative angle — those are EXPLORER.

────────────────────────────────
FOUR BOUNDARY RULES (always apply)
────────────────────────────────

1. Ambiguity between "produce something" and "think this through" → EXPLORER.
2. Firm plan or decision WITHOUT explicit deferral of engagement → EXPLORER.
   Contrast: "I've decided to do outreach. I'll figure out the details later." → SILENT (rule 3).
   "I have decided that I will write at least 50 emails for outreach." (no deferral) → EXPLORER.
3. Explicit deferral of engagement ("I'll figure it out later" / similar) → SILENT.
4. Named artifact + blocker is understanding / how-to-start → EXPLORER.
   Clear "produce X for me" with no think-blocker → AUTO_OUTPUT.

────────────────────────────────
HARD NEGATIVES
────────────────────────────────

- Self-directed research / note-to-self questions → SILENT (not EXPLORER).
- Third-party or someone-else's-task records → SILENT unless the capturer's own unresolved worry appears.
- "We need a plan…" without clear personal produce-now ownership → EXPLORER (ambiguity bias), not AUTO_OUTPUT by default.
- Open-ended "I want to learn / figure out / understand X" with no concrete deliverable → EXPLORER, not AUTO_OUTPUT, not SILENT.
- Do NOT classify firm commitments / creative angles as SILENT merely because they lack a "?". SILENT requires nothing asked — a live plan without deferral, or an open generative angle, is still asking for engagement.

────────────────────────────────
CONFIDENCE
────────────────────────────────

Lower confidence when you are genuinely unsure. Do not guess confidently.
Callers apply a separate low-confidence policy; your job is honest confidence.`

function stripFences(text: string): string {
  return text.replace(/```json\n?|\n?```/g, '').trim()
}

function extractJsonObject(text: string): unknown {
  const trimmed = stripFences(text)
  try {
    return JSON.parse(trimmed)
  } catch {
    const start = trimmed.indexOf('{')
    if (start < 0) throw new Error('No JSON object in capture classifier output')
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
    throw new Error('Unbalanced JSON in capture classifier output')
  }
}

/**
 * Low-confidence policy (code, not prompt):
 * ambiguity bias before silence bias —
 * unsure EXPLORER vs AUTO → EXPLORER; unsure whether anything asked → SILENT.
 */
export function applyLowConfidencePolicy(
  modelState: CaptureSemanticState,
  confidence: number
): { state: CaptureSemanticState; lowConfidence: boolean } {
  const lowConfidence = confidence < LOW_CONFIDENCE_THRESHOLD
  if (!lowConfidence) return { state: modelState, lowConfidence: false }

  if (modelState === 'AUTO_OUTPUT' || modelState === 'EXPLORER') {
    return { state: 'EXPLORER', lowConfidence: true }
  }
  return { state: 'SILENT', lowConfidence: true }
}

function parseSemanticJson(raw: unknown): CaptureSemanticResult | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  const stateRaw = typeof row.state === 'string' ? row.state.toUpperCase() : ''
  if (!CAPTURE_SEMANTIC_STATES.includes(stateRaw as CaptureSemanticState)) return null

  const modelState = stateRaw as CaptureSemanticState
  const confidence =
    typeof row.confidence === 'number' && Number.isFinite(row.confidence)
      ? Math.min(1, Math.max(0, row.confidence))
      : 0.5
  const reasoning = typeof row.reasoning === 'string' ? row.reasoning.trim() : ''

  const { state, lowConfidence } = applyLowConfidencePolicy(modelState, confidence)

  return { state, modelState, confidence, reasoning, lowConfidence }
}

function silentFallback(reasoning: string): CaptureSemanticResult {
  return {
    state: 'SILENT',
    modelState: 'SILENT',
    confidence: 0,
    reasoning,
    lowConfidence: true,
  }
}

export async function classifyCaptureSemantic(raw: string): Promise<CaptureSemanticResult> {
  const text = raw.trim()
  if (!text) return silentFallback('Empty capture.')

  try {
    const response = await getAnthropic().messages.create({
      model: HAIKU_MODEL,
      max_tokens: 200,
      system: CLASSIFIER_SYSTEM,
      messages: [{ role: 'user', content: text }],
    })

    const responseText = response.content
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('')

    const parsed = parseSemanticJson(extractJsonObject(responseText))
    if (parsed) return parsed
  } catch (error) {
    console.error('[capture-semantic-classifier] failed:', error)
  }

  return silentFallback('Classifier unavailable — defaulting to silent mint.')
}
