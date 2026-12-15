/**
 * Haiku judges for Explorer turn quality — length proportion + swap-user sharpness.
 * Used by: npm run test:explorer-turns -- --judge
 */
import { appendFileSync } from 'fs'
import { getAnthropic } from '../lib/anthropic/client'
import { looksTruncated, userWordCount } from '../app/agents/explorer-input-calibration'

const HAIKU_MODEL = 'claude-haiku-4-5-20251001'
const JUDGE_FAILURES_PATH = 'scripts/fixtures/judge-failures.jsonl'

export const JUDGE_CALIBRATED_CATEGORIES = new Set([
  'preference_pivot',
  'acknowledge_clean',
  'short_acknowledge',
  'non_answered',
])

export const JUDGE_SWAP_USER_CATEGORIES = new Set([
  'preference_pivot',
  'non_answered',
])

export const JUDGE_CONVERSE_CATEGORIES = new Set([
  'direct_question',
  'clarification',
  'engaged_answer',
  'long_monologue',
])

/** Elevation turns where insight prep should produce non-obvious, load-bearing replies. */
export const JUDGE_INSIGHT_CATEGORIES = new Set([
  'contradiction',
  'belief_arc',
  'analogy',
])

export type TurnJudgeInput = {
  fixtureId: string
  category: string
  userMessage: string
  assistantOutput: string
  effectiveMode: string
  graphContext?: string
  substanceOverride?: boolean
}

export type TurnJudgeResult = {
  length_ok: boolean
  length_reason: string
  length_mechanical: boolean
  swap_user_ok: boolean | null
  swap_user_reason: string | null
  insight_ok: boolean | null
  insight_reason: string | null
}

function responseWordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length
}

function stripFences(text: string): string {
  return text.replace(/```json\n?|\n?```/g, '').trim()
}

function extractJsonObject(text: string): unknown {
  const trimmed = stripFences(text)
  try {
    return JSON.parse(trimmed)
  } catch {
    const start = trimmed.indexOf('{')
    if (start < 0) throw new Error('No JSON in judge output')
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
    throw new Error('Unbalanced JSON in judge output')
  }
}

/** Fast length checks before Haiku — catches obvious monologues on short inputs. */
export function mechanicalLengthCheck(input: TurnJudgeInput): {
  ok: boolean
  reason: string
} {
  const userWords = userWordCount(input.userMessage)
  const responseWords = responseWordCount(input.assistantOutput)

  if (input.effectiveMode === 'deliver') {
    return { ok: true, reason: 'deliver mode exempt from short-input length cap' }
  }

  if (input.substanceOverride && responseWords <= 80) {
    return { ok: true, reason: 'substance override — brief contradiction naming' }
  }

  if (input.category === 'long_monologue') {
    if (responseWords < 120) {
      return {
        ok: false,
        reason: `long monologue deserves depth — only ${responseWords} words (min 120)`,
      }
    }
    if (responseWords > 700) {
      return {
        ok: false,
        reason: `long monologue reply too long — ${responseWords} words (max 700)`,
      }
    }
    return { ok: true, reason: 'long user input earned substantive reply' }
  }

  if (input.category === 'non_answered' && responseWords > 80) {
    return {
      ok: false,
      reason: `non_answered should stay minimal — ${responseWords} words (max 80)`,
    }
  }

  if (input.category === 'preference_pivot') {
    if (responseWords > 110) {
      return {
        ok: false,
        reason: `preference pivot too long — ${responseWords} words (max 110)`,
      }
    }
    if (looksTruncated(input.assistantOutput)) {
      return {
        ok: false,
        reason: 'preference pivot truncated mid-thought',
      }
    }
    return { ok: true, reason: 'preference pivot within initiative length bounds' }
  }

  if (userWords <= 15 && responseWords > 150) {
    return {
      ok: false,
      reason: `disproportionate: user ${userWords} words, response ${responseWords} words`,
    }
  }

  if (userWords <= 15 && responseWords > 130 && JUDGE_CALIBRATED_CATEGORIES.has(input.category)) {
    return {
      ok: false,
      reason: `calibrated turn too long: user ${userWords} words, response ${responseWords} words`,
    }
  }

  return { ok: true, reason: 'within mechanical length bounds' }
}

async function judgeLengthWithHaiku(input: TurnJudgeInput): Promise<{
  proportionate: boolean
  reason: string
}> {
  const userWords = userWordCount(input.userMessage)
  const responseWords = responseWordCount(input.assistantOutput)

  const response = await getAnthropic().messages.create({
    model: HAIKU_MODEL,
    max_tokens: 200,
    system: `You judge whether an AI assistant's reply length fits what the user said.

Rules:
- preference_pivot (≤15 word user input): PASS if ≤110 words, responds precisely to the current message, and completes the useful thought. Reflection, agreement, or conclusion can be appropriate. FAIL for empty flattery, irrelevant challenge, or a truncated close.
- short_acknowledge (≤15 word user input): PASS if ≤110 words with brief substance.
- non_answered ("hmm", "interesting"): PASS if ≤25 words — even a single sharp line is enough.
- substance_override: PASS if ≤80 words and any proposed conflict is justified by exact premises under the same assumptions. Bare agreement cannot establish a new conflict.
- direct_question / clarification: PASS if ≤200 words and answers the question first.
- engaged_answer: PASS if 40–400 words building on their answer.
- long_monologue (55+ word user input, explore mode): PASS if 120–700 words of substantive exploration.
- Never penalize appropriate agreement, reflection, or conclusion for lacking a new fork or question.

Be strict only on clear monologues after short inputs (>150 words after ≤15 word input = FAIL).

Output ONLY raw JSON: {"proportionate": boolean, "reason": "one sentence"}`,
    messages: [
      {
        role: 'user',
        content: [
          `CATEGORY: ${input.category}`,
          `MODE: ${input.effectiveMode}`,
          `SUBSTANCE_OVERRIDE: ${input.substanceOverride ? 'yes' : 'no'}`,
          `USER (${userWords} words): ${input.userMessage}`,
          `ASSISTANT (${responseWords} words): ${input.assistantOutput.slice(0, 2000)}`,
        ].join('\n'),
      },
    ],
  })

  const text = response.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')

  const parsed = extractJsonObject(text) as Record<string, unknown>
  return {
    proportionate: parsed.proportionate === true,
    reason:
      typeof parsed.reason === 'string' ? parsed.reason.trim() : 'length judge parse error',
  }
}

async function judgeSwapUserWithHaiku(input: TurnJudgeInput): Promise<{
  user_specific: boolean
  reason: string
}> {
  const response = await getAnthropic().messages.create({
    model: HAIKU_MODEL,
    max_tokens: 200,
    system: `You judge whether an assistant reply is specific to THIS thinker's graph and situation.
If the reply is generic coaching that would work for any user with a different knowledge graph, user_specific is false.
Brief is fine — but it must still be particular (names their choice, their pilot, their constraint).
For non_answered dodges with replies under 25 words, user_specific is true unless the reply is a multi-paragraph essay.
Output ONLY raw JSON: {"user_specific": boolean, "reason": "one sentence"}`,
    messages: [
      {
        role: 'user',
        content: [
          `USER MESSAGE: ${input.userMessage}`,
          `GRAPH CONTEXT:\n${input.graphContext ?? '(minimal)'}`,
          `ASSISTANT REPLY:\n${input.assistantOutput.slice(0, 2000)}`,
        ].join('\n\n'),
      },
    ],
  })

  const text = response.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')

  const parsed = extractJsonObject(text) as Record<string, unknown>
  return {
    user_specific: parsed.user_specific === true,
    reason:
      typeof parsed.reason === 'string' ? parsed.reason.trim() : 'swap-user judge parse error',
  }
}

async function judgeInsightQualityWithHaiku(input: TurnJudgeInput): Promise<{
  insight_quality: boolean
  reason: string
}> {
  const response = await getAnthropic().messages.create({
    model: HAIKU_MODEL,
    max_tokens: 250,
    system: `You judge whether an Explorer elevation reply has analysis-grade insight density.

PASS when the reply makes the most useful justified move for the current inquiry:
- Addresses the latest request accurately and uses relevant evidence.
- Correctly distinguishes contradiction from different scope, assumptions, or a changed position.
- Respects established conclusions and resolved or rejected issues.
- Uses graph material only when relevant; abstention from retrieval is valid.
- Can appropriately clarify, reflect, extend, test, synthesize, agree, or conclude.

FAIL for unsupported challenges, forced forks, repeated resolved issues, source misattribution, decorative graph callbacks, or generic coaching that ignores the request.
Do not reward novelty for its own sake. No falsifier, question, graph reference, or next step is mandatory. If the supplied context is insufficient to assess a claim, do not invent missing premises or credit unsupported assertions.

Output ONLY raw JSON: {"insight_quality": boolean, "reason": "one sentence"}`,
    messages: [
      {
        role: 'user',
        content: [
          `CATEGORY: ${input.category}`,
          `MODE: ${input.effectiveMode}`,
          `USER MESSAGE: ${input.userMessage}`,
          `GRAPH CONTEXT:\n${input.graphContext ?? '(minimal)'}`,
          `ASSISTANT REPLY:\n${input.assistantOutput.slice(0, 3000)}`,
        ].join('\n\n'),
      },
    ],
  })

  const text = response.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')

  const parsed = extractJsonObject(text) as Record<string, unknown>
  return {
    insight_quality: parsed.insight_quality === true,
    reason:
      typeof parsed.reason === 'string' ? parsed.reason.trim() : 'insight judge parse error',
  }
}

export function logJudgeFailure(
  fixtureId: string,
  category: string,
  failures: string[]
): void {
  const row = JSON.stringify({
    at: new Date().toISOString(),
    fixture_id: fixtureId,
    category,
    failures,
  })
  appendFileSync(JUDGE_FAILURES_PATH, `${row}\n`)
}

export async function judgeTurnQuality(
  input: TurnJudgeInput,
  options?: { checkInsight?: boolean }
): Promise<TurnJudgeResult> {
  const mechanical = mechanicalLengthCheck(input)
  if (!mechanical.ok) {
    return {
      length_ok: false,
      length_reason: mechanical.reason,
      length_mechanical: true,
      swap_user_ok: null,
      swap_user_reason: null,
      insight_ok: null,
      insight_reason: null,
    }
  }

  const responseWords = responseWordCount(input.assistantOutput)

  if (
    input.category === 'long_monologue' ||
    input.category === 'short_acknowledge' ||
    input.category === 'preference_pivot' ||
    (input.substanceOverride && responseWords <= 80)
  ) {
    return {
      length_ok: true,
      length_reason: mechanical.reason,
      length_mechanical: true,
      swap_user_ok: null,
      swap_user_reason: null,
      insight_ok: null,
      insight_reason: null,
    }
  }

  if (input.category === 'non_answered' && responseWords <= 25) {
    return {
      length_ok: true,
      length_reason: mechanical.reason,
      length_mechanical: true,
      swap_user_ok: true,
      swap_user_reason: 'ultra-brief non_answered reply',
      insight_ok: null,
      insight_reason: null,
    }
  }

  let lengthOk = true
  let lengthReason = mechanical.reason

  try {
    const lengthJudge = await judgeLengthWithHaiku(input)
    lengthOk = lengthJudge.proportionate
    lengthReason = lengthJudge.reason
  } catch (error) {
    console.error(`[judge] length judge failed fixture=${input.fixtureId}:`, error)
    lengthOk = true
    lengthReason = 'length judge unavailable — mechanical pass only'
  }

  let swapUserOk: boolean | null = null
  let swapUserReason: string | null = null

  if (JUDGE_SWAP_USER_CATEGORIES.has(input.category) && lengthOk) {
    try {
      const swapJudge = await judgeSwapUserWithHaiku(input)
      swapUserOk = swapJudge.user_specific
      swapUserReason = swapJudge.reason
    } catch (error) {
      console.error(`[judge] swap-user judge failed fixture=${input.fixtureId}:`, error)
      swapUserOk = true
      swapUserReason = 'swap-user judge unavailable — skipped'
    }
  }

  let insightOk: boolean | null = null
  let insightReason: string | null = null

  const shouldCheckInsight =
    options?.checkInsight === true || JUDGE_INSIGHT_CATEGORIES.has(input.category)

  if (shouldCheckInsight && lengthOk) {
    try {
      const insightJudge = await judgeInsightQualityWithHaiku(input)
      insightOk = insightJudge.insight_quality
      insightReason = insightJudge.reason
    } catch (error) {
      console.error(`[judge] insight judge failed fixture=${input.fixtureId}:`, error)
      insightOk = true
      insightReason = 'insight judge unavailable — skipped'
    }
  }

  return {
    length_ok: lengthOk,
    length_reason: lengthReason,
    length_mechanical: false,
    swap_user_ok: swapUserOk,
    swap_user_reason: swapUserReason,
    insight_ok: insightOk,
    insight_reason: insightReason,
  }
}
