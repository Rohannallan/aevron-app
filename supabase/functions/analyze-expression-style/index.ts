// Requires secrets in Supabase dashboard:
//   SUPABASE_SERVICE_ROLE_KEY — to write fingerprint back to user_profiles (bypasses RLS)
//   ANTHROPIC_API_KEY — Anthropic API access
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

serve(async (req) => {
  let userId: string | null = null

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  )

  try {
    const body = await req.json()
    userId = body.user_id as string
    const expressionSamples = (body.expression_samples ?? body.writing_samples) as string[]

    if (!userId || !expressionSamples?.length) {
      return new Response(JSON.stringify({ ok: false, error: 'Missing user_id or expression_samples' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const combinedText = expressionSamples.join('\n\n---\n\n')

    const apiRes = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': Deno.env.get('ANTHROPIC_API_KEY')!,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-6',
        max_tokens: 1024,
        messages: [
          {
            role: 'user',
            content: `Analyze the following expression samples and extract a precise style fingerprint. Return ONLY a JSON object with no other text, no markdown, no backticks.

The JSON must have exactly these keys:
{
  "sentence_length": "short" | "medium" | "long",
  "argument_structure": "claim_first" | "build_to_claim" | "question_driven",
  "evidence_preference": "data_statistics" | "anecdotes" | "multiple_perspectives" | "philosophical",
  "tone": "conversational" | "authoritative" | "questioning" | "analytical",
  "paragraph_density": "tight" | "moderate" | "expansive",
  "vocabulary_level": "accessible" | "professional" | "academic",
  "typical_opening": one sentence describing how this thinker typically opens a thought or piece of work
}

Expression samples:
${combinedText}`,
          },
        ],
      }),
    })

    if (!apiRes.ok) {
      throw new Error(`Anthropic API error: ${apiRes.status}`)
    }

    const apiData = await apiRes.json()
    const text = (apiData.content?.[0]?.text ?? '').trim()
    const raw = text.replace(/```json|```/g, '').trim()
    const fingerprint = JSON.parse(raw)

    await supabase
      .from('user_profiles')
      .update({ style_fingerprint: fingerprint, fingerprint_status: 'ready' })
      .eq('user_id', userId)

    return new Response(JSON.stringify({ ok: true }), {
      headers: { 'Content-Type': 'application/json' },
    })
  } catch {
    if (userId) {
      await supabase
        .from('user_profiles')
        .update({ fingerprint_status: 'failed' })
        .eq('user_id', userId)
    }
    return new Response(JSON.stringify({ ok: false }), {
      headers: { 'Content-Type': 'application/json' },
    })
  }
})
