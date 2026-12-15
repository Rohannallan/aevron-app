/**
 * Permanent finance ship gate — runs Fix-0..6 audits sequentially.
 * Exit non-zero on first failure.
 *
 * Run: node --import tsx scripts/finance-permanent-ship-gate.ts
 */

import { spawnSync } from 'node:child_process'

const scripts = [
  'scripts/finance-fix-0-audit.ts',
  'scripts/finance-fix-1-audit.ts',
  'scripts/finance-fix-2-audit.ts',
  'scripts/finance-fix-3-audit.ts',
  'scripts/finance-fix-4-audit.ts',
  'scripts/finance-fix-5-audit.ts',
  'scripts/finance-fix-6-audit.ts',
  'scripts/finance-results-ship-gate.ts',
  'scripts/finance-hold-sell-entity-audit.ts',
  'scripts/finance-horizon-answer-audit.ts',
  'scripts/finance-header-internal-audit.ts',
  'scripts/finance-phase-h-audit.ts',
  'scripts/finance-domain-golden.ts',
  'scripts/capabilities-smoke.ts',
  'scripts/domain-expertise-p4-regression.ts',
  'scripts/finance-implementation-1-audit.ts',
  'scripts/finance-implementation-1-service-audit.ts',
  'scripts/finance-implementation-2-audit.ts',
  'scripts/finance-implementation-3-audit.ts',
  'scripts/finance-implementation-4-audit.ts',
  'scripts/finance-implementation-5-audit.ts',
]

console.log('=== FINANCE PERMANENT SHIP GATE ===\n')

let failed = 0
for (const script of scripts) {
  console.log(`\n>>> ${script}`)
  const r = spawnSync(process.execPath, ['--import', 'tsx', script], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: process.env,
  })
  if (r.stdout) process.stdout.write(r.stdout)
  if (r.stderr) process.stderr.write(r.stderr)
  if (r.status !== 0) {
    console.error(`\nFAILED: ${script} (exit ${r.status})`)
    failed++
    process.exit(r.status ?? 1)
  }
}

console.log('\n=== ALL AUDITS GREEN ===')
process.exit(failed > 0 ? 1 : 0)
