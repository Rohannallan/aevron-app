/**
 * Fast assertions on parseConnectorAnalysis / validateDevelopmentHandoff (no DB, no LLM).
 * Also guards excludePendingDeleteIdeas call order (see lib/ideas/active-queries.ts).
 * npm run test:contracts
 */
import { readFileSync, readdirSync, statSync } from 'fs'
import { join } from 'path'
import {
  parseConnectorAnalysis,
  validateDevelopmentHandoff,
} from '../lib/agents/contracts'
import {
  finalizeConnectorClaim,
  isRenderableClaim,
  claimInsightForAgents,
  rejectClaimLanguage,
  formatClaimStory,
  formatClaimStoryProse,
  formatDerivedClaimStory,
} from '../lib/claims'
import { onboardingDemoClaimPassesLanguage } from '../lib/onboarding/demo-claim'

function assert(cond: boolean, message: string) {
  if (!cond) throw new Error(`Assertion failed: ${message}`)
}

/**
 * Terminal Supabase methods (.single / .maybeSingle) must come after
 * excludePendingDeleteIdeas(), not inside its argument list.
 */
function findBadActiveQueryNesting(src: string): boolean {
  const needle = 'excludePendingDeleteIdeas('
  let idx = 0
  while ((idx = src.indexOf(needle, idx)) !== -1) {
    let depth = 1
    let i = idx + needle.length
    while (i < src.length && depth > 0) {
      const rest = src.slice(i)
      if (depth === 1 && /^\s*\.(single|maybeSingle)\s*\(/.test(rest)) {
        return true
      }
      if (rest.startsWith('//') || rest.startsWith('/*')) {
        i++
        continue
      }
      const ch = src[i]
      if (ch === '(') depth++
      else if (ch === ')') depth--
      i++
    }
    idx += needle.length
  }
  return false
}

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
}

function assertActiveQueryCallOrder() {
  const roots = ['app', 'lib', 'scripts']

  for (const root of roots) {
    walkTsFiles(join(process.cwd(), root), (file) => {
      const src = stripComments(readFileSync(file, 'utf8'))
      if (!src.includes('excludePendingDeleteIdeas')) return
      if (findBadActiveQueryNesting(src)) {
        throw new Error(
          `${file}: excludePendingDeleteIdeas() must wrap the filter builder only — ` +
            'call .single() / .maybeSingle() after the helper, not inside it. ' +
            'See lib/ideas/active-queries.ts'
        )
      }
    })
  }
}

function walkTsFiles(dir: string, onFile: (path: string) => void) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    const st = statSync(path)
    if (st.isDirectory()) {
      if (name === 'node_modules' || name.startsWith('.')) continue
      walkTsFiles(path, onFile)
    } else if (/\.(ts|tsx)$/.test(name)) {
      onFile(path)
    }
  }
}

function run() {
  assertActiveQueryCallOrder()

  const base = {
    insight: 'Combining A and B reveals a new angle.',
    insight_score: 0.6,
    contradiction: false,
    themes: [] as string[],
  }

  assert(parseConnectorAnalysis(null) === null, 'null rejected')
  assert(parseConnectorAnalysis(undefined) === null, 'undefined rejected')
  assert(
    parseConnectorAnalysis({ ...base, connection_score: 0.5 }) !== null,
    'empty themes ok'
  )
  assert(
    parseConnectorAnalysis({ ...base, connection_score: 0.5, themes: ['x'] })?.themes[0] ===
      'x',
    'single theme'
  )
  assert(
    parseConnectorAnalysis({ ...base, connection_score: 2 }) === null,
    'score >1'
  )
  assert(
    parseConnectorAnalysis({ ...base, connection_score: -0.1 }) === null,
    'score <0'
  )
  assert(
    parseConnectorAnalysis({
      ...base,
      connection_score: 0,
      contradiction: true,
      themes: ['a', 'b'],
    }) !== null,
    'zero strength ok'
  )
  assert(
    parseConnectorAnalysis({ ...base, connection_score: 0.5, contradiction: 'no' }) ===
      null,
    'non-boolean contradiction rejected'
  )
  assert(
    parseConnectorAnalysis({ ...base, connection_score: 0.5, themes: 'no' }) === null,
    'non-array themes rejected'
  )

  assert(
    parseConnectorAnalysis({
      connection_score: 0.7,
      insight: 'Combining A and B reveals a new angle.',
      insight_score: 0.6,
      contradiction: true,
      contradiction_reason: 'A asserts X while B asserts not-X.',
      themes: ['Philosophy'],
    })?.contradiction_reason === 'A asserts X while B asserts not-X.',
    'contradiction_reason preserved when contradiction true'
  )
  assert(
    parseConnectorAnalysis({
      connection_score: 0.7,
      insight: 'Combining A and B reveals a new angle.',
      insight_score: 0.6,
      contradiction: false,
      contradiction_reason: 'should be ignored',
      themes: ['Philosophy'],
    })?.contradiction_reason === null,
    'contradiction_reason cleared when contradiction false'
  )

  const nullInsight = parseConnectorAnalysis({
    connection_score: 0.5,
    insight: null,
    contradiction: false,
    themes: [],
    relationship_type: 'same_thought',
  })
  assert(nullInsight?.insight === null, 'null insight allowed')
  assert(nullInsight?.relationship_type === 'same_thought', 'same_thought parsed')
  assert(nullInsight?.insight_score === 0, 'null insight zeros score')

  const contradictsFromType = parseConnectorAnalysis({
    connection_score: 0.7,
    insight: null,
    contradiction: false,
    themes: ['Maths'],
    relationship_type: 'contradicts',
  })
  assert(contradictsFromType?.contradiction === true, 'contradicts type forces flag')
  assert(contradictsFromType?.relationship_type === 'contradicts', 'contradicts type kept')

  const missingInsight = parseConnectorAnalysis({
    connection_score: 0.4,
    contradiction: false,
    themes: [],
  })
  assert(missingInsight?.insight === null, 'missing insight allowed')
  assert(missingInsight?.relationship_type === 'similar', 'default similar')

  assert(
    rejectClaimLanguage(
      'When progress updates are shared publicly, they may function as substitutes.'
    ).ok === false,
    'banned phrase rejected'
  )
  assert(
    rejectClaimLanguage(
      'Public identity work — it substitutes for compounding skill.'
    ).ok === false,
    'em-dash rejected'
  )
  assert(
    rejectClaimLanguage(
      'The even bound is tight and n=6 fails.',
      'The even bound is tight.',
      'n=6 fails the construction.'
    ).ok === true,
    'grounded claim accepted'
  )
  assert(
    isRenderableClaim({
      relationship_type: 'similar',
      insight:
        'When progress updates are shared publicly, they may function as substitutes.',
    }) === false,
    'historical similar thesis not renderable'
  )
  assert(
    isRenderableClaim({
      relationship_type: 'tests',
      insight: 'The even bound is tight and n=6 fails.',
    }) === true,
    'typed grounded claim renderable'
  )
  assert(
    isRenderableClaim({ relationship_type: 'same_thought', insight: null }) === false,
    'same_thought not a claim'
  )
  assert(
    isRenderableClaim({ relationship_type: 'similar', contradiction: true }) === true,
    'contradiction is a claim even without insight'
  )
  assert(
    claimInsightForAgents({
      relationship_type: 'similar',
      contradiction: true,
      insight:
        'When progress updates are shared publicly, they may function as substitutes.',
    }) === null,
    'contradiction does not launder a glib insight into agents'
  )

  const finalizedSame = finalizeConnectorClaim(
    {
      connection_score: 0.9,
      insight: 'These two thoughts are secretly the same thesis about identity.',
      insight_score: 0.8,
      contradiction: false,
      relationship_type: 'same_thought',
    },
    'I should ship this week.',
    'Ship this week.'
  )
  assert(finalizedSame.insight === null, 'same_thought drops insight')
  assert(finalizedSame.insight_score === 0, 'same_thought zeros score')

  const finalizedGlib = finalizeConnectorClaim(
    {
      connection_score: 0.6,
      insight:
        'When progress updates are shared publicly, they may function as authenticity capital.',
      insight_score: 0.74,
      contradiction: false,
      relationship_type: 'supports',
    },
    'I posted about my values.',
    'The compounding work still is not done.'
  )
  assert(finalizedGlib.insight === null, 'glib supports insight stripped')
  assert(finalizedGlib.relationship_type === 'supports', 'type kept when insight stripped')

  const derived = formatDerivedClaimStory({
    textA: 'The even bound is tight.',
    textB: 'n=6 fails the construction.',
    claim: 'The even bound is tight and n=6 fails.',
    wrongIf: 'a smaller even n works',
  })
  assert(derived.claim === 'The even bound is tight and n=6 fails.', 'derived claim kept')
  const prose = formatClaimStoryProse(derived)
  assert(prose.includes('You wrote'), 'story leads with quotes')
  assert(prose.includes('Would be wrong if'), 'story includes kill condition')

  const glibContra = formatClaimStory({
    textA: 'Ship this week.',
    textB: 'Do not ship yet.',
    contradiction: true,
    insight:
      'When progress updates are shared publicly, they may function as substitutes.',
  })
  assert(glibContra.claim === null, 'glib contradiction insight not shown as C')

  const angles = ['a', 'b', 'c'].join('\n\n')
  const devOk = validateDevelopmentHandoff({
    suggested_angles: angles,
    opening_paragraph: 'Hello.',
    questions_to_explore: ['q1', 'q2', 'q3', 'q4', 'q5'],
  })
  assert(devOk.ok, 'development handoff valid')

  const devBad = validateDevelopmentHandoff({
    suggested_angles: 'only one',
    opening_paragraph: '',
    questions_to_explore: [],
  })
  assert(!devBad.ok, 'development handoff rejects bad payload')

  const devArr = validateDevelopmentHandoff({
    suggested_angles: ['a', 'b', 'c'],
    opening_paragraph: 'Hi.',
    questions_to_explore: ['1', '2', '3', '4', '5'],
  })
  assert(devArr.ok, 'angles as array accepted')

  assert(
    onboardingDemoClaimPassesLanguage(),
    'onboarding demo claim passes language gate'
  )

  console.log('verify-agent-contracts: all checks passed.')
}

run()
