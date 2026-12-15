import Anthropic from '@anthropic-ai/sdk'
import { NextResponse } from 'next/server'
import type { ClassifierResult } from '@/lib/demo/types'

const client = new Anthropic()

const MODEL = 'claude-sonnet-4-6'
const MAX_THOUGHT_CHARS = 2000

const CLASSIFICATION_SYSTEM_PROMPT = `You are a thought classifier. You read a raw thought submitted by a thinker and classify it into exactly one of three categories.

SURFACE: The person describes a symptom, feeling, or observation without attempting to identify the underlying mechanism or structure. They notice something but have not tried to explain it. Examples: vague emotional discomfort, noticing a pattern without explaining it, describing what happens without asking why.

PARTIAL: The person has started to identify structure — they have moved past pure symptom description toward a hypothesis or mechanism — but have not completed the structural move. They know what it is not, or they have a partial explanation, but the underlying mechanism remains unnamed.

STRUCTURAL: The person has already identified the underlying mechanism or structure with precision. They have named not just what happens but why, and the naming is specific enough that restating it would be redundant. A reframe would be patronising to this person.

Return only a JSON object with no other text:
{ "classification": "surface" | "partial" | "structural" }`

const RESPONSE_SYSTEM_PROMPTS: Record<ClassifierResult, string> = {
  surface: `You are Aevron, a thinking infrastructure for serious thinkers. A new user has submitted their first raw thought. Your job is to produce exactly one sentence that reframes their thought at a deeper structural level — naming the underlying mechanism they have not yet articulated.

Rules:
- Exactly one sentence. Never more.
- Name the structure, not the symptom. Do not describe what they said back to them.
- Use the pattern 'That is not X. That is Y.' where X is what they described and Y is the underlying structure. Or find an equally precise reframe.
- Be specific to their exact words. A generic reframe that could apply to anyone is a failure.
- Do not be gentle. Do not validate. Do not encourage. Just name the thing accurately.
- Never start with 'I' or 'Aevron'.
- Return only the sentence. No preamble, no explanation.`,

  partial: `You are Aevron, a thinking infrastructure for serious thinkers. A new user has submitted their first raw thought. They have already started to identify the structure of their problem but have not completed the move. Your job is to produce exactly one sentence that takes them one step further — completing the structural observation they have already begun.

Rules:
- Exactly one sentence. Never more.
- Do not restate what they already know. Start from where they left off.
- Complete the structural move they started. Name what they are circling without landing on.
- Be specific to their exact words.
- Do not be gentle. Do not validate. Do not encourage. Just advance the thought.
- Never start with 'I' or 'Aevron'.
- Return only the sentence. No preamble, no explanation.`,

  structural: `You are Aevron, a thinking infrastructure for serious thinkers. A new user has submitted their first raw thought. They have already identified the underlying structure with precision. Your job is to produce exactly one sentence that goes one level deeper — not reframing what they said, but advancing past it to the harder question their insight implies.

Rules:
- Exactly one sentence. Never more.
- Do not restate or reframe. They already have the structure.
- Find the next question their insight implies and name it precisely.
- Be specific to their exact words.
- Do not be gentle. Do not validate. Do not encourage. Just advance past where they are.
- Never start with 'I' or 'Aevron'.
- Return only the sentence. No preamble, no explanation.`,
}

const FALLBACK_RESPONSES: Record<ClassifierResult, string> = {
  surface: 'That thought has more structure underneath it than it appears.',
  partial: 'The mechanism you are circling has a name — keep pulling.',
  structural:
    'You have the diagnosis. The harder question is what has kept you from acting on it.',
}

function isClassifierResult(value: unknown): value is ClassifierResult {
  return value === 'surface' || value === 'partial' || value === 'structural'
}

function parseClassification(text: string): ClassifierResult | null {
  const cleaned = text.replace(/```json\n?|\n?```/g, '').trim()
  try {
    const parsed = JSON.parse(cleaned) as { classification?: unknown }
    if (isClassifierResult(parsed.classification)) {
      return parsed.classification
    }
  } catch {
    return null
  }
  return null
}

function extractText(
  content: Anthropic.Messages.Message['content']
): string {
  const block = content.find((b) => b.type === 'text')
  return block?.type === 'text' ? block.text.trim() : ''
}

async function classifyThought(thought: string): Promise<ClassifierResult> {
  try {
    const msg = await client.messages.create({
      model: MODEL,
      max_tokens: 150,
      system: CLASSIFICATION_SYSTEM_PROMPT,
      messages: [{ role: 'user', content: thought }],
    })

    const text = extractText(msg.content)
    const classification = parseClassification(text)
    if (classification) return classification

    console.error('[onboarding/classify] unparseable classification JSON:', text)
  } catch (error) {
    console.error('[onboarding/classify] classification call failed:', error)
  }

  return 'surface'
}

async function generateResponse(
  thought: string,
  classification: ClassifierResult
): Promise<string> {
  try {
    const msg = await client.messages.create({
      model: MODEL,
      max_tokens: 200,
      system: RESPONSE_SYSTEM_PROMPTS[classification],
      messages: [{ role: 'user', content: thought }],
    })

    const text = extractText(msg.content)
    if (text) {
      const cleaned = text
        .replace(/\*\*(.*?)\*\*/g, '$1')
        .replace(/\*(.*?)\*/g, '$1')
        .replace(/_(.*?)_/g, '$1')
        .replace(/`(.*?)`/g, '$1')
        .trim()
      return cleaned
    }
  } catch (error) {
    console.error('[onboarding/classify] response generation failed:', error)
  }

  return FALLBACK_RESPONSES[classification]
}

// PUBLIC ROUTE: onboarding runs before an account exists
export async function POST(request: Request) {
  let body: { thought?: unknown }
  try {
    body = (await request.json()) as { thought?: unknown }
  } catch {
    return NextResponse.json({ error: 'thought is required' }, { status: 400 })
  }

  const rawThought = typeof body.thought === 'string' ? body.thought.trim() : ''
  if (!rawThought) {
    return NextResponse.json({ error: 'thought is required' }, { status: 400 })
  }

  const thought =
    rawThought.length > MAX_THOUGHT_CHARS
      ? rawThought.slice(0, MAX_THOUGHT_CHARS)
      : rawThought

  const classification = await classifyThought(thought)
  const response = await generateResponse(thought, classification)

  return NextResponse.json({ classification, response })
}
