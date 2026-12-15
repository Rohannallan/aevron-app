// Implication Engine — finds unstated logical consequences across the user's
// explicitly stated positions. Runs post-Connector on position-bearing captures.
// Output feeds Signal, Validator, and Advisor as additional context.
// Never generates implications from agent outputs — only from user's own words.

import type { SupabaseClient } from '@supabase/supabase-js'
import { getAnthropic } from '@/lib/anthropic/client'
import { sanitizeClaimInsight } from '@/lib/claims'
import { isPairClaimKilled, parseConnectionPriors } from '@/lib/connections/agency'

const MODEL = 'claude-haiku-4-5-20251001'
const MAX_PREMISES = 8
const MAX_CHARS_PER_PREMISE = 500
const MIN_CONFIDENCE = 0.55
const MIN_OTHER_THEME_SOURCES = 2

interface Premise {
  text: string
  source: 'capture' | 'session_conclusion'
  source_id: string
}

export interface DerivedImplication {
  premise_a: string
  premise_a_source: 'capture' | 'session_conclusion'
  premise_a_id: string
  premise_b: string
  premise_b_source: 'capture' | 'session_conclusion'
  premise_b_id: string
  implication: string
  wrong_if: string | null
  confidence: number
  verdict?: 'keep' | 'kill' | null
}

export interface ImplicationEngineOutput {
  implications: DerivedImplication[]
  ran_at: string
  premises_checked: number
}

export function isPositionBearingCapture(
  intent: string | null,
  posture: string | null
): boolean {
  if (!intent || !posture) return false
  if (posture !== 'closed') return false
  return intent === 'reflective' || intent === 'generative' || intent === 'observational'
}

export async function countThemeRelatedSources(
  ideaId: string,
  userId: string,
  themes: string[],
  supabase: SupabaseClient
): Promise<number> {
  if (!themes.length) return 0

  const { data: relatedIdeas } = await supabase
    .from('ideas')
    .select('id')
    .eq('user_id', userId)
    .neq('id', ideaId)
    .eq('status', 'connected')
    .overlaps('themes', themes)

  const relatedIdeaIds = new Set((relatedIdeas ?? []).map((idea) => idea.id))
  let count = relatedIdeaIds.size

  const { data: sessions } = await supabase
    .from('exploration_sessions')
    .select('id, idea_id, state')
    .eq('user_id', userId)
    .eq('status', 'completed')
    .not('state->key_conclusions', 'eq', '[]')

  const sessionIdeaIds = [
    ...new Set(
      (sessions ?? [])
        .map((session) => session.idea_id)
        .filter((sessionIdeaId) => !relatedIdeaIds.has(sessionIdeaId))
    ),
  ]

  const sessionThemesByIdeaId = new Map<string, string[]>()
  if (sessionIdeaIds.length > 0) {
    const { data: sessionIdeas } = await supabase
      .from('ideas')
      .select('id, themes')
      .in('id', sessionIdeaIds)

    for (const idea of sessionIdeas ?? []) {
      sessionThemesByIdeaId.set(idea.id, idea.themes ?? [])
    }
  }

  for (const session of sessions ?? []) {
    const conclusions =
      (session.state as { key_conclusions?: string[] })?.key_conclusions ?? []
    if (!conclusions.length) continue

    if (relatedIdeaIds.has(session.idea_id)) {
      count++
      continue
    }

    const sessionThemes = sessionThemesByIdeaId.get(session.idea_id) ?? []
    if (sessionThemes.some((theme) => themes.includes(theme))) {
      count++
    }
  }

  return count
}

export { MIN_OTHER_THEME_SOURCES }

export async function runImplicationEngine(
  ideaId: string,
  userId: string,
  rawContent: string,
  themes: string[],
  supabase: SupabaseClient
): Promise<ImplicationEngineOutput | null> {
  try {
    if (!themes?.length) return null

    const { data: relatedIdeas } = await supabase
      .from('ideas')
      .select('id, raw_content, themes')
      .eq('user_id', userId)
      .neq('id', ideaId)
      .eq('status', 'connected')
      .overlaps('themes', themes)
      .limit(6)

    const { data: sessions } = await supabase
      .from('exploration_sessions')
      .select('id, idea_id, state')
      .eq('user_id', userId)
      .eq('status', 'completed')
      .not('state->key_conclusions', 'eq', '[]')
      .limit(5)

    const premises: Premise[] = []

    premises.push({
      text: rawContent.slice(0, MAX_CHARS_PER_PREMISE),
      source: 'capture',
      source_id: ideaId,
    })

    for (const idea of relatedIdeas ?? []) {
      if (premises.length >= MAX_PREMISES) break
      premises.push({
        text: idea.raw_content.slice(0, MAX_CHARS_PER_PREMISE),
        source: 'capture',
        source_id: idea.id,
      })
    }

    for (const session of sessions ?? []) {
      const conclusions =
        (session.state as { key_conclusions?: string[] })?.key_conclusions ?? []
      for (const conclusion of conclusions) {
        if (premises.length >= MAX_PREMISES) break
        premises.push({
          text: conclusion.slice(0, MAX_CHARS_PER_PREMISE),
          source: 'session_conclusion',
          source_id: session.id,
        })
      }
    }

    if (premises.length < 2) return null

    const premiseList = premises
      .map((p, i) => `[${i + 1}] (${p.source}) ${p.text}`)
      .join('\n\n')

    const msg = await getAnthropic().messages.create({
      model: MODEL,
      max_tokens: 1000,
      messages: [
        {
          role: 'user',
          content: `You are finding unstated logical implications across a person's explicitly stated beliefs and conclusions.

CRITICAL RULES:
- Only derive implications that LOGICALLY FOLLOW from combining two or more of the premises below
- Never invent a premise that isn't stated
- Never surface an implication the person has already stated explicitly
- Every implication must cite exactly which premises it derives from
- If no genuine logical implication exists, return empty array. Do not force one
- Confidence reflects how certain the logical connection is, not how interesting the implication is
- implication: at most 25 words. Concrete. No em dashes. Do not paraphrase either premise. Do not invent abstract nouns
- wrong_if: one concrete falsifier (at most 20 words). What would have to be true for the implication to fail. Not a restatement of the implication

PREMISES (these are the person's own stated positions and settled conclusions):
${premiseList}

Find 0-2 unstated logical implications that follow from combining any two or more of these premises. An implication is valid only if: given the two premises, a rational person would have to accept the implication as well.

Return ONLY valid JSON, no markdown:
{
  "implications": [
    {
      "premise_a_index": <1-based index>,
      "premise_b_index": <1-based index>,
      "implication": "the specific unstated consequence that logically follows",
      "wrong_if": "the implication would be false if this were true",
      "confidence": <0.0-1.0>
    }
  ]
}`,
        },
      ],
    })

    const text = msg.content.find((b) => b.type === 'text')?.text ?? '{}'
    const clean = text.replace(/```json|```/g, '').trim()
    const parsed = JSON.parse(clean) as {
      implications: Array<{
        premise_a_index: number
        premise_b_index: number
        implication: string
        wrong_if?: string | null
        confidence: number
      }>
    }

    const implications: DerivedImplication[] = (parsed.implications ?? [])
      .filter((i) => i.confidence >= MIN_CONFIDENCE)
      .slice(0, 2)
      .map((i) => {
        const a = premises[i.premise_a_index - 1]
        const b = premises[i.premise_b_index - 1]
        if (!a || !b) return null
        const implication = sanitizeClaimInsight(i.implication, a.text, b.text)
        if (!implication) return null
        return {
          premise_a: a.text,
          premise_a_source: a.source,
          premise_a_id: a.source_id,
          premise_b: b.text,
          premise_b_source: b.source,
          premise_b_id: b.source_id,
          implication,
          wrong_if: sanitizeClaimInsight(i.wrong_if, a.text, b.text),
          confidence: i.confidence,
        }
      })
      .filter((row): row is DerivedImplication => row !== null)

    const { data: profile } = await supabase
      .from('user_profiles')
      .select('connection_priors')
      .eq('user_id', userId)
      .maybeSingle()
    const priors = parseConnectionPriors(profile?.connection_priors)
    const liveImplications = implications.filter(
      (row) => !isPairClaimKilled(priors, row.premise_a_id, row.premise_b_id)
    )

    const output: ImplicationEngineOutput = {
      implications: liveImplications,
      ran_at: new Date().toISOString(),
      premises_checked: premises.length,
    }

    console.log(
      `[implication-engine] idea=${ideaId} premises=${premises.length} implications=${liveImplications.length}`
    )

    return output
  } catch (err) {
    console.error(`[implication-engine] failed idea=${ideaId}:`, err)
    return null
  }
}
