/**
 * Copy/docs — map is corpus layout; C is keep/kill; no "Aevron found" as the product.
 *
 *   npx tsx scripts/audit-copy-docs.ts
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

type Case = { name: string; pass: boolean }

const cases: Case[] = []

function check(name: string, pass: boolean) {
  cases.push({ name, pass })
  if (!pass) console.error(`FAIL  ${name}`)
  else console.log(`ok    ${name}`)
}

function file(rel: string): string {
  return readFileSync(join(process.cwd(), rel), 'utf8')
}

const sidebar = file('app/(main)/dashboard/_components/Sidebar.tsx')
check('sidebar label is Map', sidebar.includes('label="Map"') && !sidebar.includes('Knowledge Graph'))

const walk = file('lib/walkthrough/route-configs.ts')
check(
  'walkthrough does not say Aevron found connections',
  !walk.includes('connections Aevron found')
)
check('walkthrough graph is a corpus map', walk.includes('Your corpus map'))
check('walkthrough synthesis is keep or kill', walk.includes('keep it or kill it'))
check(
  'walkthrough learns surviving claims not surprise',
  walk.includes('Which thoughts survive') && !walk.includes('Teach Aevron what surprises you')
)

const welcome = file('lib/dashboard/build-dashboard-welcome.ts')
check('empty dashboard is type-or-silent', welcome.includes('what follows, or stay quiet'))
check('welcome does not connect the dots', !welcome.includes('connecting the dots'))

const catchUp = file('app/(main)/dashboard/_components/DashboardCatchUpZone.tsx')
check('catch-up says links on the map', catchUp.includes("links'} on the map"))
check('catch-up asks keep or kill', catchUp.includes('A thought to keep or kill.'))
check('catch-up does not say connections found', !catchUp.includes('connections found'))

const overlay = file('app/(main)/dashboard/_components/OnboardingOverlay.tsx')
check('intro overlay names The Map', overlay.includes('The Map') && !overlay.includes('The Knowledge Graph'))

const home = file('components/home/constants.ts')
check('marketing connects via corpus map', home.includes('corpus map'))
check('marketing hero is keep or kill', home.includes('thoughts to keep or kill'))
check('marketing does not found 34 connections', !home.includes('Found 34 connections'))

const hero = file('components/home/Hero.tsx')
check('hero subhead is keep or kill', hero.includes('keep it or kill it'))
check('hero does not say connected to', !hero.includes('connected to'))

const shift = file('components/home/ShiftStatement.tsx')
check('why-Aevron is keep or kill', shift.includes('thought to keep or kill'))
check('why-Aevron does not say what it found', !shift.includes('what it found'))

const triggers = file('lib/explorer/trigger-detection.ts')
const runConnector = file('supabase/functions/run-connector/index.ts')
check(
  'notifications do not say Aevron found a contradiction',
  !triggers.includes('Aevron found a contradiction') &&
    !runConnector.includes('Aevron found a contradiction')
)
check(
  'dormant notification does not quote insight captions',
  !triggers.includes('top_insight') && !runConnector.includes("Here's something it found")
)
check(
  'app and edge dormant copy stay in lockstep',
  triggers.includes('A thought to keep or kill') &&
    runConnector.includes('A thought to keep or kill')
)

const synth = file('app/(main)/synthesis/_components/SynthesisClient.tsx')
check(
  'synthesis hero is keep or kill',
  synth.includes('Keep them or kill them') &&
    !synth.includes('Aevron found patterns across your ideas')
)

const presentation = file('lib/notifications/presentation.ts')
check('inbox CTA is View on map', presentation.includes('View on map') && !presentation.includes('Knowledge Graph'))

const overview = file('docs/product-overview.md')
check('docs overview names corpus map', overview.includes('Corpus Map'))
check('docs overview names keep or kill', overview.includes('keep or kill'))

const guidance = file('docs/user-guidance.md')
check('guidance map is not the announcement of C', guidance.includes('does **not** announce C'))

const failed = cases.filter((c) => !c.pass)
console.log(`\n${cases.length - failed.length}/${cases.length} passed`)
if (failed.length) process.exit(1)
