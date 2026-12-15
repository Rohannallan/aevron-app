#!/usr/bin/env tsx
/**
 * Post-phase performance audit.
 * Run after each perf change: `npm run audit:perf`
 *
 * Prints pass/fail checks and corrective actions for known failure modes.
 */

import { execSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

type Check = {
  id: string
  label: string
  pass: boolean
  failureMode?: string
  correctiveAction?: string
}

function read(rel: string): string {
  const path = join(root, rel)
  return existsSync(path) ? readFileSync(path, 'utf8') : ''
}

function includesAll(rel: string, needles: string[]): boolean {
  const text = read(rel)
  return needles.every(n => text.includes(n))
}

const checks: Check[] = [
  {
    id: 'shell-bootstrap',
    label: 'Main layout uses shell bootstrap (not full bootstrapApp)',
    pass: includesAll('app/(main)/layout.tsx', ['getBootstrapShellForLayout', 'shellToAppBootstrap']),
    failureMode: 'Layout still awaits full bootstrap — settings/archive pay dashboard cost.',
    correctiveAction: 'Restore getBootstrapShellForLayout in app/(main)/layout.tsx.',
  },
  {
    id: 'shell-hydrate',
    label: 'MainAppHydrator calls hydrateShellFromServer',
    pass: read('components/MainAppHydrator.tsx').includes('hydrateShellFromServer'),
    failureMode: 'Shell hydrate overwrites synthesis/settings/archive slices with empty arrays.',
    correctiveAction: 'Use hydrateShellFromServer and preserve sliceReady + route slices in app-store.',
  },
  {
    id: 'route-slices',
    label: 'Route pages load slices on demand',
    pass:
      read('app/(main)/synthesis/_components/SynthesisPageClient.tsx').includes('useRouteSlice') &&
      read('app/(main)/settings/_components/SettingsPageClient.tsx').includes('useRouteSlice') &&
      read('app/(main)/archive/_components/ArchivePageClient.tsx').includes('useRouteSlice'),
    failureMode: 'Synthesis/settings/archive show empty data after shell-only layout.',
    correctiveAction: 'Add useRouteSlice(slice) to each page client and gate render on sliceReady.',
  },
  {
    id: 'idea-panel-lazy',
    label: 'TopBar lazy-loads IdeaPanel',
    pass: read('app/(main)/dashboard/_components/TopBar.tsx').includes('IdeaPanelLazy'),
    failureMode: '~1.8k lines of IdeaPanel JS on every chrome page.',
    correctiveAction: 'Import IdeaPanel via IdeaPanelLazy dynamic() wrapper.',
  },
  {
    id: 'cache-invalidation',
    label: 'Mutations invalidate app + shell bootstrap caches',
    pass: read('lib/data/invalidate-user-cache.ts').includes('userAppShellCacheTag'),
    failureMode: 'Stale ideas/edges after capture or delete until TTL expires.',
    correctiveAction: 'Call invalidateUserAppCache(userId) in every idea/settings mutation; tag both caches.',
  },
  {
    id: 'capture-invalidate',
    label: 'captureIdea invalidates user cache',
    pass: read('app/actions/ideas.ts').includes('invalidateUserAppCache'),
    failureMode: 'New captures invisible on navigation until cache TTL.',
    correctiveAction: 'Add invalidateUserAppCache(user.id) after successful insert in ideas.ts.',
  },
  {
    id: 'exploration-parallel',
    label: 'Exploration home parallelizes secondary fetches',
    pass:
      read('app/exploration/page.tsx').includes('Promise.all') &&
      read('lib/data/fetch-exploration-work-items.ts').includes('preloadedSessionRows'),
    failureMode: 'Duplicate session queries and sequential waterfall on exploration home.',
    correctiveAction: 'Pass preloadedSessionRows to fetchExplorationHomeLists; batch secondary Promise.all.',
  },
  {
    id: 'exploration-get-user',
    label: 'Exploration home uses cached getUser + getUserShell',
    pass:
      read('app/exploration/page.tsx').includes('getUser') &&
      read('app/exploration/page.tsx').includes('getUserShell'),
    failureMode: 'Extra auth/profile round-trips on exploration home.',
    correctiveAction: 'Replace supabase.auth.getUser + fetchDisplayName with getUser/getUserShell.',
  },
  {
    id: 'shell-no-progressions',
    label: 'Shell bootstrap skips heavy progressions query',
    pass: read('lib/data/bootstrap-shell.ts').includes('includeProgressions: false'),
    failureMode: 'Layout still loads full idea_progressions output JSON on every navigation.',
    correctiveAction: 'Pass { includeProgressions: false } to bootstrapDashboardCore in bootstrap-shell.ts.',
  },
  {
    id: 'synthesis-ssr-slice',
    label: 'Synthesis page server-fetches slice',
    pass:
      read('app/(main)/synthesis/page.tsx').includes('bootstrapSynthesisPageData') &&
      read('app/(main)/synthesis/page.tsx').includes('SynthesisSliceHydrator'),
    failureMode: 'Synthesis waits for client-only slice fetch after shell loads.',
    correctiveAction: 'SSR bootstrapSynthesisPageData in synthesis/page.tsx and hydrate via SynthesisSliceHydrator.',
  },
  {
    id: 'instant-main-nav',
    label: 'Main app routes skip page transition animation',
    pass: read('components/MotionRoot.tsx').includes('usesInstantNav'),
    failureMode: 'Every navigation pays framer-motion enter/exit cost.',
    correctiveAction: 'Skip PageTransition for /dashboard, /graph, /synthesis, /exploration in MotionRoot.',
  },
  {
    id: 'dashboard-deferred',
    label: 'Dashboard defers thinker snapshot to client',
    pass: read('app/(main)/dashboard/page.tsx').includes('getUserShell') &&
      !read('app/(main)/dashboard/page.tsx').includes('fetchDashboardThinkerSnapshot'),
    failureMode: 'Dashboard TTFB blocked on heavy cognitive_map JSON.',
    correctiveAction: 'Move thinker snapshot to useDashboardDeferredData client hook.',
  },
  {
    id: 'loading-shells',
    label: 'Loading shells exist for main + exploration',
    pass:
      existsSync(join(root, 'app/(main)/loading.tsx')) &&
      existsSync(join(root, 'app/exploration/loading.tsx')),
    failureMode: 'Blank screen during slow layout bootstrap.',
    correctiveAction: 'Add loading.tsx with ContentSkeleton under app/(main) and app/exploration.',
  },
  {
    id: 'bootstrap-timeout',
    label: 'Client bootstrap races against a fetch timeout',
    pass: includesAll('lib/stores/app-store.ts', ['withBootstrapTimeout']) &&
      includesAll('lib/stores/bootstrap-guards.ts', ['BOOTSTRAP_FETCH_TIMEOUT_MS']),
    failureMode: 'Hung Supabase bootstrap leaves skeleton forever.',
    correctiveAction: 'Wrap bootstrapApp with withBootstrapTimeout from bootstrap-guards.ts.',
  },
  {
    id: 'no-idle-edge-retry',
    label: 'Missing edges keep loadState ready (no idle flip)',
    pass:
      read('lib/stores/app-store.ts').includes("loadState: 'ready'") &&
      read('lib/stores/app-store.ts').includes('scheduleSilentEdgeRetry') &&
      !read('lib/stores/app-store.ts').includes("loadState: retryEdges ? 'idle'"),
    failureMode: 'Edge repair flips loadState to idle and MotionRoot covers the dashboard.',
    correctiveAction: 'Always set ready after bootstrap; scheduleSilentEdgeRetry for missing edges.',
  },
  {
    id: 'load-watchdog',
    label: 'LoadStateWatchdog mounted in AppStoreProvider',
    pass:
      read('components/AppStoreProvider.tsx').includes('LoadStateWatchdog') &&
      existsSync(join(root, 'components/LoadStateWatchdog.tsx')),
    failureMode: 'Stuck idle/loading with no recovery path.',
    correctiveAction: 'Mount LoadStateWatchdog and clear stuck loadState after LOAD_STATE_WATCHDOG_MS.',
  },
]

function runTypecheck(): Check {
  try {
    execSync('npx tsc --noEmit --pretty false', { cwd: root, stdio: 'pipe' })
    return {
      id: 'typecheck',
      label: 'TypeScript compiles',
      pass: true,
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return {
      id: 'typecheck',
      label: 'TypeScript compiles',
      pass: false,
      failureMode: 'Build/runtime type errors from perf refactor.',
      correctiveAction: `Fix tsc errors:\n${message.slice(0, 1200)}`,
    }
  }
}

function main() {
  const all = [...checks, runTypecheck()]
  const failed = all.filter(c => !c.pass)

  console.log('═══ Aevron performance audit ═══\n')
  for (const check of all) {
    console.log(`${check.pass ? '✓' : '✗'} ${check.label}`)
  }

  if (failed.length > 0) {
    console.log('\n── Corrective actions ──\n')
    for (const check of failed) {
      console.log(`[${check.id}] ${check.failureMode ?? 'Check failed'}`)
      console.log(`  → ${check.correctiveAction ?? 'Investigate and fix.'}\n`)
    }
    process.exit(1)
  }

  console.log('\nAll checks passed.')
}

main()
