/**
 * Measures bootstrapApp segment timings (same queries as first load on main routes).
 *
 * Usage: npx tsx scripts/bootstrap-benchmark.ts
 * Requires .env.local: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 * Optional: BOOTSTRAP_BENCH_USER_ID=<uuid>
 */
import { config } from 'dotenv'
config({ path: '.env.local' })

import { createClient } from '@supabase/supabase-js'
import { bootstrapApp } from '../lib/data/bootstrap-app'
import { bootstrapDashboardCore } from '../lib/data/bootstrap-dashboard-core'
import { bootstrapSynthesisPageData } from '../lib/data/bootstrap-synthesis-page'
import { bootstrapSettingsPageData } from '../lib/data/bootstrap-settings-page'
import { bootstrapArchivePageData } from '../lib/data/bootstrap-archive-page'

function ms(start: number) {
  return Math.round(performance.now() - start)
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')
    process.exit(1)
  }

  const userId = process.env.BOOTSTRAP_BENCH_USER_ID?.trim()
  if (!userId) {
    console.error('Set BOOTSTRAP_BENCH_USER_ID in .env.local')
    process.exit(1)
  }

  const supabase = createClient(url, key)
  console.log(`User: ${userId.slice(0, 8)}…\n`)

  const runs = 3
  const totals: number[] = []
  const coreTimes: number[] = []
  const synthTimes: number[] = []
  const settingsTimes: number[] = []
  const archiveTimes: number[] = []

  for (let i = 0; i < runs; i++) {
    const t0 = performance.now()
    const tCore = performance.now()
    const core = await bootstrapDashboardCore(supabase, userId)
    coreTimes.push(ms(tCore))

    const tSynth = performance.now()
    const synthesis = await bootstrapSynthesisPageData(supabase, userId)
    synthTimes.push(ms(tSynth))

    const tSettings = performance.now()
    const settings = await bootstrapSettingsPageData(supabase, userId)
    settingsTimes.push(ms(tSettings))

    const tArchive = performance.now()
    const archive = await bootstrapArchivePageData(supabase, userId)
    archiveTimes.push(ms(tArchive))

    void core
    void synthesis
    void settings
    void archive

    totals.push(ms(t0))

    const tAll = performance.now()
    await bootstrapApp(supabase, userId)
    const parallelAll = ms(tAll)
    if (i === 0) {
      console.log('── Single run (sequential segments vs Promise.all) ──')
      console.log(`  dashboard core:  ${coreTimes[0]} ms`)
      console.log(`  synthesis:       ${synthTimes[0]} ms`)
      console.log(`  settings:        ${settingsTimes[0]} ms`)
      console.log(`  archive:         ${archiveTimes[0]} ms`)
      console.log(`  sum (sequential): ${totals[0]} ms`)
      console.log(`  bootstrapApp (parallel): ${parallelAll} ms`)
      console.log('')
      console.log('── Payload (first run) ──')
      const data = await bootstrapApp(supabase, userId)
      console.log(`  active ideas:    ${data.activeIdeas.length}`)
      console.log(`  trashed ideas:   ${data.trashedIdeas.length}`)
      console.log(`  edges:           ${data.edges.length}`)
      console.log(`  developments:    ${data.developments.length}`)
      console.log(`  threads:         ${data.threads.length}`)
      console.log(`  memberships:     ${data.threadMemberships.length}`)
      console.log(`  syntheses:       ${data.syntheses.length}`)
      console.log(`  synthesis ideas: ${data.synthesisIdeas.length}`)
      console.log(`  dormant (archive): ${data.dormantIdeas.length}`)
      console.log('')
    }
  }

  const tPar = performance.now()
  await bootstrapApp(supabase, userId)
  const parallelMs = ms(tPar)

  console.log(`── ${runs} warm runs: bootstrapApp (parallel) ──`)
  console.log(`  last: ${parallelMs} ms`)
  console.log('')
  console.log('Note: First load on /dashboard also runs getUser + 3 page queries (session, notifications, profile).')
  console.log('Exploration routes skip bootstrapApp entirely.')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
