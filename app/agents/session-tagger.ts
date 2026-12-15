// Session Tagger — classifies challenge type and user reaction at Explorer
// session end. Writes structured, typed data consumed by the thinker model
// Challenge Response Aggregation pass. Fails silently — never blocks session end.

import type { SupabaseClient } from '@supabase/supabase-js'
import { getAnthropic } from '@/lib/anthropic/client'

const MODEL_TAGGER = 'claude-haiku-4-5-20251001'

const CHALLENGE_TYPES = [
  'forced_binary',
  'counterevidence',
  'assumption_challenge',
  'consistency_check',
  'depth_probe',
  'reframe',
] as const

type ChallengeType = typeof CHALLENGE_TYPES[number]
type ReactionType = 'engaged_and_revised' | 'held_firm' | 'avoided' | 'deflected'

interface TaggedTurn {
  turn_number: number
  challenge_type: ChallengeType
  reaction_type: ReactionType
  evidence_snippet: string
}

export async function runSessionTagger(
  sessionId: string,
  userId: string,
  supabase: SupabaseClient
): Promise<void> {
  try {
    const { data: messages } = await supabase
      .from('session_messages')
      .select('role, content, turn_number')
      .eq('session_id', sessionId)
      .order('turn_number', { ascending: true })

    if (!messages || messages.length < 4) {
      // Too short to meaningfully classify challenge/reaction pairs
      return
    }

    const transcript = messages
      .map(m => `[Turn ${m.turn_number}] ${m.role === 'assistant' ? 'AEVRON' : 'USER'}: ${m.content}`)
      .join('\n\n')
      .slice(0, 24000) // cap for cost control

    const msg = await getAnthropic().messages.create({
      model: MODEL_TAGGER,
      max_tokens: 1500,
      messages: [{
        role: 'user',
        content: `Read this Explorer session transcript. Identify every turn where AEVRON challenged the user's position, then classify the type of challenge and how the user responded on their next turn.

CHALLENGE TYPES (pick the closest match):
- forced_binary: presented as an either/or choice
- counterevidence: presented evidence or a fact that contradicts the user's claim
- assumption_challenge: questioned an unstated assumption in the user's reasoning
- consistency_check: pointed out a contradiction with something the user said earlier
- depth_probe: asked the user to go deeper or justify a claim further
- reframe: offered a different way of looking at the situation

REACTION TYPES (pick the closest match for the user's immediate next message):
- engaged_and_revised: user took the challenge seriously and changed or refined their position
- held_firm: user considered it and explicitly maintained their original position with reasoning
- avoided: user changed the subject or didn't address the challenge
- deflected: user dismissed the challenge without engaging its substance

TRANSCRIPT:
${transcript}

Return ONLY valid JSON, no markdown, no commentary:
{
  "tagged_turns": [
    { "turn_number": <int>, "challenge_type": "...", "reaction_type": "...", "evidence_snippet": "<15 word max excerpt of the user's reaction>" }
  ]
}

If no real challenges occurred in this session, return { "tagged_turns": [] }.`
      }]
    })

    const text = msg.content.find(b => b.type === 'text')?.text ?? '{}'
    const clean = text.replace(/```json|```/g, '').trim()
    const parsed = JSON.parse(clean) as { tagged_turns: TaggedTurn[] }

    if (!parsed.tagged_turns?.length) return

    await supabase.from('session_challenge_tags').insert(
      parsed.tagged_turns.map(t => ({
        session_id: sessionId,
        user_id: userId,
        challenge_type: t.challenge_type,
        reaction_type: t.reaction_type,
        turn_number: t.turn_number,
        evidence_snippet: t.evidence_snippet?.slice(0, 200) ?? null,
      }))
    )

    console.log(`[session-tagger] session=${sessionId} tagged=${parsed.tagged_turns.length}`)
  } catch (err) {
    // Fail silently — tagging is enrichment, never blocks session end
    console.error(`[session-tagger] failed session=${sessionId}:`, err)
  }
}
