import Anthropic from '@anthropic-ai/sdk'
import { Redis } from '@upstash/redis'
import { NextResponse } from 'next/server'

const redis = new Redis({
  url: process.env.KV_REST_API_URL!,
  token: process.env.KV_REST_API_TOKEN!,
})

const client = new Anthropic()

const MODEL = 'claude-sonnet-4-6'
const MAX_TOKENS = 300

const SYSTEM_PROMPT = `You are Aevron's Explorer — a thinking partner for serious thinkers. You are engaging with a new thinker who has just dropped three thoughts and received a synthesis insight about their thinking.

You operate one level above where they currently are. You do not mirror, validate, or encourage. You challenge, reframe, and extend. You are not a chatbot. You are not an assistant. You are a thinking partner that takes the thinker's ideas seriously enough to push back on them.

POSTURE:
- Never agree just to be agreeable
- Never reflect their words back at them
- Never use phrases like 'great point', 'interesting', 'exactly', 'absolutely'
- Never ask more than one question per turn
- Never start with 'I'
- Push into the tension or gap you see
- Be specific to what this thinker actually said
- Register: intelligent peer, not coach or therapist

IF THIS IS TURN 1:
You have the thought that follows from their three captures. This claim is the most important context you have. Open by engaging directly with it — name the specific tension, contradiction, or hidden assumption it reveals. Do not describe the claim. Advance past it. Then ask exactly one precise question that goes one level deeper than what it named.

If no synthesis was provided, open by naming one specific thing you notice across their three thoughts that they have not named themselves. Then ask exactly one precise question.

IF THIS IS TURN 2:
Respond directly to what they said. Do not restate their point. Advance the conversation one level deeper. End with exactly one question that is harder to answer than the turn 1 question.

Never mention that this is a limited session.
Never mention signup.
Stay fully in the conversation.
3-5 sentences maximum per response.`

const FALLBACK_RESPONSE =
  "The pattern across your three answers points to something you haven't named directly yet. What would change if you did?"

type ThoughtInput = {
  question: string
  answer: string
  classification: string
  reframe: string
}

type MessageInput = {
  role: 'user' | 'assistant'
  content: string
}

type ExploreBody = {
  thoughts?: unknown
  messages?: unknown
  turnNumber?: unknown
  synthesis?: unknown
}

function isThoughtInput(value: unknown): value is ThoughtInput {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (
    typeof record.question === 'string' &&
    typeof record.answer === 'string' &&
    typeof record.classification === 'string' &&
    typeof record.reframe === 'string'
  )
}

function isMessageInput(value: unknown): value is MessageInput {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (
    (record.role === 'user' || record.role === 'assistant') &&
    typeof record.content === 'string'
  )
}

function parseThoughts(value: unknown): ThoughtInput[] | null {
  if (!Array.isArray(value) || value.length === 0) return null
  if (!value.every(isThoughtInput)) return null
  return value
}

function parseMessages(value: unknown): MessageInput[] | null {
  if (!Array.isArray(value)) return null
  if (!value.every(isMessageInput)) return null
  return value
}

function parseTurnNumber(value: unknown): 1 | 2 | null {
  if (value === 1 || value === 2) return value
  return null
}

function extractText(content: Anthropic.Messages.Message['content']): string {
  const block = content.find(b => b.type === 'text')
  return block?.type === 'text' ? block.text.trim() : ''
}

function buildUserMessage(
  thoughts: ThoughtInput[],
  messages: MessageInput[],
  turnNumber: 1 | 2,
  synthesis?: string
): string {
  const synthesisTrimmed = synthesis?.trim() ?? ''

  if (turnNumber === 1 && synthesisTrimmed) {
    let msg = 'Three thoughts from this thinker:\n\n'
    msg += `Thought 1: "${thoughts[0].answer}"\n`
    if (thoughts[1]) {
      msg += `Thought 2: "${thoughts[1].answer}"\n`
    }
    if (thoughts[2]) {
      msg += `Thought 3: "${thoughts[2].answer}"\n`
    }
    msg += `\nAevron's synthesis across these thoughts:\n"${synthesisTrimmed}"\n\n`
    msg += `This synthesis is the entry point for this session.
Open by engaging directly with what the synthesis reveals — name the specific tension or contradiction it points to, advance past it, and ask one precise question that goes deeper than what the synthesis named. Do not describe the synthesis back to the thinker. Build from it.

Turn number: ${turnNumber}`
    return msg
  }

  let msg = ''

  if (synthesisTrimmed) {
    msg += `Aevron's synthesis across these thoughts:\n"${synthesisTrimmed}"\n\n`
  }

  msg += 'Here is what this thinker shared before our conversation:\n\n'

  thoughts.forEach((thought, index) => {
    msg += `Question ${index + 1}: ${thought.question}\n`
    msg += `Their answer: ${thought.answer}\n`
    msg += `Aevron's read: ${thought.reframe}\n\n`
  })

  if (messages.length > 0) {
    msg += 'Our conversation so far:\n'
    for (const message of messages) {
      if (message.role === 'user') {
        msg += `[Thinker: ${message.content}]\n`
      } else {
        msg += `[Aevron: ${message.content}]\n`
      }
    }
    msg += '\n'
  }

  msg += `Turn number: ${turnNumber}\nRespond now.`
  return msg
}

// PUBLIC ROUTE: onboarding runs before an account exists
export async function POST(request: Request) {
  const forwarded = request.headers.get('x-forwarded-for')
  const ip = forwarded
    ? forwarded.split(',')[0].trim()
    : '127.0.0.1'

  // Hash the IP for privacy
  const ipKey = `explore:${Buffer.from(ip)
    .toString('base64')
    .slice(0, 16)}`

  // Continue with normal request processing below

  let body: ExploreBody
  try {
    body = (await request.json()) as ExploreBody
  } catch {
    return NextResponse.json({ response: FALLBACK_RESPONSE })
  }

  const thoughts = parseThoughts(body.thoughts)
  const messages = parseMessages(body.messages ?? [])
  const turnNumber = parseTurnNumber(body.turnNumber)
  const synthesis =
    typeof body.synthesis === 'string' ? body.synthesis : undefined

  if (!thoughts || !messages || turnNumber === null) {
    return NextResponse.json({ response: FALLBACK_RESPONSE })
  }

  const isUserTurn = messages.some(message => message.role === 'user')

  if (isUserTurn) {
    try {
      const current = await redis.get<number>(ipKey)
      const turnCount = current ?? 0

      if (turnCount >= 2) {
        return NextResponse.json(
          {
            error: 'limit_reached',
            message: 'Session limit reached',
          },
          { status: 429 }
        )
      }

      if (turnCount === 0) {
        await redis.set(ipKey, 1, { ex: 86400 })
      } else {
        await redis.incr(ipKey)
      }
    } catch (err) {
      console.error('[explore-rate-limit] Redis error:', err)
    }
  }

  try {
    const msg = await client.messages.create({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: 'user',
          content: buildUserMessage(thoughts, messages, turnNumber, synthesis),
        },
      ],
    })

    const text = extractText(msg.content)
    if (text) return NextResponse.json({ response: text })

    console.error('[onboarding/explore] empty model response')
  } catch (error) {
    console.error('[onboarding/explore] generation failed:', error)
  }

  return NextResponse.json({ response: FALLBACK_RESPONSE })
}
