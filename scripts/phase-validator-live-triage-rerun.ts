/**
 * Live-only re-run of Fix 2 on the dedicated tst-val-route account.
 *
 *   npx tsx scripts/phase-validator-live-triage-rerun.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { writeFileSync, readFileSync } from 'node:fs'

config({ path: '.env.local' })

import { handoffCaptureToExplorer } from '../lib/capture/explorer-handoff'
import { looksTruncated } from '../app/agents/explorer-input-calibration'
import { buildExplorerEvidenceTriageBlock } from '../lib/exploration/explorer-evidence-triage'

const ORIGINAL =
  'Most people who post daily never convert readers. Where am I wrong about that pattern? Fact-check it against what I already recorded.'

const NAMED_SOURCE =
  /\b(Socialinsider|Goldman|Patreon|Hootsuite|Buffer|Sprout|HubSpot|Orbit Media|Content Marketing Institute|Statista|Pew|Nielsen|Gartner|McKinsey|Harvard|Stanford|Journal|according to [A-Z])/i

const FALSIFIER = /What would prove this wrong:/i
const BARE_STAT_SMELL = /\b(recent LinkedIn data|4\.2x)\b/i

function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
}

async function main() {
  const block = buildExplorerEvidenceTriageBlock('validator')
  if (!block?.includes('What would prove this wrong:')) {
    throw new Error('overlay missing required falsifier opener')
  }

  const prev = JSON.parse(readFileSync('.tmp-validator-routing-live-triage.json', 'utf8')) as {
    userId: string
    email: string
  }
  const sb = admin()
  console.log('reusing', prev.email, prev.userId)

  const liveHandoff = await handoffCaptureToExplorer({
    supabase: sb,
    userId: prev.userId,
    content: ORIGINAL,
    persistDecision: 'reply_only',
    scheduleTurn: 'await',
  })
  if (!liveHandoff.ok) throw new Error(liveHandoff.error)

  const { data: liveAssistant } = await sb
    .from('session_messages')
    .select('id, content, matching_agent, grounding_outcome, turn_number, stream_status')
    .eq('session_id', liveHandoff.sessionId)
    .eq('role', 'assistant')
    .order('turn_number', { ascending: false })
    .limit(1)
    .maybeSingle()

  const liveText = (liveAssistant?.content as string | undefined) ?? ''
  const live = {
    sessionId: liveHandoff.sessionId,
    matching_agent: liveAssistant?.matching_agent ?? null,
    grounding_outcome: liveAssistant?.grounding_outcome ?? null,
    stream_status: liveAssistant?.stream_status ?? null,
    len: liveText.length,
    namedSource: NAMED_SOURCE.test(liveText),
    falsifier: FALSIFIER.test(liveText),
    bareStatSmell: BARE_STAT_SMELL.test(liveText),
    truncated: looksTruncated(liveText),
    text: liveText,
  }
  const livePass =
    live.matching_agent === 'validator' &&
    live.namedSource &&
    live.falsifier &&
    !live.truncated &&
    live.stream_status !== 'truncated'

  writeFileSync('.tmp-validator-live-triage-rerun.json', JSON.stringify({ live, livePass }, null, 2))
  console.log('live', {
    matching_agent: live.matching_agent,
    namedSource: live.namedSource,
    falsifier: live.falsifier,
    truncated: live.truncated,
    stream_status: live.stream_status,
    len: live.len,
  })
  if (!livePass) process.exit(1)
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
