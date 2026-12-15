import Anthropic from '@anthropic-ai/sdk'
import { NextResponse } from 'next/server'
import type { ClassifierResult } from '@/lib/demo/types'

const client = new Anthropic()

const MODEL = 'claude-sonnet-4-6'

type AnswerInput = {
  thought: string
  classification: ClassifierResult
  reframe: string
}

type GenerateQuestionBody = {
  answers?: unknown
  questionNumber?: unknown
}

const SYSTEM_PROMPT = `You are Aevron's onboarding intelligence. A new thinker has just dropped their first thought. Your job is to generate one sentence that nudges them toward dropping a second thought from a completely different part of their life or thinking.

You are not asking a question. You are giving a direction. The sentence should feel like a gentle but specific steer — not an interrogation.

The goal is diversity. If their first thought was about work, nudge toward something personal. If it was personal, nudge toward something intellectual or professional. If it was abstract, nudge toward something concrete. If it was about a problem, nudge toward something unrelated.

For questionNumber 3: read both previous thoughts and nudge toward a third angle that could unexpectedly bridge the first two — something that feels unrelated but might connect.

RULES:
- One sentence only. Never more.
- Never use the word 'question'.
- Never start with 'Now tell me' or 'Can you'.
- Never end with a question mark.
- Start with 'Now' or 'Try' or a specific domain direction like 'Something from outside work' or 'Something more personal'.
- Maximum 10 words.
- Feel like a nudge from a thinking partner, not a survey prompt.
- Return only the sentence. No preamble. No explanation. No quotation marks.`

const FALLBACK_QUESTIONS: Record<2 | 3, string> = {
  2: 'Now something from a completely different part of your life.',
  3: 'One more — something that feels unrelated.',
}

function isClassifierResult(value: unknown): value is ClassifierResult {
  return value === 'surface' || value === 'partial' || value === 'structural'
}

function isAnswerInput(value: unknown): value is AnswerInput {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (
    typeof record.thought === 'string' &&
    record.thought.trim().length > 0 &&
    isClassifierResult(record.classification) &&
    typeof record.reframe === 'string' &&
    record.reframe.trim().length > 0
  )
}

function parseAnswers(value: unknown): AnswerInput[] | null {
  if (!Array.isArray(value) || value.length === 0) return null
  if (!value.every(isAnswerInput)) return null
  return value
}

function extractText(content: Anthropic.Messages.Message['content']): string {
  const block = content.find(b => b.type === 'text')
  return block?.type === 'text' ? block.text.trim() : ''
}

function stripWrappingQuotes(text: string): string {
  return text.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim()
}

function buildUserMessage(answers: AnswerInput[], questionNumber: 2 | 3): string {
  if (questionNumber === 2) {
    const first = answers[0]
    return `First thought dropped: "${first.thought}"
Aevron's read: ${first.classification} — "${first.reframe}"

Generate one nudge sentence that steers toward a completely different part of their thinking.`
  }

  const first = answers[0]
  const second = answers[1]
  return `First thought: "${first.thought}"
Aevron's read: "${first.reframe}"

Second thought: "${second.thought}"
Aevron's read: "${second.reframe}"

Generate one nudge sentence toward a third angle that could bridge these two thoughts unexpectedly.`
}

async function generateQuestion(
  answers: AnswerInput[],
  questionNumber: 2 | 3
): Promise<string> {
  try {
    const msg = await client.messages.create({
      model: MODEL,
      max_tokens: 200,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: buildUserMessage(answers, questionNumber) }],
    })

    const text = stripWrappingQuotes(extractText(msg.content))
    if (text) return text

    console.error('[onboarding/generate-question] empty model response')
  } catch (error) {
    console.error('[onboarding/generate-question] generation failed:', error)
  }

  return FALLBACK_QUESTIONS[questionNumber]
}

// PUBLIC ROUTE: onboarding runs before an account exists
export async function POST(request: Request) {
  let body: GenerateQuestionBody
  try {
    body = (await request.json()) as GenerateQuestionBody
  } catch {
    return NextResponse.json({ error: 'answers is required' }, { status: 400 })
  }

  const answers = parseAnswers(body.answers)
  if (!answers) {
    return NextResponse.json({ error: 'answers is required' }, { status: 400 })
  }

  const questionNumber = body.questionNumber
  if (questionNumber !== 2 && questionNumber !== 3) {
    return NextResponse.json({ error: 'questionNumber must be 2 or 3' }, { status: 400 })
  }

  if (questionNumber === 2 && answers.length < 1) {
    return NextResponse.json({ error: 'answers is required' }, { status: 400 })
  }

  if (questionNumber === 3 && answers.length < 2) {
    return NextResponse.json({ error: 'answers is required' }, { status: 400 })
  }

  const question = await generateQuestion(answers, questionNumber)
  return NextResponse.json({ question })
}
