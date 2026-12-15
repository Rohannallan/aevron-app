import Anthropic from '@anthropic-ai/sdk'
import { NextResponse } from 'next/server'
import {
  finalizeConnectorClaim,
  parseSemanticRelationshipType,
  sanitizeClaimInsight,
  type SemanticRelationshipType,
} from '@/lib/claims'

const client = new Anthropic()

const MODEL = 'claude-sonnet-4-6'
const MAX_TOKENS = 280
const MAX_THOUGHT_CHARS = 2000

const SYSTEM_PROMPT = `You are Aevron's connection intelligence for a new thinker with no graph history yet. You receive two raw thoughts. Type the relation or stay silent. Do not mint a unifying thesis.

relationship_type:
- same_thought: restatement. insight must be null
- supports: one thought makes the other stronger
- tests: one is a test or counterexample of the other
- contradicts: mutually exclusive claims
- elaborates: one specifies the other without being the same thought
- similar: proximity only. insight must be null

insight: optional one clause, at most 25 words, nouns from the two thoughts. No em-dash. No "may function as", "what becomes thinkable", "the real work is". If you cannot write that clause, null.

RULES:
- Be conservative — trivial thematic overlap is similar with insight null
- When contradiction is true, relationship_type is contradicts and contradiction_reason explains the conflict; otherwise contradiction_reason is null
- Return only valid JSON, no markdown, no preamble

{
  "relationship_type": "<same_thought|supports|tests|contradicts|elaborates|similar>",
  "insight": "<one clause or null>",
  "contradiction": <true|false>,
  "contradiction_reason": "<2–3 sentences or null>"
}`

function trimThought(value: unknown): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  return trimmed.length > MAX_THOUGHT_CHARS
    ? trimmed.slice(0, MAX_THOUGHT_CHARS)
    : trimmed
}

function extractText(content: Anthropic.Messages.Message['content']): string {
  const block = content.find(b => b.type === 'text')
  return block?.type === 'text' ? block.text.trim() : ''
}

function parseResponse(text: string, thoughtA: string, thoughtB: string): {
  insight: string | null
  contradiction: boolean
  contradiction_reason: string | null
  relationship_type: SemanticRelationshipType | 'similar'
} | null {
  const cleaned = text.replace(/```json\n?|\n?```/g, '').trim()
  try {
    const parsed = JSON.parse(cleaned) as {
      insight?: unknown
      contradiction?: unknown
      contradiction_reason?: unknown
      relationship_type?: unknown
    }
    const contradiction = parsed.contradiction === true
    const relationship_type: SemanticRelationshipType | 'similar' =
      contradiction
        ? 'contradicts'
        : parseSemanticRelationshipType(parsed.relationship_type) ?? 'similar'
    const rawInsight =
      typeof parsed.insight === 'string' && parsed.insight.trim()
        ? parsed.insight.trim()
        : null
    const finalized = finalizeConnectorClaim(
      {
        connection_score: 0.5,
        insight: rawInsight,
        insight_score: rawInsight ? 0.6 : 0,
        contradiction,
        relationship_type,
      },
      thoughtA,
      thoughtB
    )
    const contradiction_reason =
      finalized.contradiction &&
      typeof parsed.contradiction_reason === 'string' &&
      parsed.contradiction_reason.trim()
        ? parsed.contradiction_reason.trim()
        : null
    return {
      insight: sanitizeClaimInsight(finalized.insight, thoughtA, thoughtB),
      contradiction: finalized.contradiction,
      contradiction_reason,
      relationship_type: finalized.relationship_type,
    }
  } catch {
    return null
  }
}

// PUBLIC ROUTE: onboarding runs before an account exists
export async function POST(request: Request) {
  try {
    let body: { thoughtA?: unknown; thoughtB?: unknown }
    try {
      body = (await request.json()) as {
        thoughtA?: unknown
        thoughtB?: unknown
      }
    } catch {
      return NextResponse.json({ error: 'thoughtA and thoughtB required' }, {
        status: 400,
      })
    }

    const thoughtA = trimThought(body.thoughtA)
    const thoughtB = trimThought(body.thoughtB)

    if (!thoughtA || !thoughtB) {
      return NextResponse.json({ error: 'thoughtA and thoughtB required' }, {
        status: 400,
      })
    }

    const msg = await client.messages.create({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: 'user',
          content: `Thought A: "${thoughtA}"

Thought B: "${thoughtB}"

Type the relation. Write insight only if it is a new thought neither contains.`,
        },
      ],
    })

    const text = extractText(msg.content)
    const parsed = text ? parseResponse(text, thoughtA, thoughtB) : null

    if (!parsed) {
      return NextResponse.json({
        insight: null,
        contradiction: false,
        contradiction_reason: null,
        relationship_type: 'similar',
      })
    }

    return NextResponse.json({
      insight: parsed.insight,
      contradiction: parsed.contradiction,
      contradiction_reason: parsed.contradiction_reason,
      relationship_type: parsed.relationship_type,
    })
  } catch (error) {
    console.error('[onboarding-connect]', error)
    return NextResponse.json({
      insight: null,
      contradiction: false,
      contradiction_reason: null,
      relationship_type: 'similar',
    })
  }
}
