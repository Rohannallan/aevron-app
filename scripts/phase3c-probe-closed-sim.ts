/**
 * Probe closed-posture similarities for Test 2 wording (no Explorer generation).
 *   npx tsx scripts/phase3c-probe-closed-sim.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'

config({ path: '.env.local' })

import { createIdeaEmbedding } from '../app/agents/tagger'
import { isPositionBearingClosed } from '../lib/capture/position-bearing'
import { classifyCaptureContent } from '../lib/capture/persist-decision'

const USER = (process.env.E2E_USER_ID ?? '')

const CANDIDATES = [
  'I have decided to make a verbal offer to a product designer this Friday, paperwork later. Can you help me think through the salary band?',
  'From tomorrow I will start an engineering contractor even though we still have no role document. Can you help me think through the first sprint?',
  'I am committed to filling the empty seat this month without waiting for a spec. Can you help me think through the interview loop?',
  'I have decided internships start Monday with no job description written. Can you help me think through their first week?',
  'I have decided to extend an offer to a senior backend person this week, spec or no spec. Can you help me think through compensation?',
  'My position is we should staff a designer immediately and write the brief after they start. Can you help me think through the first 30 days?',
  'I have decided to bring a contractor on next week to ship the kiln schedule tool even though we have no hiring policy document. Can you help me think through the SOW?',
]

async function main() {
  const sb = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )

  for (const text of CANDIDATES) {
    const embedding = await createIdeaEmbedding(text)
    if (!embedding) {
      console.log('NO EMBED', text.slice(0, 60))
      continue
    }
    const { data, error } = await sb.rpc('match_closed_posture_ideas', {
      query_embedding: embedding,
      match_user_id: USER,
      match_count: 5,
      min_similarity: 0.4,
      exclude_idea_ids: null,
    })
    if (error) {
      console.log('RPC', error.message, text.slice(0, 50))
      continue
    }
    const rows = (data ?? []) as Array<{
      raw_content: string
      similarity: number
    }>
    const top = rows[0]
    const above = rows.filter((r) => Number(r.similarity) > 0.78)
    console.log('\n---')
    console.log(text)
    console.log(
      'closed',
      isPositionBearingClosed(text),
      'classify',
      await classifyCaptureContent(text)
    )
    console.log(
      'top',
      top ? `${Number(top.similarity).toFixed(3)} ${top.raw_content.slice(0, 90)}` : 'none'
    )
    console.log(
      'above_0.78',
      above.length,
      above.map((r) => Number(r.similarity).toFixed(3)).join(',')
    )
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
