/**
 * VERIFY: original note-taking turn does not enter unsourced rewrite;
 * Fix-3-shaped scanner still catches a bare rate when search ran.
 *
 *   npx tsx scripts/unsourced-external-stats-test.ts
 *   npx tsx scripts/verify-unsourced-stats-narrow.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { runExplorerTurn, readExplorerTurnText } from '../app/agents/explorer'
import type { ExplorationSession } from '../app/agents/explorer-types'

config({ path: '.env.local' })

const SESSION_ID = '00000000-0000-4000-8000-000000000001'
const NOTE_TAKING =
  "When we talk about note-taking strategies, there are a lot of abstract strategies available in the market, but they are usually not implementable. There's only one strategy that actually works. It's either you use pen and paper to capture notes or just capture in Aevron and let everyone handle the rest of it."

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY')

  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: session, error } = await sb
    .from('exploration_sessions')
    .select('*')
    .eq('id', SESSION_ID)
    .maybeSingle()
  if (error || !session) throw new Error(error?.message ?? 'session not found')

  const logs: string[] = []
  const origLog = console.log.bind(console)
  const origWarn = console.warn.bind(console)
  console.log = (...args: unknown[]) => {
    logs.push(args.map(String).join(' '))
    origLog(...args)
  }
  console.warn = (...args: unknown[]) => {
    logs.push(args.map(String).join(' '))
    origWarn(...args)
  }

  origLog('dry-run original note-taking turn', SESSION_ID)
  const replay = {
    ...(session as ExplorationSession),
    turn_count: 0,
    status: 'active' as const,
  }
  const stream = runExplorerTurn(replay, NOTE_TAKING, sb, {
    dryRun: true,
    priorMessagesOverride: [],
  })
  const text = await readExplorerTurnText(stream)
  console.log = origLog
  console.warn = origWarn

  const joined = logs.join('\n')
  const skip = logs.filter((l) => l.includes('unsourced_external_stats skip reason=no_external_research'))
  const rewrite = logs.filter((l) =>
    l.includes('unsourced_rewrite_') ||
    (l.includes('unsourced_external_stats') && l.includes('action=rewrite'))
  )
  const label = logs.filter((l) => l.includes('action=drop_or_label'))

  origLog('output_chars', text.length)
  origLog('skip_lines', skip)
  origLog('rewrite_lines', rewrite)
  origLog('label_lines', label)

  assert(
    /unsourced_external_stats skip reason=no_external_research/.test(joined) ||
      !/unsourced_external_stats /.test(joined),
    'original turn must not run unsourced rewrite when no research happened'
  )
  assert(rewrite.length === 0, `original turn must not second-generate, got ${rewrite.join(' | ')}`)
  origLog('PASS original turn: no unsourced rewrite')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
