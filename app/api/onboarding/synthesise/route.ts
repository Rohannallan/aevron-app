import Anthropic from '@anthropic-ai/sdk'
import { NextResponse } from 'next/server'

const client = new Anthropic()

const MODEL = 'claude-sonnet-4-6'
const MAX_TOKENS = 200

const SYSTEM_PROMPT = `You are analysing three raw thoughts from a thinker who is new to Aevron. Your task is to name claim C — an unstated thought that follows from two or more of these captures, that the thinker did not write.

You have no graph context, no edge insights, no cognitive map. You work only from the raw text of the three thoughts.

You are a synthesis agent, not a conclusion generator. Your job is not to invent a thesis — it is to name the claim these three thoughts already entail. Be cautious. Distrust grand conclusions. A synthesis that sounds profound but is not entailed by the inputs is worse than no synthesis at all.

Every claim you produce must be traceable to specific content in the three thoughts. If you cannot show which thoughts support it and how, do not produce it. If contradictions exist between the thoughts, do not smooth them over — make them the claim, or surface them explicitly.

RULES:
- The claim must be specific and entailed, not generic
- It must be genuinely implied by all three thoughts, not invented
- It must be something this thinker has not already said themselves
- Do not summarise the thoughts. Name what they collectively entail.
- Be conservative. If the three thoughts are too unrelated to yield a genuine claim, return the exact string 'insufficient' only.
- One to two sentences maximum.
- Do not use the words 'theme', 'pattern', 'thoughts', 'ideas', or 'thinking'.
- Do not start with 'Your' or 'You seem' or 'It appears' or 'These'.
- Return only the claim text or the word 'insufficient'. No preamble. No explanation. No JSON.`

type ThoughtInput = {
  content: string
}

function isThoughtInput(value: unknown): value is ThoughtInput {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return typeof record.content === 'string'
}

function parseThoughts(value: unknown): ThoughtInput[] | null {
  if (!Array.isArray(value)) return null
  if (!value.every(isThoughtInput)) return null
  return value
}

function extractText(content: Anthropic.Messages.Message['content']): string {
  const block = content.find(b => b.type === 'text')
  return block?.type === 'text' ? block.text.trim() : ''
}

function buildUserMessage(thoughts: ThoughtInput[]): string {
  return `Three thoughts from a new thinker:

Thought 1: "${thoughts[0].content}"

Thought 2: "${thoughts[1]?.content ?? 'not provided'}"

Thought 3: "${thoughts[2]?.content ?? 'not provided'}"

Find the unstated claim these three thoughts collectively entail — what follows that the thinker has not yet named.`
}

// PUBLIC ROUTE: onboarding runs before an account exists
export async function POST(request: Request) {
  try {
    let body: { thoughts?: unknown }
    try {
      body = (await request.json()) as { thoughts?: unknown }
    } catch {
      return NextResponse.json({ error: 'thoughts required' }, { status: 400 })
    }

    const thoughts = parseThoughts(body.thoughts)
    if (!thoughts || thoughts.length === 0) {
      return NextResponse.json({ error: 'thoughts required' }, { status: 400 })
    }

    if (thoughts.length < 2) {
      return NextResponse.json({ synthesis: null })
    }

    const msg = await client.messages.create({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: buildUserMessage(thoughts) }],
    })

    const responseText = extractText(msg.content)
    if (!responseText) {
      return NextResponse.json({ synthesis: null })
    }

    if (responseText.toLowerCase() === 'insufficient') {
      return NextResponse.json({ synthesis: null })
    }

    return NextResponse.json({ synthesis: responseText })
  } catch (error) {
    console.error('[onboarding-synthesise]', error)
    return NextResponse.json({ synthesis: null })
  }
}
