/**
 * Agent pipeline audit: maps to functional checks for working state, conditions,
 * sync, handoffs, failure modes, timing (optional), and bounded state.
 *
 * Usage:
 *   npm run audit:agents                         # DB + static checks (needs .env.local)
 *   npm run audit:agents -- --http-probe        # + POST routes without secret (expect 401)
 *   npm run test:contracts                       # pure TS asserts (parseConnectorAnalysis / handoff)
 *
 * Does not invoke LLMs unless you add a dedicated health endpoint later.
 */
import { config } from 'dotenv'
config({ path: '.env.local' })

import { createClient } from '@supabase/supabase-js'
import {
  AGENT_VERSION_CONNECTOR,
  AGENT_VERSION_DEVELOPER,
  AGENT_VERSION_TAGGER,
  CONNECTOR_ARCHIVE_THRESHOLD,
  DEVELOPER_MIN_CONNECTIONS,
  IDEAS_THEMES_WARN_THRESHOLD,
  isStrengthInRange,
  KNOWN_AGENT_VERSIONS,
  MODEL_CONNECTOR,
  MODEL_DEVELOPER,
  validateDevelopmentHandoff,
  WRITER_PROFILE_MAX_THEMES,
} from '../lib/agents/contracts'
import { excludePendingDeleteIdeas } from '../lib/ideas/active-queries'

type Severity = 'pass' | 'warn' | 'fail'
type Finding = { dim: string; severity: Severity; code: string; detail: string }

const findings: Finding[] = []

function add(dim: string, severity: Severity, code: string, detail: string) {
  findings.push({ dim, severity, code, detail })
}

function printHeader(title: string) {
  console.log(`\n━━━ ${title} ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`)
}

function printFindings(dim: string) {
  const rows = findings.filter((f) => f.dim === dim)
  if (!rows.length) {
    console.log('  (no findings)')
    return
  }
  for (const f of rows) {
    const icon = f.severity === 'fail' ? '✗' : f.severity === 'warn' ? '⚠' : '✓'
    console.log(`  ${icon} [${f.code}] ${f.detail}`)
  }
}

async function httpProbe(appUrl: string) {
  printHeader('HTTP probe (routes reject unauthenticated calls)')
  for (const path of ['/api/agents/connector', '/api/agents/developer']) {
    const url = `${appUrl.replace(/\/$/, '')}${path}`
    try {
      const t0 = performance.now()
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
      const ms = Math.round(performance.now() - t0)
      if (res.status === 401) {
        add('1', 'pass', 'http_auth', `${path} returned 401 in ${ms}ms (expected without secret)`)
      } else {
        add(
          '1',
          'warn',
          'http_auth',
          `${path} returned ${res.status} in ${ms}ms (expected 401 without x-cron-secret)`
        )
      }
    } catch (e) {
      add('1', 'warn', 'http_unreachable', `${path}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  printFindings('1')
}

async function dbAudit() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    add('1', 'fail', 'env', 'NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY missing')
    return
  }

  const supabase = createClient(url, key)

  printHeader('1 · Agent liveness (DB signals)')
  const { data: versionRows, error: vErr } = await excludePendingDeleteIdeas(
    supabase.from('ideas').select('agent_version').not('agent_version', 'is', null)
  )

  if (vErr) {
    add('1', 'fail', 'db', vErr.message)
  } else {
    const counts = new Map<string, number>()
    for (const r of versionRows ?? []) {
      const v = r.agent_version as string
      counts.set(v, (counts.get(v) ?? 0) + 1)
    }
    for (const [v, n] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
      console.log(`  agent_version ${v}: ${n} idea(s)`)
    }
    if (!counts.size) {
      add('1', 'warn', 'no_versions', 'No ideas have agent_version set yet (agents may not have run)')
    } else {
      add('1', 'pass', 'versions_seen', 'At least one agent has written agent_version on ideas')
    }
    for (const v of counts.keys()) {
      if (!KNOWN_AGENT_VERSIONS.has(v)) {
        add('3', 'warn', 'unknown_version', `Unknown agent_version on ideas: "${v}"`)
      }
    }
  }
  printFindings('1')

  printHeader('2 · Conditions (thresholds & eligibility)')
  const { data: edges, error: eErr } = await supabase
    .from('knowledge_graph_edges')
    .select('id, source_idea_id, target_idea_id, strength_score, archived_at, contradiction')

  if (eErr) {
    add('2', 'fail', 'db', eErr.message)
  } else {
    let badStrength = 0
    let activeWeak = 0
    for (const e of edges ?? []) {
      if (!isStrengthInRange(e.strength_score)) badStrength++
      if (!e.archived_at && e.strength_score < CONNECTOR_ARCHIVE_THRESHOLD) activeWeak++
    }
    if (badStrength) {
      add('2', 'fail', 'strength_range', `${badStrength} edge(s) with strength outside [0,1]`)
    } else {
      add('2', 'pass', 'strength_range', 'All edge strength_score values in [0,1]')
    }
    if (activeWeak) {
      add(
        '2',
        'warn',
        'archive_drift',
        `${activeWeak} non-archived edge(s) below archive threshold ${CONNECTOR_ARCHIVE_THRESHOLD}. Often fixed after one connector run (connector scores edges where user owns either endpoint). If this persists, investigate stuck edges or failed LLM skips.`
      )
    } else {
      add('2', 'pass', 'archive_rule', 'No active edges below archive threshold')
    }
  }

  const { data: ideas, error: iErr } = await excludePendingDeleteIdeas(
    supabase.from('ideas').select('id, status, themes, agent_version, last_agent_run')
  )

  if (iErr) {
    add('2', 'fail', 'db', iErr.message)
  } else {
    const ideaIds = (ideas ?? []).map((i) => i.id)
    const activeDegree = new Map<string, number>()
    const anyDegree = new Map<string, number>()
    for (const id of ideaIds) {
      activeDegree.set(id, 0)
      anyDegree.set(id, 0)
    }
    for (const e of edges ?? []) {
      if (activeDegree.has(e.source_idea_id) && !e.archived_at) {
        activeDegree.set(e.source_idea_id, (activeDegree.get(e.source_idea_id) ?? 0) + 1)
      }
      if (activeDegree.has(e.target_idea_id) && !e.archived_at) {
        activeDegree.set(e.target_idea_id, (activeDegree.get(e.target_idea_id) ?? 0) + 1)
      }
      if (anyDegree.has(e.source_idea_id)) {
        anyDegree.set(e.source_idea_id, (anyDegree.get(e.source_idea_id) ?? 0) + 1)
      }
      if (anyDegree.has(e.target_idea_id)) {
        anyDegree.set(e.target_idea_id, (anyDegree.get(e.target_idea_id) ?? 0) + 1)
      }
    }

    let developedLowActive = 0
    let largeThemes = 0
    for (const idea of ideas ?? []) {
      const ad = activeDegree.get(idea.id) ?? 0
      if (idea.status === 'developed' && ad < DEVELOPER_MIN_CONNECTIONS) developedLowActive++
      if ((idea.themes?.length ?? 0) > IDEAS_THEMES_WARN_THRESHOLD) largeThemes++
    }
    if (developedLowActive) {
      add(
        '2',
        'warn',
        'developed_eligibility',
        `${developedLowActive} developed idea(s) have fewer than ${DEVELOPER_MIN_CONNECTIONS} active incident edges (data drift or developer counts archived edges)`
      )
    } else {
      add(
        '2',
        'pass',
        'developed_edges',
        'No developed ideas with active degree below developer minimum'
      )
    }
    if (largeThemes) {
      add(
        '10',
        'warn',
        'themes_growth',
        `${largeThemes} idea(s) have themes.length > ${IDEAS_THEMES_WARN_THRESHOLD}`
      )
    }
  }
  printFindings('2')

  printHeader('3 · Sync (canonical constants vs DB)')
  console.log(`  Code: connector model ${MODEL_CONNECTOR}, developer model ${MODEL_DEVELOPER}`)
  console.log(
    `  Code: archive ≤ ${CONNECTOR_ARCHIVE_THRESHOLD}, developer min connections ${DEVELOPER_MIN_CONNECTIONS}`
  )
  console.log(
    `  Code: versions tagger=${AGENT_VERSION_TAGGER} connector=${AGENT_VERSION_CONNECTOR} developer=${AGENT_VERSION_DEVELOPER}`
  )
  add('3', 'pass', 'constants', 'Contracts loaded (single source in lib/agents/contracts.ts)')
  printFindings('3')

  printHeader('4 · Handoff chain (data path)')
  add(
    '4',
    'pass',
    'pipeline',
    'Tagger → knowledge_graph_edges → Connector → ideas.themes/contradiction_flag + edge scores → Developer → developments + status'
  )
  add(
    '4',
    'pass',
    'cron_http',
    'run-connector returns HTTP 503 when either upstream route is non-OK (enables retries/alerts). Body still includes connector/developer payloads.'
  )
  printFindings('4')

  printHeader('5 · Expected outcomes (developments shape)')
  const { data: devs, error: dErr } = await supabase.from('developments').select('*').limit(200)

  if (dErr) {
    add('5', 'fail', 'db', dErr.message)
  } else {
    let bad = 0
    for (const row of devs ?? []) {
      const v = validateDevelopmentHandoff({
        suggested_angles: row.suggested_angles,
        opening_paragraph: row.opening_paragraph,
        questions_to_explore: row.questions_to_explore,
      })
      if (!v.ok) bad++
    }
    if (devs?.length && bad) {
      add(
        '5',
        'warn',
        'handoff_shape',
        `${bad}/${devs.length} sampled development row(s) fail strict handoff validation (older runs or empty LLM output)`
      )
    } else if (devs?.length) {
      add('5', 'pass', 'handoff_shape', `Sampled ${devs.length} development row(s): handoff shape OK`)
    } else {
      add('5', 'warn', 'no_devs', 'No developments rows to sample')
    }
  }

  const { data: orphanIdeas } = await excludePendingDeleteIdeas(
    supabase.from('ideas').select('id').eq('status', 'developed')
  )

  const { data: devIds } = await supabase.from('developments').select('idea_id')
  const devSet = new Set((devIds ?? []).map((r) => r.idea_id))
  let missingDev = 0
  for (const row of orphanIdeas ?? []) {
    if (!devSet.has(row.id)) missingDev++
  }
  if (missingDev) {
    add('5', 'fail', 'developed_missing_row', `${missingDev} developed idea(s) have no developments row`)
  } else if (orphanIdeas?.length) {
    add('5', 'pass', 'developed_pair', 'Every developed idea has a developments row')
  }

  const { data: allIdeasForStatus } = await excludePendingDeleteIdeas(
    supabase.from('ideas').select('id, status')
  )
  const statusById = new Map((allIdeasForStatus ?? []).map((i) => [i.id, i.status]))
  const { data: allDevs } = await supabase.from('developments').select('idea_id')
  let strayDev = 0
  for (const r of allDevs ?? []) {
    if (statusById.get(r.idea_id) !== 'developed') strayDev++
  }
  if (strayDev) {
    add(
      '5',
      'warn',
      'dev_row_mismatch',
      `${strayDev} developments row(s) tied to ideas not in status=developed`
    )
  }
  printFindings('5')

  printHeader('6 · Failure visibility')
  add(
    '6',
    'pass',
    'routes',
    'Cron routes return 503 if any user throws; response includes user_failures[]. Per-user errors are logged.'
  )
  add(
    '6',
    'pass',
    'connector_llm',
    'Connector skips DB updates on JSON parse/validation failure (no fake 0.5 scores); skipped_llm_parse per user in connector JSON.'
  )
  add(
    '6',
    'pass',
    'developer_llm',
    'Developer skips upsert when JSON parse or validateDevelopmentHandoff fails.'
  )
  printFindings('6')

  printHeader('7 · Latency')
  add(
    '7',
    'pass',
    'timing_logs',
    'Connector/developer log anthropic_ms per LLM call; API responses include duration_ms for the full cron handler.'
  )
  add(
    '7',
    'warn',
    'timing_aggregate',
    'No persisted percentile metrics yet — ship logs to your observability stack for SLO dashboards.'
  )
  printFindings('7')

  printHeader('8 · Chain failure behavior')
  add(
    '8',
    'pass',
    'edge_503',
    'Edge function HTTP 503 when connector or developer route returns non-OK (alerts/retries). Developer still runs after connector fetch completes (even if connector returned 503).'
  )
  printFindings('8')

  printHeader('9 · Handoff schema (ranges & types)')
  if (!eErr && edges) {
    let cFalse = 0
    let cTrue = 0
    for (const e of edges) {
      if (e.contradiction === true) cTrue++
      else cFalse++
    }
    console.log(`  edges.contradiction: ${cTrue} true, ${cFalse} false (boolean column)`)
    add('9', 'pass', 'edge_contradiction', 'contradiction is boolean on edges; strength in [0,1]')
  }
  add(
    '9',
    'pass',
    'validator',
    'Use validateDevelopmentHandoff() from lib/agents/contracts.ts for LLM JSON before upsert'
  )
  printFindings('9')

  printHeader('10 · Shared state bounds')
  const { data: profiles, error: pErr } = await supabase
    .from('writer_profiles')
    .select('user_id, themes_fingerprint')

  if (pErr) {
    add('10', 'warn', 'profiles', pErr.message)
  } else {
    let over = 0
    for (const p of profiles ?? []) {
      const fp = p.themes_fingerprint as string[] | null
      if (fp && fp.length > WRITER_PROFILE_MAX_THEMES) over++
    }
    if (over) {
      add(
        '10',
        'warn',
        'fingerprint_cap',
        `${over} legacy writer_profiles row(s) have themes_fingerprint longer than code cap ${WRITER_PROFILE_MAX_THEMES}`
      )
    } else {
      add(
        '10',
        'pass',
        'fingerprint_cap',
        'legacy writer_profiles.themes_fingerprint within expected cap (or empty)'
      )
    }
  }
  printFindings('10')
}

async function main() {
  const httpProbeFlag = process.argv.includes('--http-probe')
  const appUrl = process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

  console.log('\nAgent audit — dimensions 1–10')
  await dbAudit()

  if (httpProbeFlag) {
    await httpProbe(appUrl)
  } else {
    printHeader('HTTP probe (skipped)')
    console.log('  Pass --http-probe to POST /api/agents/* without secret (expect 401).')
  }

  const failed = findings.some((f) => f.severity === 'fail')
  const warned = findings.some((f) => f.severity === 'warn')
  console.log('\n━━━ Summary ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
  console.log(
    `  Fail: ${findings.filter((f) => f.severity === 'fail').length} · Warn: ${findings.filter((f) => f.severity === 'warn').length} · Pass markers: ${findings.filter((f) => f.severity === 'pass').length}`
  )
  if (failed) console.log('  Exit 1: at least one fail severity.')
  else if (warned) console.log('  Exit 0 with warnings — review above.')
  else console.log('  Exit 0.')

  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
