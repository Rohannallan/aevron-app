/**
 * Fix 3 live re-test after unsourced-stat rewrite.
 * Fresh session on the Case 1 recheck tst account.
 *
 *   npx tsx scripts/phase-validator-live-sourcing-retest.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { readFileSync, writeFileSync } from 'node:fs'

config({ path: '.env.local' })

import { handoffCaptureToExplorer } from '../lib/capture/explorer-handoff'
import { findUnsourcedExternalStats } from '../lib/exploration/unsourced-external-stats'
import { looksTruncated } from '../app/agents/explorer-input-calibration'

const PROMPT =
  'Most people who post daily never convert readers. Where am I wrong about that pattern? Fact-check it against what I already recorded.'

function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
}

async function main() {
  const prev = JSON.parse(
    readFileSync('.tmp-parity-case1-recheck-account.json', 'utf8')
  ) as { email: string; userId: string }
  const sb = admin()
  console.log('reusing', prev.email, prev.userId)

  const liveHandoff = await handoffCaptureToExplorer({
    supabase: sb,
    userId: prev.userId,
    content: PROMPT,
    persistDecision: 'reply_only',
    scheduleTurn: 'await',
  })
  if (!liveHandoff.ok) throw new Error(liveHandoff.error)

  const { data: liveAssistant } = await sb
    .from('session_messages')
    .select('id, content, matching_agent, stream_status')
    .eq('session_id', liveHandoff.sessionId)
    .eq('role', 'assistant')
    .order('turn_number', { ascending: false })
    .limit(1)
    .maybeSingle()

  const liveText = (liveAssistant?.content as string | undefined) ?? ''
  const unsourced = findUnsourcedExternalStats(liveText)
  const report = {
    sessionId: liveHandoff.sessionId,
    matching_agent: liveAssistant?.matching_agent ?? null,
    stream_status: liveAssistant?.stream_status ?? null,
    truncatedHeuristic: looksTruncated(liveText),
    has42x: /4\.2\s*x/i.test(liveText),
    unsourced,
    len: liveText.length,
    text: liveText,
  }
  writeFileSync(
    '.tmp-validator-live-sourcing-retest.json',
    JSON.stringify(report, null, 2)
  )
  console.log({
    matching_agent: report.matching_agent,
    stream_status: report.stream_status,
    has42x: report.has42x,
    unsourced,
    len: report.len,
  })
  if (report.matching_agent !== 'validator' || unsourced.length > 0) {
    process.exit(1)
  }
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
