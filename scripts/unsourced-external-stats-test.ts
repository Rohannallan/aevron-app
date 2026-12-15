/**
 * Unsourced-stats rewrite gate + scanner.
 *
 *   npx tsx scripts/unsourced-external-stats-test.ts
 */
import { nonDeliverWarrantsValidator } from '../app/agents/explorer-turn-classifier'
import {
  applyUnsourcedStatsDropOrLabel,
  findUnsourcedExternalStats,
  hadExternalResearchThisTurn,
} from '../lib/exploration/unsourced-external-stats'

const NOTE_TAKING =
  "When we talk about note-taking strategies, there are a lot of abstract strategies available in the market, but they are usually not implementable. There's only one strategy that actually works. It's either you use pen and paper to capture notes or just capture in Aevron and let everyone handle the rest of it."

const FIX3_BARE_RATE_NEXT_TO_SOURCED = `Buffer's analysis of more than 2 million LinkedIn posts across 94,000+ accounts found that posting more often increases reach — but you can't post random content and expect it to convert.

${'The calendar spine and one-idea discipline sit in the thinker’s captures. '.repeat(12)}

Daily posters see a 4.2x lead-gen lift.`

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

function sameSet(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x, i) => x.toLowerCase() === b[i].toLowerCase())
}

function main() {
  assert(
    nonDeliverWarrantsValidator(NOTE_TAKING) === true,
    'note-taking prompt still routes validator (word "market") — rewrite gate must be elsewhere'
  )

  assert(
    hadExternalResearchThisTurn({ searchRan: false }) === false,
    'no research → do not enter pass'
  )
  assert(
    hadExternalResearchThisTurn({
      searchRan: false,
      webSearchToolUseCount: 0,
      webGroundingCount: 0,
    }) === false,
    'zeros are not research'
  )
  assert(
    hadExternalResearchThisTurn({ webGroundingCount: 1 }) === true,
    'web groundings count as research'
  )
  assert(
    hadExternalResearchThisTurn({ webSearchToolUseCount: 1 }) === true,
    'native web_search counts as research'
  )
  assert(
    hadExternalResearchThisTurn({ searchRan: true }) === true,
    'pre-fetched search_ran counts as research'
  )

  const noteDraft =
    'Studies show 81% of notes are never revisited after capture. The rest of this reply is a category challenge of pen and paper vs Aevron.'
  assert(
    sameSet(findUnsourcedExternalStats(noteDraft), ['81%']),
    `bare 81% still scans: ${findUnsourcedExternalStats(noteDraft).join(',')}`
  )
  assert(
    hadExternalResearchThisTurn({
      searchRan: false,
      webSearchToolUseCount: 0,
      fetchPageToolUseCount: 0,
      capturedWebSearchCount: 0,
      webGroundingCount: 0,
    }) === false,
    'VERIFY original turn: search_ran=false → pass does not enter even if 81% would scan'
  )

  assert(
    findUnsourcedExternalStats(
      'Your own graph says 81% of notes are never revisited after capture.'
    ).length === 0,
    'graph-attributed 81% must not scan'
  )
  assert(
    findUnsourcedExternalStats(
      'Your calendar note (71% connection) locates the failure in absence of forward strategy.'
    ).length === 0,
    '71% connection score must not scan'
  )
  assert(
    findUnsourcedExternalStats(
      'This thread captured 12% churn as the thinker’s own figure.'
    ).length === 0,
    'this-thread attribution must not scan'
  )

  const fix3Hits = findUnsourcedExternalStats(FIX3_BARE_RATE_NEXT_TO_SOURCED)
  assert(
    fix3Hits.some((t) => t.toLowerCase() === '4.2x'),
    `VERIFY Fix-3: bare 4.2x next to sourced Buffer copy must still scan, got [${fix3Hits.join(',')}]`
  )
  assert(
    hadExternalResearchThisTurn({ searchRan: true, webSearchToolUseCount: 2 }) === true,
    'VERIFY Fix-3: search_ran=true enters the pass'
  )
  const labeled = applyUnsourcedStatsDropOrLabel(FIX3_BARE_RATE_NEXT_TO_SOURCED, ['4.2x'])
  assert(/4\.2x \(unsourced estimate\)/i.test(labeled), 'n=1 labels in place, no full rewrite')
  assert(
    findUnsourcedExternalStats(labeled).length === 0,
    `labeled 4.2x must clear the scanner, still had ${findUnsourcedExternalStats(labeled).join(',')}`
  )
  assert(
    labeled.includes("Buffer's analysis"),
    'drop/label must keep the already-sourced copy'
  )

  assert(
    findUnsourcedExternalStats(
      'Buffer found a 4.2x lead-gen lift for daily posters.'
    ).length === 0,
    '4.2x adjacent to Buffer is already sourced — do not fire'
  )

  assert(
    findUnsourcedExternalStats('Posting 3x/week beats daily posting.').length === 0,
    'cadence 3x/week still ignored'
  )
  assert(
    findUnsourcedExternalStats('The synthesis from August 2024 still holds.').length === 0,
    'years still ignored'
  )

  console.log('PASS unsourced-external-stats', {
    noteTakingStillValidator: true,
    noSearchSkipsPass: true,
    graphAttributionExcluded: true,
    fix3BareRateStillCaught: fix3Hits,
    n1DropOrLabelClears: true,
  })
}

main()
