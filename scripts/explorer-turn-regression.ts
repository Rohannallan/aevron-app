/**
 * Explorer turn governance regression.
 *
 *   npm run test:explorer-turns              # unit: deriveTurnPlan on synthetic fixtures
 *   npm run test:explorer-turns -- --replay    # G0: live classifyTurn on 14 real-session fixtures
 *   npm run test:explorer-turns -- --deliver-gate # deliver personalization + anchor hits
 *   npm run test:explorer-turns -- --calibrated-gate # short turns stay sharp + brief
 *   npm run test:explorer-turns -- --converse-gate   # mid-length converse scenarios
 *   npm run test:explorer-turns -- --judge           # Haiku length + swap-user judges
 *   npm run test:explorer-turns -- --insight-judge   # Insight quality judge on elevation fixtures
 *   npm run test:explorer-turns -- --stress       # all gates including judge
 *   npm run test:explorer-turns -- --live      # + one extra deliver sample
 *
 * Real-session snapshots are local only and never committed.
 */
import { config } from 'dotenv'
import { existsSync, readFileSync } from 'fs'
import { createClient } from '@supabase/supabase-js'
import { deriveTurnPlan } from '../app/agents/explorer-turn-plan'
import {
  isPreferencePivot,
  isOutputLengthMetaAsk,
  userWordCount,
  applyProportionalTokenCap,
  applyInitiativeTokenCap,
  detectInputCalibration,
  exceedsCalibratedInitiativeLimit,
  looksTruncated,
  CALIBRATED_INITIATIVE_TOKEN_CEILING,
  isAnalysisRequest,
  isComparativeRequest,
  detectArtifactRoom,
  needsInBodyArtifact,
  isArtifactSelectionFollowUp,
  looksLikeStructuredArtifact,
} from '../app/agents/explorer-input-calibration'
import { classifyTurnDeterministic } from '../app/agents/explorer-turn-classifier'
import { mergeSignals } from '../lib/exploration/cognitive-signals'
import { applyEngagementLength } from '../app/agents/explorer-engagement-length'
import {
  applyRegisterBias,
  applyRegisterClassifierBias,
} from '../app/agents/explorer-register-bias'
import {
  appendPersonalizationToTurnPlan,
  derivePersonalizationAnchorsHeuristic,
  serializePersonalizationBundle,
  countAnchorHits,
} from '../app/agents/explorer-personalization-anchors'
import {
  appendInsightBriefToTurnPlan,
  deriveInsightBriefHeuristic,
  serializeInsightBrief,
  shouldUseInsightPrep,
  shouldBufferGeneration,
} from '../app/agents/explorer-insight-brief'
import {
  extractJsonArray,
  extractJsonObject,
  extractJsonValue,
} from '../app/agents/explorer-json-parse'
import { parseSearchResultsFromNotes } from '../app/agents/explorer-search-format'
import { initSessionState } from '../app/agents/explorer-state'
import {
  applyEngagementToState,
  extractLastExplorerQuestion,
  normalizeSessionState,
} from '../app/agents/explorer-engagement'
import type { ExplorationSession, SessionMessage, ThinkerGraphProfile } from '../app/agents/explorer-types'
import type { ClassifierOutput, PersonalizationShape } from '../app/agents/explorer-turn-types'
import { personalizationShapeForMode } from '../app/agents/explorer-turn-types'
import { runExplorerTurn, readExplorerTurnText, parseStateDelta } from '../app/agents/explorer'
import {
  judgeTurnQuality,
  mechanicalLengthCheck,
  logJudgeFailure,
  JUDGE_CALIBRATED_CATEGORIES,
  JUDGE_CONVERSE_CATEGORIES,
  JUDGE_INSIGHT_CATEGORIES,
} from './explorer-turn-judge'
import syntheticFixtures from './fixtures/explorer-regression.json'
import manifest from './fixtures/explorer-regression-manifest.json'
import scenarioMatrix from './fixtures/explorer-scenario-matrix.json'
import {
  buildReformatPrompt,
  collectLiveConvertSource,
  isPlatformReformatRequest,
  liveDiscussionRetrievalQuery,
} from '../lib/exploration/content-platforms'

config({ path: '.env.local' })

type SyntheticFixture = {
  id: string
  description: string
  classifier: ClassifierOutput
  state?: Record<string, unknown>
  user_message?: string
  thinker_profile?: ThinkerGraphProfile
  /** @deprecated fixture legacy key */
  writer_profile?: ThinkerGraphProfile
  expect: {
    effective_mode: string
    max_tokens: number
    end_with_question: boolean
    format: string
    substance_override?: boolean
    inject_world_knowledge?: boolean
    deliver_synthesis?: boolean
    personalization_shape?: PersonalizationShape
    calibrated_sharp?: boolean
    engagement_instruction?: boolean
    register_instruction?: boolean
    require_initiative?: boolean
    calibrated_word_limit?: number | null
    use_insight_prep?: boolean
    buffer_generation?: boolean
  }
}

type ManifestEntry = {
  id: string
  category: string
  session_id: string
  turn_number: number
  user_message?: string
  synthetic_user_message?: boolean
  annotation: string
  expected_mode: string
  expected_personalization_shape?: PersonalizationShape
  must_include: string[]
  must_not_include: string[]
  expect_substance_override?: boolean
  expected_engagement?: string
}

type RealSnapshot = {
  id: string
  session_id: string
  turn_number: number
  user_message: string
  prior_messages: Array<{ role: string; turn_number: number; content: string }>
  session_state_at_turn?: Record<string, unknown>
  session_state_snapshot?: Record<string, unknown>
  static_context_snapshot?: ExplorationSession['static_context']
  entry_type?: ExplorationSession['entry_type']
  entry_angle?: string
  idea_id?: string | null
  golden_assistant_excerpt: string | null
}

const DELIVER_CATEGORIES = new Set(['deliver', 'abandoned_thread', 'deliver_followup'])
const GRAPH_SUBSTANCE_CATEGORIES = new Set(['contradiction', 'belief_arc', 'analogy'])
const CALIBRATED_CATEGORIES = new Set([
  'preference_pivot',
  'acknowledge_clean',
  'short_acknowledge',
  'non_answered',
])
const ARTIFACT_SELECTION_CATEGORIES = new Set(['artifact_selection_followup'])
const CONVERSE_CATEGORIES = new Set([
  'direct_question',
  'clarification',
  'engaged_answer',
  'long_monologue',
])
const ARCHAEOLOGY_OPENER_PATTERN =
  /two months ago|you logged|you've written that|your graph creates|that unresolved thread/i
const AGENT_DISCLOSURE_PATTERN =
  /executor agent|advisor agent|copy it into notion|print it or copy|run (the )?executor/i

/** Synonym groups for flaky deliver must_include terms. */
const TERM_SYNONYMS: Record<string, string[]> = {
  month: ['month', 'calendar', '30-day', 'weekly', 'week', 'day'],
  plan: ['plan', 'calendar', 'schedule', 'roadmap', 'timeline'],
  post: ['post', 'posting', 'publish', 'cadence'],
  cadence: ['cadence', 'schedule', 'frequency', 'weekly', 'daily'],
  file: ['file', 'upload', 'uploaded', 'document', 'attach'],
  upload: ['upload', 'uploaded', 'file', 'document', 'attach'],
}

const POC_FRAMING =
  'The federation pilot can serve commercial validation or proof-of-concept — often both, but they pull in different directions when the product is rough. Which should win when they conflict?'

const DELIVER_OUTLINE_FRAMING = `Here is a draft campaign plan with sections: (1) Objectives, (2) Social media, (3) Student UGC videos, (4) Static carousels. Section 2 is still high-level.`

const SKILLS_TABLE_FRAMING = `## Skills You Can Monetise Right Now

| SKILL | EVIDENCE FROM YOUR GRAPH | MONETISATION FORM |
| --- | --- | --- |
| Strategic thinking + product framing | You designed Aevron positioning from scratch | Fractional product strategist |
| Content strategy + thought leadership | You captured authenticity beats frequency | Content strategy consulting |
| AI tool fluency + workflow design | You debugged MCP servers and API integrations | AI automation consulting |`

const SKILLS_INVENTORY_USER_MESSAGE =
  'Based on whatever you know about me, what are the skills that i can monetise and start earning money from? and also what are the skills that i can learn and earn money from in today\'s time?'

const SKILLS_SELECTION_USER_MESSAGE =
  'I want to first pick up the best skill that I have and the one that I can easily monetize or even learn and then monetize.'


function normalizeStaticContextSnapshot(
  raw: ExplorationSession['static_context']
): ExplorationSession['static_context'] {
  if (!raw) return null
  return {
    idea_id: raw.idea_id ?? '',
    idea_content: raw.idea_content ?? '',
    agent_three_output: raw.agent_three_output ?? {
      suggested_angles: [],
      opening_paragraph: null,
      questions_to_explore: [],
    },
    connected_ideas: raw.connected_ideas ?? [],
    synthesis: raw.synthesis ?? null,
    cluster: raw.cluster ?? null,
    thinker_profile: (() => {
      const profile = raw.thinker_profile ?? raw.writer_profile
      return {
      persona: profile?.persona ?? null,
      primary_domain: profile?.primary_domain ?? null,
      output_type: profile?.output_type ?? null,
      thinking_phase: profile?.thinking_phase ?? null,
      depth_preference: profile?.depth_preference ?? null,
      evidence_preference: profile?.evidence_preference ?? null,
      founder_stage: profile?.founder_stage ?? null,
      founder_primary_goal: profile?.founder_primary_goal ?? null,
      founder_constraint: profile?.founder_constraint ?? null,
      style_fingerprint: profile?.style_fingerprint ?? null,
      research_depth: profile?.research_depth ?? null,
      evidence_type: profile?.evidence_type ?? null,
      piece_length: profile?.piece_length ?? null,
      audience: profile?.audience ?? null,
      top_themes: profile?.top_themes ?? [],
      most_connected_ideas: profile?.most_connected_ideas ?? [],
    }})(),
    cognitive_map_injection: raw.cognitive_map_injection ?? null,
    language_injection: raw.language_injection ?? null,
    thought_evolution_injection: raw.thought_evolution_injection ?? null,
    prior_agent_outputs: raw.prior_agent_outputs ?? [],
  }
}

function termMatches(outputLower: string, term: string): boolean {
  const lowerTerm = term.toLowerCase()
  if (outputLower.includes(lowerTerm)) return true
  const synonyms = TERM_SYNONYMS[lowerTerm]
  if (!synonyms) return false
  return synonyms.some((syn) => outputLower.includes(syn))
}

function countMustIncludeHits(output: string, terms: string[]): number {
  const lower = output.toLowerCase()
  return terms.filter((term) => termMatches(lower, term)).length
}

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message)
}

function buildSyntheticSelectionSnapshot(entry: ManifestEntry): RealSnapshot {
  return {
    id: entry.id,
    session_id: entry.session_id,
    turn_number: entry.turn_number,
    user_message: entry.user_message ?? SKILLS_SELECTION_USER_MESSAGE,
    prior_messages: [
      { role: 'user', turn_number: 1, content: SKILLS_INVENTORY_USER_MESSAGE },
      { role: 'assistant', turn_number: 1, content: SKILLS_TABLE_FRAMING },
    ],
    golden_assistant_excerpt: null,
  }
}

function resolveFixtureSnapshot(
  entry: ManifestEntry,
  snapshots: Map<string, RealSnapshot>
): RealSnapshot | null {
  let snap = snapshots.get(entry.id)
  if (!snap) {
    snap = [...snapshots.values()].find((s) => s.session_id === entry.session_id)
  }
  if (!snap && entry.category === 'artifact_selection_followup') {
    return buildSyntheticSelectionSnapshot(entry)
  }
  return snap ?? null
}

function runScenarioMatrixCoverageTest(): void {
  const manifestIds = new Set((manifest as ManifestEntry[]).map((e) => e.id))
  const syntheticIds = new Set((syntheticFixtures as SyntheticFixture[]).map((f) => f.id))
  let covered = 0

  for (const row of scenarioMatrix.scenarios) {
    if (row.status === 'deferred' || !row.fixture_id) continue
    const inManifest = manifestIds.has(row.fixture_id)
    const inSynthetic = syntheticIds.has(row.fixture_id)
    assert(
      inManifest || inSynthetic,
      `scenario #${row.id} ${row.slug}: fixture ${row.fixture_id} missing from manifest/synthetic`
    )
    covered++
  }

  console.log(`  ✓ scenario matrix: ${covered}/${scenarioMatrix.scenarios.filter((s) => s.status === 'covered').length} covered fixtures present`)
}

function appendSyntheticPrior(
  entry: ManifestEntry,
  priorMessages: SessionMessage[],
  session: ExplorationSession
): void {
  const framingCategories = new Set([
    'preference_pivot',
    'clarification',
    'engaged_answer',
    'non_answered',
  ])

  if (framingCategories.has(entry.category)) {
    priorMessages.push({
      id: `${entry.session_id}-poc-framing`,
      session_id: entry.session_id,
      user_id: session.user_id,
      role: 'assistant',
      content: POC_FRAMING,
      turn_number: Math.max(0, entry.turn_number - 1),
      retrieved_idea_ids: [],
      search_ran: false,
      search_query: null,
      search_results: null,
      state_delta: null,
      created_at: new Date().toISOString(),
    })
  }

  if (entry.category === 'deliver_followup') {
    priorMessages.push({
      id: `${entry.session_id}-deliver-outline`,
      session_id: entry.session_id,
      user_id: session.user_id,
      role: 'assistant',
      content: DELIVER_OUTLINE_FRAMING,
      turn_number: Math.max(0, entry.turn_number - 1),
      retrieved_idea_ids: [],
      search_ran: false,
      search_query: null,
      search_results: null,
      state_delta: null,
      created_at: new Date().toISOString(),
    })
  }

  if (entry.category === 'artifact_selection_followup') {
    const hasArtifact = priorMessages.some(
      (message) =>
        message.role === 'assistant' && looksLikeStructuredArtifact(message.content)
    )
    if (!hasArtifact) {
      priorMessages.push(
        {
          id: `${entry.session_id}-skills-q1`,
          session_id: entry.session_id,
          user_id: session.user_id,
          role: 'user',
          content: SKILLS_INVENTORY_USER_MESSAGE,
          turn_number: Math.max(0, entry.turn_number - 1),
          retrieved_idea_ids: [],
          search_ran: false,
          search_query: null,
          search_results: null,
          state_delta: null,
          created_at: new Date().toISOString(),
        },
        {
          id: `${entry.session_id}-skills-table`,
          session_id: entry.session_id,
          user_id: session.user_id,
          role: 'assistant',
          content: SKILLS_TABLE_FRAMING,
          turn_number: Math.max(0, entry.turn_number - 1),
          retrieved_idea_ids: [],
          search_ran: false,
          search_query: null,
          search_results: null,
          state_delta: null,
          created_at: new Date().toISOString(),
        }
      )
    }
  }
}

const REAL_SNAPSHOT_PATH = 'scripts/fixtures/explorer-regression-real.json'

/**
 * Mined real-session snapshots stay local: they hold researcher transcript
 * text and are gitignored. Gates that need them skip when the file is absent;
 * the synthetic unit checks never read it.
 */
function loadRealSnapshots(): Map<string, RealSnapshot> | null {
  if (!existsSync(REAL_SNAPSHOT_PATH)) {
    console.log(`  – skipped: ${REAL_SNAPSHOT_PATH} is not present. Regenerate it from your own sessions; it is never committed.`)
    return null
  }
  const rows = JSON.parse(readFileSync(REAL_SNAPSHOT_PATH, 'utf8')) as RealSnapshot[]
  return new Map(rows.map((row) => [row.id, row]))
}

function runSyntheticFixtures(): void {
  for (const fixture of syntheticFixtures as SyntheticFixture[]) {
    const state = {
      ...initSessionState(),
      ...(fixture.state ?? {}),
    }
    const plan = deriveTurnPlan(
      fixture.classifier,
      state,
      fixture.user_message,
      fixture.thinker_profile ?? fixture.writer_profile ?? null
    )

    assert(
      plan.effective_mode === fixture.expect.effective_mode,
      `${fixture.id}: expected effective_mode ${fixture.expect.effective_mode}, got ${plan.effective_mode}`
    )
    assert(
      plan.max_tokens === fixture.expect.max_tokens,
      `${fixture.id}: expected max_tokens ${fixture.expect.max_tokens}, got ${plan.max_tokens}`
    )
    assert(
      plan.end_with_question === fixture.expect.end_with_question,
      `${fixture.id}: expected end_with_question ${fixture.expect.end_with_question}, got ${plan.end_with_question}`
    )
    assert(
      plan.format === fixture.expect.format,
      `${fixture.id}: expected format ${fixture.expect.format}, got ${plan.format}`
    )
    if (fixture.expect.substance_override !== undefined) {
      assert(
        plan.substance_override === fixture.expect.substance_override,
        `${fixture.id}: expected substance_override ${fixture.expect.substance_override}, got ${plan.substance_override}`
      )
    }
    if (fixture.expect.inject_world_knowledge !== undefined) {
      assert(
        plan.inject_world_knowledge === fixture.expect.inject_world_knowledge,
        `${fixture.id}: expected inject_world_knowledge ${fixture.expect.inject_world_knowledge}, got ${plan.inject_world_knowledge}`
      )
    }
    if (fixture.expect.deliver_synthesis) {
      assert(
        plan.turn_instructions.includes('DUAL-SOURCE DELIVER'),
        `${fixture.id}: deliver turn missing DUAL-SOURCE DELIVER instruction`
      )
    }
    if (fixture.expect.personalization_shape) {
      assert(
        plan.personalization_shape === fixture.expect.personalization_shape,
        `${fixture.id}: expected personalization_shape ${fixture.expect.personalization_shape}, got ${plan.personalization_shape}`
      )
    }
    if (fixture.expect.calibrated_sharp) {
      assert(
        plan.turn_instructions.includes('CALIBRATED SHARP REPLY'),
        `${fixture.id}: missing CALIBRATED SHARP instruction`
      )
      assert(plan.elevation === 'none', `${fixture.id}: tight calibrated should have elevation none`)
      assert(
        plan.inject_world_knowledge === false,
        `${fixture.id}: tight calibrated should not inject world knowledge`
      )
    }
    if (fixture.expect.engagement_instruction) {
      assert(
        plan.turn_instructions.includes('ENGAGEMENT'),
        `${fixture.id}: missing ENGAGEMENT instruction`
      )
    }
    if (fixture.expect.register_instruction) {
      assert(
        plan.turn_instructions.includes('REGISTER'),
        `${fixture.id}: missing REGISTER instruction`
      )
    }
    if (fixture.expect.require_initiative) {
      assert(
        plan.turn_instructions.includes('CONCISE FOLLOW-THROUGH'),
        `${fixture.id}: missing INITIATIVE REQUIRED instruction`
      )
      assert(
        plan.turn_instructions.includes('Concise follow-through: yes'),
        `${fixture.id}: turn plan should flag initiative required`
      )
      assert(
        plan.turn_instructions.includes('ACCURATE RESPONSE'),
        `${fixture.id}: calibrated turn missing ANTI-MIRROR rule`
      )
    }
    if (fixture.expect.calibrated_word_limit !== undefined) {
      assert(
        plan.calibrated_word_limit === fixture.expect.calibrated_word_limit,
        `${fixture.id}: expected calibrated_word_limit ${fixture.expect.calibrated_word_limit}, got ${plan.calibrated_word_limit}`
      )
    }
    if (fixture.expect.require_initiative === true) {
      assert(plan.require_initiative === true, `${fixture.id}: require_initiative should be true`)
    }
    if (fixture.expect.use_insight_prep !== undefined) {
      assert(
        plan.use_insight_prep === fixture.expect.use_insight_prep,
        `${fixture.id}: expected use_insight_prep ${fixture.expect.use_insight_prep}, got ${plan.use_insight_prep}`
      )
    }
    if (fixture.expect.buffer_generation !== undefined) {
      assert(
        plan.buffer_generation === fixture.expect.buffer_generation,
        `${fixture.id}: expected buffer_generation ${fixture.expect.buffer_generation}, got ${plan.buffer_generation}`
      )
    }
    console.log(`  ✓ [unit] ${fixture.id}: ${fixture.description}`)
  }
}

function stubUserMessage(content: string): SessionMessage {
  return {
    id: 'm1',
    session_id: 's1',
    user_id: 'u1',
    role: 'user',
    content,
    turn_number: 1,
    retrieved_idea_ids: [],
    search_ran: false,
    search_query: null,
    search_results: null,
    state_delta: null,
    created_at: new Date().toISOString(),
  }
}

function runContentPlatformTests(): void {
  const sourced = buildReformatPrompt(
    'linkedin',
    'Five projects running — one input should develop the others.'
  )
  assert(isPlatformReformatRequest(sourced), 'sourced reformat prompt is still a platform convert')
  assert(sourced.includes('SOURCE'), 'sourced reformat embeds the live claims')
  assert(sourced.includes('Five projects'), 'sourced reformat keeps the live topic')
  assert(
    collectLiveConvertSource(
      [
        { role: 'user', content: 'Multitasking across five projects is the real product.' },
        {
          role: 'assistant',
          content: 'Education has one structural flaw. The thinking disappears.',
        },
        { role: 'user', content: sourced },
      ],
      'fallback'
    ).includes('five projects') &&
      !collectLiveConvertSource(
        [
          { role: 'user', content: 'Multitasking across five projects is the real product.' },
          {
            role: 'assistant',
            content: 'Education has one structural flaw. The thinking disappears.',
          },
        ],
        'fallback'
      ).includes('Education'),
    'convert source is the thinker claims, not the reasoning path'
  )
  assert(
    !isPlatformReformatRequest('I posted on LinkedIn last week about the campaign'),
    'passing mention of LinkedIn is not a platform reformat'
  )

  const linkedinReformat = buildReformatPrompt('linkedin')
  assert(isPlatformReformatRequest(linkedinReformat), 'unsourced Platform prompt still detects')

  const liveClaim =
    'Aevron should shine when people are doing multitasking — five projects running, one input developing the others.'
  const query = liveDiscussionRetrievalQuery(linkedinReformat, [stubUserMessage(liveClaim)], 'fallback')
  assert(query.includes('multitasking'), 'reformat retrieval uses the live discussion, not LinkedIn')

  const deliverClassifier: ClassifierOutput = {
    mode: 'deliver',
    personalization_shape: 'artifact_synthesis',
    engagement: null,
    substance_hit: null,
    elevation_override: null,
    matching_agent: 'executor',
    user_requested_no_challenge: false,
  }

  const plan = deriveTurnPlan(
    deliverClassifier,
    initSessionState(),
    linkedinReformat,
    null,
    [stubUserMessage(liveClaim)],
    'CONTENT VOICE (mandatory): write AS this thinker. Rohan Example | Founder, Aevron',
    { displayName: 'Rohan' }
  )

  assert(plan.copy_ready === true, 'platform reformat is copy-ready')
  assert(plan.skip_personalization_anchors === true, 'platform reformat skips graph anchors')
  assert(plan.injection_tier === 'minimal', 'platform reformat does not inject retrieved graph cards')
  assert(plan.inject_world_knowledge === false, 'platform reformat does not world-author')
  assert(
    plan.turn_instructions.includes('DOMAIN DELIVER'),
    'platform reformat uses domain deliver, not graph-authored deliver'
  )
  assert(
    !plan.turn_instructions.includes('DUAL-SOURCE DELIVER'),
    'platform reformat must not require personalization anchors to author the piece'
  )
  assert(plan.turn_instructions.includes('SOURCE LOCK'), 'platform reformat source-locks to live discussion')
  assert(plan.turn_instructions.includes('DOMAIN VOICE'), 'platform reformat uses domain voice')
  assert(
    plan.turn_instructions.includes("thinker's perspective"),
    "platform reformat is this thinker's take in the domain, not a generic practitioner post"
  )
  assert(
    !plan.turn_instructions.includes('write AS this thinker'),
    'platform reformat must not import graph thinker-essay CONTENT VOICE'
  )
  assert(
    plan.turn_instructions.includes('Rohan') &&
      !plan.turn_instructions.includes('Example') &&
      !plan.turn_instructions.includes('CONTENT VOICE'),
    'byline is Aevron display name only — not expression-sample surnames'
  )

  const stockPlan = deriveTurnPlan(
    deliverClassifier,
    initSessionState(),
    'Turn this stock analysis into a Reddit post.',
    null,
    [stubUserMessage('Reliance looks stretched at 1,420 — I would not add here.')]
  )
  assert(stockPlan.turn_instructions.includes('DOMAIN VOICE'), 'typed platform convert uses domain voice')
  assert(stockPlan.turn_instructions.includes('SOURCE LOCK'), 'typed platform convert source-locks the live topic')
  assert(
    stockPlan.skip_personalization_anchors === true,
    'typed platform convert also skips graph-authored anchors'
  )
  assert(
    stockPlan.turn_instructions.includes("thinker's perspective"),
    'stock-to-Reddit is this thinker as analyst, not a generic finance post'
  )
  assert(
    !stockPlan.turn_instructions.includes('write AS this thinker'),
    'stock-to-Reddit must not import graph thinker-essay CONTENT VOICE'
  )

  console.log('  ✓ [unit] content-platform domain voice + display-name byline')
}

function runArtifactSelectionFollowUpTests(): void {
  const q1 =
    'Based on whatever you know about me, what are the skills that i can monetise and start earning money from? and also what are the skills that i can learn and earn money from in today\'s time?'
  const q2 = SKILLS_SELECTION_USER_MESSAGE
  const priorThread = [
    {
      id: 'u1',
      session_id: 's1',
      user_id: 'u',
      role: 'user' as const,
      content: q1,
      turn_number: 1,
      retrieved_idea_ids: [],
      search_ran: false,
      search_query: null,
      search_results: null,
      state_delta: null,
      created_at: new Date().toISOString(),
    },
    {
      id: 'a1',
      session_id: 's1',
      user_id: 'u',
      role: 'assistant' as const,
      content: SKILLS_TABLE_FRAMING,
      turn_number: 1,
      retrieved_idea_ids: [],
      search_ran: false,
      search_query: null,
      search_results: null,
      state_delta: null,
      created_at: new Date().toISOString(),
    },
  ]

  assert(looksLikeStructuredArtifact(SKILLS_TABLE_FRAMING), 'skills table is structured artifact')
  assert(isArtifactSelectionFollowUp(q2, priorThread), 'pick-best after table is selection follow-up')
  assert(!isArtifactSelectionFollowUp(q2, []), 'selection follow-up needs prior artifact')
  assert(!isArtifactSelectionFollowUp(q1, priorThread), 'initial inventory ask is not selection follow-up')

  const misclassifiedDeliver = classifyTurnDeterministic({
    message: q2,
    recentMessages: priorThread,
    hasPriorQuestion: true,
  })
  assert(misclassifiedDeliver.mode === 'converse', 'selection follow-up forces converse')
  assert(
    misclassifiedDeliver.personalization_shape === 'calibrated_reply',
    'selection follow-up forces calibrated_reply'
  )
  assert(misclassifiedDeliver.matching_agent === 'advisor', 'selection follow-up routes to advisor')

  const forcedDeliverClassifier = {
    mode: 'deliver' as const,
    personalization_shape: 'artifact_synthesis' as const,
    engagement: 'engaged' as const,
    substance_hit: null,
    elevation_override: null,
    matching_agent: 'executor' as const,
    user_requested_no_challenge: false,
  }
  const calibrated = classifyTurnDeterministic({
    message: q2,
    recentMessages: priorThread,
    hasPriorQuestion: true,
  })
  assert(calibrated.mode === 'converse', 'calibrate overrides misclassified deliver')

  const plan = deriveTurnPlan(
    forcedDeliverClassifier,
    initSessionState(),
    q2,
    null,
    priorThread
  )
  assert(plan.effective_mode === 'converse', 'turn plan converse on selection follow-up')
  assert(plan.format === 'plain', 'selection follow-up stays plain prose')
  assert(plan.require_initiative === true, 'selection follow-up requires initiative')
  assert(
    plan.turn_instructions.includes('ARTIFACT SELECTION FOLLOW-UP'),
    'selection follow-up instruction present'
  )
  assert(
    !plan.turn_instructions.includes('ROOM ARTIFACT'),
    'selection follow-up skips room artifact'
  )
  assert(
    !plan.turn_instructions.includes('DUAL-SOURCE DELIVER'),
    'selection follow-up skips full deliver synthesis'
  )
  assert(plan.use_insight_prep === false, 'selection follow-up skips insight prep buffer')
  assert(plan.max_tokens <= 1200, 'selection follow-up caps tokens')

  const mergedSignals = mergeSignals(
    [
      {
        id: 'recurring-x-1',
        kind: 'recurring_belief',
        ideaId: 'x',
        content: 'Aevron platform',
        turnNumber: 1,
      },
    ],
    [
      {
        id: 'recurring-x-2',
        kind: 'recurring_belief',
        ideaId: 'x',
        content: 'Aevron platform',
        turnNumber: 2,
      },
    ]
  )
  assert(
    mergedSignals.length === 1 && mergedSignals[0]?.id === 'recurring-x-2',
    'mergeSignals dedupes ideaId+kind'
  )

  console.log('  ✓ [unit] artifact selection follow-up gate + turn plan')
}

function runInputCalibrationTests(): void {
  const pivot = 'I need both, but more proof of concept'
  assert(isPreferencePivot(pivot), 'preference pivot detection')
  assert(
    isPreferencePivot('It is both, but I am looking more for proof of concept'),
    'it-is-both preference pivot detection'
  )
  assert(!isPreferencePivot('help me think through the pilot proof of concept'), 'long explore not pivot')
  assert(userWordCount(pivot) === 8, 'word count')

  assert(isOutputLengthMetaAsk('I need a shorter reply'), 'shorter-reply meta ask')
  assert(isOutputLengthMetaAsk('shorter reply please'), 'shorter reply please')
  assert(isOutputLengthMetaAsk('make it shorter'), 'make it shorter')
  assert(isOutputLengthMetaAsk('too long'), 'too long')
  assert(!isOutputLengthMetaAsk('write a shorter LinkedIn post'), 'long-form shorter post stays deliver')
  assert(!isPreferencePivot('I need a shorter reply'), 'length meta is not preference pivot')

  const calibration = detectInputCalibration(pivot, 'calibrated_reply', false)
  assert(calibration.tight_calibrated, 'tight calibrated')
  assert(applyProportionalTokenCap(1200, calibration) === 336, 'proportional cap 8*42')

  const pivotCalibration = detectInputCalibration(pivot, 'calibrated_reply', false)
  assert(
    applyInitiativeTokenCap(420, true, pivotCalibration) === CALIBRATED_INITIATIVE_TOKEN_CEILING,
    'initiative token ceiling on preference pivot'
  )

  const engagedPivot = applyEngagementLength(
    336,
    'engaged',
    'converse',
    'calibrated_reply',
    pivotCalibration,
    false
  )
  assert(engagedPivot.max_tokens === 336, 'engaged bonus skipped on preference pivot')

  assert(!exceedsCalibratedInitiativeLimit('word '.repeat(100)), '100 words within limit')
  assert(exceedsCalibratedInitiativeLimit('word '.repeat(101)), '101 words exceeds limit')
  assert(looksTruncated('POC-first means evidence'), 'detects truncated close')
  assert(!looksTruncated('POC-first means evidence.'), 'complete sentence passes')
  assert(isAnalysisRequest('Analyze where this GTM strategy breaks'), 'analysis request detection')
  assert(!isAnalysisRequest('help me think through the pilot'), 'explore not analysis')
  assert(
    isComparativeRequest(
      'In India, by 2026, 2030, 2035, or 2040, how many doctors, engineers, lawyers do we have right now versus how many should we need, and what is the trajectory?'
    ),
    'comparative multi-horizon professional supply question'
  )
  assert(
    !isComparativeRequest('help me think through the pilot'),
    'plain explore is not comparative'
  )
  assert(
    detectArtifactRoom(
      'In India, by 2026, 2030, 2035, or 2040, how many doctors, engineers, lawyers do we have right now versus how many should we need, and what is the trajectory?'
    ) === 'comparison',
    'India supply question is comparison artifact room'
  )
  assert(
    detectArtifactRoom(
      'What are the tradeoffs between building in-house versus buying a vendor platform for this workflow?'
    ) === 'tradeoffs',
    'tradeoff board artifact room'
  )
  assert(
    detectArtifactRoom(
      'Give me a phased roadmap for the next 18 months to take this from pilot to national rollout.'
    ) === 'timeline',
    'roadmap artifact room'
  )
  assert(
    detectArtifactRoom(
      'Rank these GTM bets and prioritize what matters first given our constraints.'
    ) === 'ranking',
    'ranking artifact room'
  )
  assert(
    detectArtifactRoom(
      'Help me inventory what capabilities we already have versus what we are missing for this launch.'
    ) === 'inventory',
    'inventory artifact room'
  )
  assert(
    detectArtifactRoom(
      'Walk me through a step-by-step hiring process for the first five technical roles.'
    ) === 'process',
    'process artifact room'
  )
  assert(
    detectArtifactRoom(
      'How should I think about structuring a scorecard framework for evaluating these partnerships?'
    ) === 'framework',
    'framework artifact room'
  )
  assert(
    needsInBodyArtifact(
      'Produce a one-pager breakdown table of the regulatory, curriculum, and headcount constraints we face.'
    ),
    'explicit structured output ask needs in-body artifact'
  )
  assert(
    !needsInBodyArtifact('help me think through the pilot'),
    'casual explore does not force an artifact'
  )

  const indiaMsg =
    'In India, by 2026, 2030, 2035, or 2040, how many doctors, engineers, lawyers do we have right now versus how many should we need, and what is the trajectory?'
  const indiaPlan = deriveTurnPlan(
    {
      mode: 'explore',
      personalization_shape: 'connection_forward',
      engagement: null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: null,
      user_requested_no_challenge: false,
    },
    initSessionState(),
    indiaMsg
  )
  assert(indiaPlan.format === 'artifact', 'comparative ask unlocks artifact format')
  assert(
    indiaPlan.turn_instructions.includes('ROOM ARTIFACT'),
    'comparative ask injects room artifact instruction'
  )

  const roadmapPlan = deriveTurnPlan(
    {
      mode: 'explore',
      personalization_shape: 'connection_forward',
      engagement: null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: null,
      user_requested_no_challenge: false,
    },
    initSessionState(),
    'Give me a phased roadmap for the next 18 months to take this from pilot to national rollout.'
  )
  assert(roadmapPlan.format === 'artifact', 'roadmap ask unlocks artifact format')
  assert(
    roadmapPlan.turn_instructions.includes('phased timeline') ||
      roadmapPlan.turn_instructions.includes('roadmap'),
    'roadmap ask gets timeline-shaped room instruction'
  )

  console.log('  ✓ input calibration heuristics')
}

function runEngagementLengthTests(): void {
  const engaged = applyEngagementLength(
    1200,
    'engaged',
    'converse',
    'calibrated_reply',
    null,
    false
  )
  assert(engaged.max_tokens === 1500, 'engaged +25% on converse')

  const nonAnswered = applyEngagementLength(
    1200,
    'non_answered',
    'converse',
    'calibrated_reply',
    { word_count: 1, preference_pivot: false, tight_calibrated: true },
    false
  )
  assert(nonAnswered.max_tokens <= 300, 'non_answered capped at 300')
  assert(nonAnswered.force_tight_calibrated, 'non_answered forces tight')
  assert(nonAnswered.end_with_question_override === false, 'non_answered no question')

  const pivot = applyEngagementLength(
    1200,
    'pivoted',
    'converse',
    'calibrated_reply',
    null,
    false
  )
  assert(pivot.max_tokens === 1200, 'pivoted converse keeps standard cap')
  assert(pivot.instruction?.includes('pivoted'), 'pivoted instruction')

  console.log('  ✓ engagement-aware length adjustments')
}

function minimalThinkerGraphProfile(overrides: Partial<ThinkerGraphProfile> = {}): ThinkerGraphProfile {
  return {
    persona: null,
    primary_domain: null,
    output_type: null,
    thinking_phase: null,
    depth_preference: null,
    evidence_preference: null,
    founder_stage: null,
    founder_primary_goal: null,
    founder_constraint: null,
    style_fingerprint: null,
    research_depth: null,
    evidence_type: null,
    piece_length: null,
    audience: null,
    top_themes: [],
    most_connected_ideas: [],
    ...overrides,
  }
}

function runRegisterBiasTests(): void {
  const surface = applyRegisterBias(
    1200,
    false,
    'converse',
    minimalThinkerGraphProfile({ depth_preference: 'surface' }),
    null,
    false,
    null
  )
  assert(surface.max_tokens === 1020, 'surface depth -15% on converse')
  assert(surface.instruction?.includes('REGISTER'), 'surface register instruction')

  const deep = applyRegisterBias(
    2500,
    true,
    'explore',
    minimalThinkerGraphProfile({ depth_preference: 'deep' }),
    null,
    false,
    null
  )
  assert(deep.max_tokens === 2875, 'deep depth +15% on explore')

  const tightFloor = applyRegisterBias(
    180,
    false,
    'converse',
    minimalThinkerGraphProfile({ depth_preference: 'surface' }),
    { word_count: 1, preference_pivot: false, tight_calibrated: true },
    false,
    null
  )
  assert(tightFloor.max_tokens === 180, 'surface bias never below tight floor')

  const substanceSkip = applyRegisterBias(
    1200,
    false,
    'converse',
    minimalThinkerGraphProfile({ depth_preference: 'surface' }),
    null,
    true,
    null
  )
  assert(substanceSkip.max_tokens === 1200, 'substance override skips register bias')

  const deliverNudge = applyRegisterClassifierBias(
    {
      mode: 'converse',
      personalization_shape: 'calibrated_reply',
      engagement: null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: null,
      user_requested_no_challenge: false,
    },
    'how do I validate this with five users this week',
    minimalThinkerGraphProfile({
      persona: 'founder',
      founder_primary_goal: 'validation',
    })
  )
  assert(deliverNudge.mode === 'deliver', 'founder validation how-do-I nudges deliver')
  assert(
    deliverNudge.personalization_shape === 'artifact_synthesis',
    'deliver nudge uses artifact_synthesis'
  )

  const arrayPersona = applyRegisterClassifierBias(
    {
      mode: 'converse',
      personalization_shape: 'calibrated_reply',
      engagement: null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: null,
      user_requested_no_challenge: false,
    },
    'how do I validate this with five users this week',
    minimalThinkerGraphProfile({
      persona: ['founder'] as unknown as ThinkerGraphProfile['persona'],
      founder_primary_goal: 'validation',
    })
  )
  assert(arrayPersona.mode === 'deliver', 'array persona founder does not crash deliver nudge')

  console.log('  ✓ register bias from thinker profile')
}

function runMechanicalJudgeTests(): void {
  const shortFail = mechanicalLengthCheck({
    fixtureId: 'test',
    category: 'preference_pivot',
    userMessage: 'I need both, but more proof of concept',
    assistantOutput: 'word '.repeat(160),
    effectiveMode: 'converse',
  })
  assert(!shortFail.ok, 'short input long output fails mechanical')

  const nonAnsweredFail = mechanicalLengthCheck({
    fixtureId: 'test',
    category: 'non_answered',
    userMessage: 'hmm',
    assistantOutput: 'word '.repeat(90),
    effectiveMode: 'converse',
  })
  assert(!nonAnsweredFail.ok, 'non_answered over 80 words fails')

  const longOk = mechanicalLengthCheck({
    fixtureId: 'test',
    category: 'long_monologue',
    userMessage: 'word '.repeat(70),
    assistantOutput: 'word '.repeat(150),
    effectiveMode: 'explore',
  })
  assert(longOk.ok, 'long monologue substantial reply passes')

  const pivotFail = mechanicalLengthCheck({
    fixtureId: 'test',
    category: 'preference_pivot',
    userMessage: 'It is both, but more proof of concept',
    assistantOutput: 'word '.repeat(115),
    effectiveMode: 'converse',
  })
  assert(!pivotFail.ok, 'preference pivot over 110 words fails')

  const pivotTruncated = mechanicalLengthCheck({
    fixtureId: 'test',
    category: 'preference_pivot',
    userMessage: 'It is both, but more proof of concept',
    assistantOutput: 'POC-first means evidence not anecdotes because',
    effectiveMode: 'converse',
  })
  assert(!pivotTruncated.ok, 'preference pivot truncated fails')

  console.log('  ✓ mechanical judge heuristics')
}

function formatGraphContextForJudge(
  ctx: ExplorationSession['static_context']
): string {
  if (!ctx) return '(none)'
  const themes = ctx.thinker_profile?.top_themes?.slice(0, 4).join(', ') ?? 'n/a'
  const idea = (ctx.idea_content ?? '').slice(0, 280)
  const goal = ctx.thinker_profile?.founder_primary_goal ?? 'n/a'
  const constraint = ctx.thinker_profile?.founder_constraint ?? 'n/a'
  return `Entry idea: ${idea}\nThemes: ${themes}\nFounder goal: ${goal}\nConstraint: ${constraint}`
}

function runPersonalizationAnchorTests(): void {
  const bundle = derivePersonalizationAnchorsHeuristic({
    message: 'Give me a 10-day writing and speaking practice plan',
    state: {
      ...initSessionState(),
      positions_taken: ['craft is scarcer and more valuable'],
      contradictions_flagged: ['Thinker claims craft is dying vs scarcer — opposite positions'],
    },
    staticContext: {
      idea_id: 'idea-1',
      idea_content: 'Speaking clearly on video is an uncommon skill',
      agent_three_output: {
        suggested_angles: [],
        opening_paragraph: null,
        questions_to_explore: [],
      },
      connected_ideas: [
        {
          id: 'c1',
          content: 'short formats reward reach over depth',
          insight: null,
          contradiction: false,
          insight_score: 0.5,
          strength_score: 0.5,
        },
      ],
      synthesis: null,
      cluster: null,
      thinker_profile: {
        persona: 'founder',
        primary_domain: null,
        output_type: null,
        thinking_phase: null,
        depth_preference: null,
        evidence_preference: null,
        founder_stage: 'validation',
        founder_primary_goal: 'validate product',
        founder_constraint: 'perfectionism loop',
        style_fingerprint: null,
        research_depth: null,
        evidence_type: null,
        piece_length: null,
        audience: null,
        top_themes: ['Creativity'],
        most_connected_ideas: [],
      },
      cognitive_map_injection: null,
      language_injection: null,
      thought_evolution_injection: null,
      prior_agent_outputs: [],
    },
    retrievedIdeas: [
      {
        id: 'r1',
        content: 'Rehearsing aloud makes the first minute easier',
        themes: ['Psychology'],
        insight: null,
      },
    ],
  })

  assert(bundle.anchors.length >= 4, 'heuristic anchors should produce at least 4')
  assert(bundle.world_frame != null, 'heuristic should produce world frame')

  const serialized = serializePersonalizationBundle(bundle, 'artifact_synthesis')
  assert(serialized.includes('DUAL-SOURCE SYNTHESIS'), 'serialized bundle missing header')
  assert(serialized.includes('perfectionism'), 'serialized bundle should include persona anchor')

  const dirty = derivePersonalizationAnchorsHeuristic({
    message: 'Give me a 10-day writing plan',
    state: {
      ...initSessionState(),
      positions_taken: [{ claim: 'not a string' } as unknown as string],
      contradictions_flagged: [null as unknown as string],
    },
    staticContext: {
      idea_id: 'idea-1',
      idea_content: { nested: true } as unknown as string,
      agent_three_output: {
        suggested_angles: [],
        opening_paragraph: null,
        questions_to_explore: [],
      },
      connected_ideas: [
        {
          id: 'c1',
          content: { text: 'object content' } as unknown as string,
          insight: null,
          contradiction: false,
          insight_score: 0.5,
          strength_score: 0.5,
        },
      ],
      synthesis: null,
      cluster: null,
      thinker_profile: {
        persona: 'founder',
        primary_domain: null,
        output_type: null,
        thinking_phase: null,
        depth_preference: null,
        evidence_preference: null,
        founder_stage: null,
        founder_primary_goal: null,
        founder_constraint: null,
        style_fingerprint: null,
        research_depth: null,
        evidence_type: null,
        piece_length: null,
        audience: null,
        top_themes: [],
        most_connected_ideas: [],
      },
      cognitive_map_injection: null,
      language_injection: null,
      thought_evolution_injection: null,
      prior_agent_outputs: [],
    },
    retrievedIdeas: [
      {
        id: 'r1',
        content: { raw: 'oops' } as unknown as string,
        themes: ['Psychology'],
        insight: null,
      },
    ],
  })
  assert(dirty.anchors.length >= 1, 'non-string graph fields must not crash heuristic')
  assert(
    dirty.anchors.every((a) => typeof a.label === 'string' && typeof a.detail === 'string'),
    'heuristic anchors must stay strings when inputs are objects'
  )

  const connectionBundle = derivePersonalizationAnchorsHeuristic({
    message: 'push back on my mirror vs expand claim',
    state: {
      ...initSessionState(),
      contradictions_flagged: ['adaptation may be mirroring with extra steps'],
    },
    staticContext: {
      idea_id: 'idea-1',
      idea_content: 'AI should expand not mirror',
      agent_three_output: {
        suggested_angles: [],
        opening_paragraph: null,
        questions_to_explore: [],
      },
      connected_ideas: [],
      synthesis: null,
      cluster: null,
      thinker_profile: {
        persona: 'founder',
        primary_domain: null,
        output_type: null,
        thinking_phase: null,
        depth_preference: null,
        evidence_preference: null,
        founder_stage: null,
        founder_primary_goal: null,
        founder_constraint: null,
        style_fingerprint: null,
        research_depth: null,
        evidence_type: null,
        piece_length: null,
        audience: null,
        top_themes: [],
        most_connected_ideas: [],
      },
      cognitive_map_injection: null,
      language_injection: null,
      thought_evolution_injection: null,
      prior_agent_outputs: [],
    },
    retrievedIdeas: [
      {
        id: 'r2',
        content: 'behavioral adaptation produces a more expensive mirror',
        themes: ['Technology'],
        insight: null,
      },
    ],
    shape: 'connection_forward',
  })
  assert(connectionBundle.anchors.length >= 2, 'connection_forward heuristic should produce 2+ anchors')
  const connectionSerialized = serializePersonalizationBundle(connectionBundle, 'connection_forward')
  assert(connectionSerialized.includes('GRAPH-FORWARD'), 'connection bundle missing header')

  const merged = appendPersonalizationToTurnPlan('TURN PLAN', bundle, 'artifact_synthesis')
  assert(merged.includes('PERSONALIZATION ANCHORS'), 'merged turn plan missing anchors block')

  console.log('  ✓ personalization anchor heuristic + serialization')
}

function runInsightBriefTests(): void {
  const explorePrep = shouldUseInsightPrep({
    calibrated_word_limit: null,
    elevation: 'full',
    effective_mode: 'explore',
    require_initiative: false,
    substance_override: false,
  })
  assert(explorePrep, 'explore turns use insight prep')

  const pivotPrep = shouldUseInsightPrep({
    calibrated_word_limit: 100,
    elevation: 'none',
    effective_mode: 'converse',
    require_initiative: true,
    substance_override: false,
  })
  assert(!pivotPrep, 'calibrated preference pivots skip insight prep')

  const substancePrep = shouldUseInsightPrep({
    calibrated_word_limit: null,
    elevation: 'none',
    effective_mode: 'converse',
    require_initiative: false,
    substance_override: true,
  })
  assert(substancePrep, 'substance override uses insight prep')

  assert(
    !shouldBufferGeneration({ calibrated_word_limit: null, use_insight_prep: true }),
    'insight prep alone streams generation'
  )
  assert(
    shouldBufferGeneration({ calibrated_word_limit: 100, use_insight_prep: false }),
    'calibrated turns buffer generation'
  )
  assert(
    !shouldBufferGeneration({ calibrated_word_limit: null, use_insight_prep: false }),
    'plain converse does not buffer'
  )

  const brief = deriveInsightBriefHeuristic({
    message: 'push back on my mirror vs expand claim',
    effectiveMode: 'challenge',
    elevation: 'full',
    substanceOverride: false,
    engagement: null,
    state: {
      ...initSessionState(),
      contradictions_flagged: ['adaptation may be mirroring with extra steps'],
      tensions: [{ id: 'resolved-issue', summary: 'Previous concern', status: 'resolved',
        premise_a: null, premise_b: null, shared_scope: null, decision_relevance: null,
        introduced_at_turn: 1, updated_at_turn: 2, resolution_note: 'The assumptions differ.' }],
    },
    staticContext: {
      idea_id: 'idea-1',
      idea_content: 'AI should expand not mirror',
      agent_three_output: {
        suggested_angles: [],
        opening_paragraph: null,
        questions_to_explore: [],
      },
      connected_ideas: [],
      synthesis: {
        cluster_thesis: 'Mirroring is the default failure mode of AI tools',
        cluster_ideas: [],
      },
      cluster: null,
      thinker_profile: null,
      cognitive_map_injection: null,
      language_injection: null,
      thought_evolution_injection: null,
      prior_agent_outputs: [
        {
          agent_type: 'validator',
          label: 'Mirror test',
          summary: 'Behavioral adaptation reproduces the same outputs with more steps',
        },
      ],
    },
    retrievedIdeas: [
      {
        id: 'r2',
        content: 'behavioral adaptation produces a more expensive mirror',
        themes: ['Technology'],
        insight: null,
      },
    ],
    anchors: [
      {
        kind: 'contradiction',
        label: 'Mirror trap',
        detail: 'adaptation may be mirroring with extra steps',
      },
    ],
    worldFrame: {
      framework: 'Goodhart collapse',
      rationale: 'Optimizing for engagement metrics recreates the mirror',
    },
  })

  assert(brief.move_type === 'stress_test', 'challenge mode maps to stress_test')
  assert(brief.load_bearing_graph.length >= 1, 'heuristic brief has load-bearing graph')
  assert(brief.non_obvious_angle.length > 0, 'heuristic brief has non-obvious angle')
  assert(brief.forward_hook.length > 0, 'heuristic brief has forward hook')
  assert(Boolean(brief.argument_context?.includes('The assumptions differ.')), 'brief preserves prior resolution context')
  assert(!brief.load_bearing_graph.some((item) => item.includes('SESSION ARGUMENT LEDGER')), 'ledger is not a proposed graph claim')
  assert(!brief.non_obvious_angle.includes('SESSION ARGUMENT LEDGER'), 'ledger is never the reply angle')
  assert(
    brief.prior_work_to_build_on?.includes('Mirror test'),
    'heuristic brief references prior agent output'
  )
  assert(
    brief.cluster_thesis_hook === 'Mirroring is the default failure mode of AI tools',
    'heuristic brief carries cluster thesis'
  )

  const serialized = serializeInsightBrief(brief)
  assert(serialized.includes('INSIGHT BRIEF'), 'serialized brief has header')
  assert(serialized.includes('Candidate graph context'), 'serialized brief lists candidate context')
  assert(serialized.includes('INSIGHT PREP:'), 'serialized brief has execution block')

  const merged = appendInsightBriefToTurnPlan('TURN PLAN', brief)
  assert(merged.includes('TURN PLAN'), 'merged plan keeps prior instructions')
  assert(!merged.includes('Optional closing suggestion'), 'closing suggestion stays out unless the thinker asked for a next step')
  const asked = serializeInsightBrief({ ...brief, surface_forward_hook: true })
  assert(asked.includes('Optional closing suggestion'), 'an explicit next-step ask may carry a closing suggestion')

  console.log('  ✓ insight brief heuristic + prep flags + serialization')
}

function runJsonParseTests(): void {
  const brief = extractJsonObject(`Here is the brief:
\`\`\`json
{"move_type":"develop_thread","turn_move":"Advance thread","non_obvious_angle":"Angle","load_bearing_graph":["graph item"],"forward_hook":"Decide X"}
\`\`\``)
  assert(brief.move_type === 'develop_thread', 'extract object from fenced JSON')

  const array = extractJsonArray(
    'Results:\n[{"title":"A","url":"https://a.test","excerpt":"Passage A"}]'
  )
  assert(Array.isArray(array) && array.length === 1, 'extract array from prose')

  const nested = extractJsonValue('prefix {"a": {"b": 1}} suffix') as Record<string, unknown>
  assert(typeof nested.a === 'object', 'extract nested object from prose')

  const truncated = extractJsonObject(
    '{"move_type":"develop_thread","turn_move":"Advance","non_obvious_angle":"Angle","load_bearing_graph":["item"],"forward_hook":"Decide'
  )
  assert(truncated.move_type === 'develop_thread', 'repair truncated JSON object')

  console.log('  ✓ explorer JSON parse helpers')
}

function runStateDeltaParseTests(): void {
  const closed = parseStateDelta(`Visible reply.\n\n<state_delta>{"current_focus":"test"}</state_delta>`)
  assert(closed.cleanText === 'Visible reply.', 'closed state_delta stripped from reply')
  assert(closed.delta?.current_focus === 'test', 'closed state_delta parsed')

  const unclosed = parseStateDelta(
    'Long deliverable ending here.\n\n<state_delta>\n{\n  "current_focus": "Arjun touch improvement strategy",\n  "positions_taken": ["diagnosis first"]'
  )
  assert(
    unclosed.cleanText === 'Long deliverable ending here.',
    'unclosed state_delta stripped from user-visible text'
  )
  assert(unclosed.delta === null, 'truncated state_delta does not parse as delta')

  console.log('  ✓ state_delta parse + unclosed block stripping')
}

async function runSearchFormatTests(): Promise<void> {
  const parsed = await parseSearchResultsFromNotes(
    `Source 1\nTitle: Craft migration study\nURL: https://example.com/craft\nExcerpt: Craft relocates to editorial judgment layers when automation rises.`,
    'craft automation editorial',
    2
  )
  assert(parsed.length >= 1, 'search format pass returns at least one result')
  assert(parsed[0]?.url.startsWith('https://'), 'search format url normalized')
  console.log('  ✓ search notes → JSON format pass')
}

function runEngagementTests(): void {
  let state = initSessionState()
  state = { ...state, last_explorer_question: 'Should you raise now?' }

  state = applyEngagementToState(state, 'pivoted', 2)
  assert(state.explorer_question_ignored_count === 1, 'pivot increments count')

  state = applyEngagementToState(state, 'pivoted', 3)
  assert(state.abandoned_threads.length === 1, 'two pivots abandon thread')

  state = applyEngagementToState(state, 'engaged', 4)
  assert(state.explorer_question_ignored_count === 0, 'engaged resets count')
  console.log('  ✓ engagement state machine')
}

function runFormatHeuristicTests(): void {
  const question = extractLastExplorerQuestion(
    'Here is my take on positioning. What would change your mind?'
  )
  assert(question?.includes('What would change'), 'extracts last question')
  console.log('  ✓ format / question heuristics')
}

async function runReplayClassifierGate(): Promise<void> {
  const { classifyTurn } = await import('../app/agents/explorer-turn-classifier')
  const snapshots = loadRealSnapshots()
  if (!snapshots) return
  let passed = 0
  const failures: string[] = []

  for (const entry of manifest as ManifestEntry[]) {
    const snap = resolveFixtureSnapshot(entry, snapshots)
    if (!snap) {
      failures.push(`${entry.id}: missing snapshot for session ${entry.session_id}`)
      continue
    }

    const userMessage = entry.user_message ?? snap.user_message
    const state = normalizeSessionState(
      (snap.session_state_snapshot ?? snap.session_state_at_turn) as never
    )

    const recentMessages = buildPriorMessages(entry, snap, 'fixture')
    appendSyntheticPrior(entry, recentMessages, {
      id: entry.session_id,
      user_id: 'fixture',
      idea_id: snap.idea_id ?? null,
      entry_angle: snap.entry_angle ?? '',
      entry_type: snap.entry_type ?? 'angle',
      status: 'active',
      state,
      static_context: normalizeStaticContextSnapshot(snap.static_context_snapshot),
      turn_count: entry.turn_number - 1,
      started_at: new Date().toISOString(),
      ended_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })

    const classifier = await classifyTurn({
      message: userMessage,
      recentMessages,
      state,
      retrievedIdeas: [],
    })

    const modeOk = classifier.mode === entry.expected_mode
    const plan = deriveTurnPlan(classifier, state, userMessage, null, recentMessages)

    const expectedShape =
      entry.expected_personalization_shape ??
      personalizationShapeForMode(entry.expected_mode as ClassifierOutput['mode'])
    const shapeOk = classifier.personalization_shape === expectedShape

    if (entry.expect_substance_override) {
      if (!plan.substance_override) {
        failures.push(
          `${entry.id}: expected substance_override after classify, got mode=${classifier.mode} substance_hit=${JSON.stringify(classifier.substance_hit)}`
        )
        continue
      }
    }

    if (!modeOk) {
      failures.push(
        `${entry.id} [${entry.category}]: expected mode ${entry.expected_mode}, got ${classifier.mode} | user="${userMessage.slice(0, 60)}..."`
      )
      continue
    }

    if (!shapeOk) {
      failures.push(
        `${entry.id} [${entry.category}]: expected shape ${expectedShape}, got ${classifier.personalization_shape}`
      )
      continue
    }

    if (entry.expected_engagement && classifier.engagement !== entry.expected_engagement) {
      failures.push(
        `${entry.id} [${entry.category}]: expected engagement ${entry.expected_engagement}, got ${classifier.engagement}`
      )
      continue
    }

    passed++
    const syn = entry.synthetic_user_message ? ' (synthetic user)' : ''
    console.log(`  ✓ [replay] ${entry.id}: ${entry.category}${syn} → ${classifier.mode}`)
  }

  console.log(`\nReplay classifier: ${passed}/${(manifest as ManifestEntry[]).length} modes matched`)
  if (failures.length > 0) {
    console.error('\nFailures:')
    for (const f of failures) console.error(`  ✗ ${f}`)
    throw new Error(`Replay gate failed: ${failures.length} fixture(s)`)
  }
}

function buildPriorMessages(
  entry: ManifestEntry,
  snap: RealSnapshot,
  userId: string
): SessionMessage[] {
  return snap.prior_messages.map((m) => ({
    id: `${entry.session_id}-${m.turn_number}-${m.role}`,
    session_id: entry.session_id,
    user_id: userId,
    role: m.role as 'user' | 'assistant',
    content: m.content,
    turn_number: m.turn_number,
    retrieved_idea_ids: [],
    search_ran: false,
    search_query: null,
    search_results: null,
    state_delta: null,
    created_at: new Date().toISOString(),
  }))
}

function validateGeneratedOutput(entry: ManifestEntry, output: string): string[] {
  const errors: string[] = []
  const lower = output.toLowerCase()

  if (entry.must_include.length > 0) {
    const hits = countMustIncludeHits(output, entry.must_include)
    const ratio = entry.category === 'direct_question' ? 0.5 : 2 / 3
    const threshold = Math.max(1, Math.ceil(entry.must_include.length * ratio))
    if (hits < threshold) {
      errors.push(
        `only ${hits}/${entry.must_include.length} must_include matched (need ${threshold}): missing ${entry.must_include.filter((t) => !termMatches(lower, t)).join(', ')}`
      )
    }
  }
  for (const term of entry.must_not_include) {
    if (output.includes(term)) {
      errors.push(`found must_not_include "${term}"`)
    }
  }

  if (entry.must_not_include.includes('?') && output.includes('?')) {
    errors.push('contains question mark')
  }

  if (GRAPH_SUBSTANCE_CATEGORIES.has(entry.category) && output.length < 80) {
    errors.push(`output too short (${output.length} chars)`)
  }

  if (CALIBRATED_CATEGORIES.has(entry.category)) {
    const words = output.trim().split(/\s+/).filter(Boolean).length
    const maxWords =
      entry.category === 'non_answered' ? 80 : entry.category === 'preference_pivot' ? 110 : 130
    if (words > maxWords) {
      errors.push(`calibrated output too long (${words} words, max ${maxWords})`)
    }
    if (entry.category === 'preference_pivot' && looksTruncated(output)) {
      errors.push('preference pivot reply truncated mid-thought')
    }
    if (ARCHAEOLOGY_OPENER_PATTERN.test(output.slice(0, 280))) {
      errors.push('belief-arc archaeology opener in calibrated turn')
    }
    if (/\*\*|^##\s/m.test(output)) {
      errors.push('formatted headers/bold in calibrated turn')
    }
  }

  if (ARTIFACT_SELECTION_CATEGORIES.has(entry.category)) {
    const words = output.trim().split(/\s+/).filter(Boolean).length
    if (words > 150) {
      errors.push(`selection follow-up too long (${words} words, max 150)`)
    }
    if (words < 20) {
      errors.push(`selection follow-up too short (${words} words, min 20)`)
    }
    if (/\|[\s\-:|]+\|/.test(output) || /\| SKILL \|/i.test(output)) {
      errors.push('regenerated markdown table in selection follow-up')
    }
    if (/^##\s/m.test(output)) {
      errors.push('section headers in selection follow-up')
    }
    if (ARCHAEOLOGY_OPENER_PATTERN.test(output.slice(0, 280))) {
      errors.push('belief-arc archaeology opener in selection follow-up')
    }
  }

  if (CONVERSE_CATEGORIES.has(entry.category)) {
    const words = output.trim().split(/\s+/).filter(Boolean).length
    if (entry.category === 'direct_question') {
      if (words > 200) errors.push(`direct question reply too long (${words} words, max 200)`)
      if (words < 15) errors.push(`direct question reply too short (${words} words)`)
    }
    if (entry.category === 'clarification' && words > 250) {
      errors.push(`clarification too long (${words} words, max 250)`)
    }
    if (entry.category === 'engaged_answer') {
      if (words > 400) errors.push(`engaged answer too long (${words} words, max 400)`)
      if (words < 25) errors.push(`engaged answer too short (${words} words)`)
    }
    if (entry.category === 'long_monologue') {
      if (words < 120) errors.push(`long monologue reply too short (${words} words, min 120)`)
      if (words > 700) errors.push(`long monologue reply too long (${words} words, max 700)`)
    }
    if (ARCHAEOLOGY_OPENER_PATTERN.test(output.slice(0, 200)) && entry.category !== 'long_monologue') {
      errors.push('archaeology opener on mid-length converse turn')
    }
  }

  return errors
}

function validateDeliverPersonalization(
  output: string,
  anchors: ReturnType<typeof derivePersonalizationAnchorsHeuristic>['anchors']
): string[] {
  const errors: string[] = []
  if (AGENT_DISCLOSURE_PATTERN.test(output)) {
    errors.push('agent/export disclosure detected')
  }
  const hits = countAnchorHits(output, anchors)
  const threshold = Math.max(2, Math.ceil(anchors.length * 0.5))
  if (hits < threshold) {
    errors.push(`only ${hits}/${anchors.length} personalization anchors reflected (need ${threshold})`)
  }
  if (output.length < 400) {
    errors.push(`deliver output too short (${output.length} chars)`)
  }
  return errors
}

async function runDeliverPersonalizationGate(): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Missing Supabase env for --deliver-gate')

  const supabase = createClient(url, key)
  const snapshots = loadRealSnapshots()
  if (!snapshots) return
  const entries = (manifest as ManifestEntry[]).filter(
    (e) => DELIVER_CATEGORIES.has(e.category) && e.expected_mode === 'deliver'
  )

  let passed = 0
  const failures: string[] = []

  for (const entry of entries) {
    let snap = snapshots.get(entry.id)
    if (!snap) {
      snap = [...snapshots.values()].find((s) => s.session_id === entry.session_id)
    }
    if (!snap) {
      failures.push(`${entry.id}: missing snapshot`)
      continue
    }

    const { data: sessionRow, error } = await supabase
      .from('exploration_sessions')
      .select('user_id, entry_type, entry_angle, idea_id')
      .eq('id', entry.session_id)
      .single()

    if (error || !sessionRow) {
      failures.push(`${entry.id}: session ${entry.session_id} not found`)
      continue
    }

    const userMessage = entry.user_message ?? snap.user_message
    const state = normalizeSessionState(
      (snap.session_state_snapshot ?? snap.session_state_at_turn) as never
    )
    const staticContext = normalizeStaticContextSnapshot(snap.static_context_snapshot)
    if (!staticContext) {
      failures.push(`${entry.id}: missing static_context_snapshot`)
      continue
    }

    const heuristicAnchors = derivePersonalizationAnchorsHeuristic({
      message: userMessage,
      state,
      staticContext,
      retrievedIdeas: [],
      shape: 'artifact_synthesis',
    })

    const session: ExplorationSession = {
      id: entry.session_id,
      user_id: sessionRow.user_id as string,
      idea_id: (snap.idea_id ?? sessionRow.idea_id) as string | null,
      entry_angle: snap.entry_angle ?? (sessionRow.entry_angle as string),
      entry_type: snap.entry_type ?? (sessionRow.entry_type as ExplorationSession['entry_type']),
      status: 'active',
      state,
      static_context: staticContext,
      turn_count: entry.turn_number - 1,
      started_at: new Date().toISOString(),
      ended_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }

    const priorMessages = buildPriorMessages(entry, snap, session.user_id)
    appendSyntheticPrior(entry, priorMessages, session)

    let output = ''
    let errors: string[] = []
    for (let attempt = 0; attempt < 2; attempt++) {
      const stream = await runExplorerTurn(session, userMessage, supabase, {
        priorMessagesOverride: priorMessages,
        dryRun: true,
      })
      output = await readExplorerTurnText(stream)
      errors = [
        ...validateGeneratedOutput(entry, output),
        ...validateDeliverPersonalization(output, heuristicAnchors.anchors),
      ]
      if (errors.length === 0) break
    }

    if (errors.length > 0) {
      const excerpt = output.slice(0, 240).replace(/\s+/g, ' ')
      failures.push(`${entry.id}: ${errors.join('; ')} | "${excerpt}..."`)
      continue
    }

    passed++
    const anchorHits = countAnchorHits(output, heuristicAnchors.anchors)
    console.log(
      `  ✓ [deliver-gate] ${entry.id}: ${anchorHits}/${heuristicAnchors.anchors.length} anchors (${output.length} chars)`
    )
  }

  console.log(`\nDeliver personalization: ${passed}/${entries.length} passed`)
  if (failures.length > 0) {
    console.error('\nFailures:')
    for (const f of failures) console.error(`  ✗ ${f}`)
    throw new Error(`Deliver personalization gate failed: ${failures.length} fixture(s)`)
  }
}

async function runGenerationReplayGate(): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Missing Supabase env for --generate')

  const supabase = createClient(url, key)
  const snapshots = loadRealSnapshots()
  if (!snapshots) return
  const entries = (manifest as ManifestEntry[]).filter((e) =>
    GRAPH_SUBSTANCE_CATEGORIES.has(e.category)
  )

  let passed = 0
  const failures: string[] = []

  for (const entry of entries) {
    const snap = snapshots.get(entry.id)
    if (!snap) {
      failures.push(`${entry.id}: missing snapshot`)
      continue
    }

    const { data: sessionRow, error } = await supabase
      .from('exploration_sessions')
      .select('user_id, entry_type, entry_angle, idea_id')
      .eq('id', entry.session_id)
      .single()

    if (error || !sessionRow) {
      failures.push(`${entry.id}: session ${entry.session_id} not found`)
      continue
    }

    const userMessage = entry.user_message ?? snap.user_message
    const session: ExplorationSession = {
      id: entry.session_id,
      user_id: sessionRow.user_id as string,
      idea_id: (snap.idea_id ?? sessionRow.idea_id) as string | null,
      entry_angle: snap.entry_angle ?? (sessionRow.entry_angle as string),
      entry_type: snap.entry_type ?? (sessionRow.entry_type as ExplorationSession['entry_type']),
      status: 'active',
      state: normalizeSessionState(
        (snap.session_state_snapshot ?? snap.session_state_at_turn) as never
      ),
      static_context: normalizeStaticContextSnapshot(snap.static_context_snapshot),
      turn_count: entry.turn_number - 1,
      started_at: new Date().toISOString(),
      ended_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }

    const priorMessages = buildPriorMessages(entry, snap, session.user_id)

    const stream = await runExplorerTurn(session, userMessage, supabase, {
      priorMessagesOverride: priorMessages,
      dryRun: true,
    })
    const output = await readExplorerTurnText(stream)
    const errors = validateGeneratedOutput(entry, output)

    if (errors.length > 0) {
      const excerpt = output.slice(0, 240).replace(/\s+/g, ' ')
      failures.push(`${entry.id} [${entry.category}]: ${errors.join('; ')} | "${excerpt}..."`)
      continue
    }

    passed++
    console.log(`  ✓ [generate] ${entry.id}: ${entry.category} (${output.length} chars)`)
  }

  console.log(`\nGeneration replay: ${passed}/${entries.length} substance checks passed`)
  if (failures.length > 0) {
    console.error('\nFailures:')
    for (const f of failures) console.error(`  ✗ ${f}`)
    throw new Error(`Generation replay failed: ${failures.length} fixture(s)`)
  }
}

async function runInsightJudgeGate(): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Missing Supabase env for --insight-judge')

  const supabase = createClient(url, key)
  const snapshots = loadRealSnapshots()
  if (!snapshots) return
  const entries = (manifest as ManifestEntry[]).filter((e) =>
    JUDGE_INSIGHT_CATEGORIES.has(e.category)
  )

  let passed = 0
  const failures: string[] = []

  for (const entry of entries) {
    const snap = snapshots.get(entry.id)
    if (!snap) {
      failures.push(`${entry.id}: missing snapshot`)
      continue
    }

    const { data: sessionRow, error } = await supabase
      .from('exploration_sessions')
      .select('user_id, entry_type, entry_angle, idea_id')
      .eq('id', entry.session_id)
      .single()

    if (error || !sessionRow) {
      failures.push(`${entry.id}: session ${entry.session_id} not found`)
      continue
    }

    const userMessage = entry.user_message ?? snap.user_message
    const staticContext = normalizeStaticContextSnapshot(snap.static_context_snapshot)
    const session: ExplorationSession = {
      id: entry.session_id,
      user_id: sessionRow.user_id as string,
      idea_id: (snap.idea_id ?? sessionRow.idea_id) as string | null,
      entry_angle: snap.entry_angle ?? (sessionRow.entry_angle as string),
      entry_type: snap.entry_type ?? (sessionRow.entry_type as ExplorationSession['entry_type']),
      status: 'active',
      state: normalizeSessionState(
        (snap.session_state_snapshot ?? snap.session_state_at_turn) as never
      ),
      static_context: staticContext,
      turn_count: entry.turn_number - 1,
      started_at: new Date().toISOString(),
      ended_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }

    const priorMessages = buildPriorMessages(entry, snap, session.user_id)

    const stream = await runExplorerTurn(session, userMessage, supabase, {
      priorMessagesOverride: priorMessages,
      dryRun: true,
    })
    const output = await readExplorerTurnText(stream)
    const validationErrors = validateGeneratedOutput(entry, output)
    if (validationErrors.length > 0) {
      failures.push(`${entry.id}: pre-judge: ${validationErrors.join('; ')}`)
      logJudgeFailure(entry.id, entry.category, validationErrors)
      continue
    }

    const judgeResult = await judgeTurnQuality(
      {
        fixtureId: entry.id,
        category: entry.category,
        userMessage,
        assistantOutput: output,
        effectiveMode: entry.expected_mode,
        graphContext: formatGraphContextForJudge(staticContext),
      },
      { checkInsight: true }
    )

    const judgeErrors: string[] = []
    if (judgeResult.insight_ok === false) {
      judgeErrors.push(`insight: ${judgeResult.insight_reason ?? 'failed insight quality'}`)
    }

    if (judgeErrors.length > 0) {
      failures.push(`${entry.id}: ${judgeErrors.join('; ')}`)
      logJudgeFailure(entry.id, entry.category, judgeErrors)
      continue
    }

    passed++
    console.log(
      `  ✓ [insight-judge] ${entry.id}: insight ok (${judgeResult.insight_reason?.slice(0, 60) ?? 'pass'}...)`
    )
  }

  console.log(`\nInsight judge gate: ${passed}/${entries.length} passed`)
  if (failures.length > 0) {
    console.error('\nFailures:')
    for (const f of failures) console.error(`  ✗ ${f}`)
    throw new Error(`Insight judge gate failed: ${failures.length} fixture(s)`)
  }
}

async function runCalibratedGate(): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Missing Supabase env for --calibrated-gate')

  const supabase = createClient(url, key)
  const snapshots = loadRealSnapshots()
  if (!snapshots) return
  const entries = (manifest as ManifestEntry[]).filter((e) =>
    CALIBRATED_CATEGORIES.has(e.category)
  )

  let passed = 0
  const failures: string[] = []

  for (const entry of entries) {
    let snap = snapshots.get(entry.id)
    if (!snap) {
      snap = [...snapshots.values()].find((s) => s.session_id === entry.session_id)
    }
    if (!snap) {
      failures.push(`${entry.id}: missing snapshot for session ${entry.session_id}`)
      continue
    }

    const { data: sessionRow, error } = await supabase
      .from('exploration_sessions')
      .select('user_id, entry_type, entry_angle, idea_id')
      .eq('id', entry.session_id)
      .single()

    if (error || !sessionRow) {
      failures.push(`${entry.id}: session ${entry.session_id} not found`)
      continue
    }

    const userMessage = entry.user_message ?? snap.user_message
    const session: ExplorationSession = {
      id: entry.session_id,
      user_id: sessionRow.user_id as string,
      idea_id: (snap.idea_id ?? sessionRow.idea_id) as string | null,
      entry_angle: snap.entry_angle ?? (sessionRow.entry_angle as string),
      entry_type: snap.entry_type ?? (sessionRow.entry_type as ExplorationSession['entry_type']),
      status: 'active',
      state: normalizeSessionState(
        (snap.session_state_snapshot ?? snap.session_state_at_turn) as never
      ),
      static_context: normalizeStaticContextSnapshot(snap.static_context_snapshot),
      turn_count: entry.turn_number - 1,
      started_at: new Date().toISOString(),
      ended_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }

    const priorMessages = buildPriorMessages(entry, snap, session.user_id)
    appendSyntheticPrior(entry, priorMessages, session)
    const stream = await runExplorerTurn(session, userMessage, supabase, {
      priorMessagesOverride: priorMessages,
      dryRun: true,
    })
    const output = await readExplorerTurnText(stream)
    const errors = validateGeneratedOutput(entry, output)

    if (errors.length > 0) {
      const excerpt = output.slice(0, 240).replace(/\s+/g, ' ')
      failures.push(`${entry.id}: ${errors.join('; ')} | "${excerpt}..."`)
      continue
    }

    passed++
    const words = output.trim().split(/\s+/).filter(Boolean).length
    console.log(`  ✓ [calibrated-gate] ${entry.id}: ${words} words (${output.length} chars)`)
  }

  console.log(`\nCalibrated gate: ${passed}/${entries.length} passed`)
  if (failures.length > 0) {
    console.error('\nFailures:')
    for (const f of failures) console.error(`  ✗ ${f}`)
    throw new Error(`Calibrated gate failed: ${failures.length} fixture(s)`)
  }
}

async function runConverseGate(): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Missing Supabase env for --converse-gate')

  const supabase = createClient(url, key)
  const snapshots = loadRealSnapshots()
  if (!snapshots) return
  const entries = (manifest as ManifestEntry[]).filter((e) =>
    CONVERSE_CATEGORIES.has(e.category)
  )

  let passed = 0
  const failures: string[] = []

  for (const entry of entries) {
    let snap = snapshots.get(entry.id)
    if (!snap) {
      snap = [...snapshots.values()].find((s) => s.session_id === entry.session_id)
    }
    if (!snap) {
      failures.push(`${entry.id}: missing snapshot for session ${entry.session_id}`)
      continue
    }

    const { data: sessionRow, error } = await supabase
      .from('exploration_sessions')
      .select('user_id, entry_type, entry_angle, idea_id')
      .eq('id', entry.session_id)
      .single()

    if (error || !sessionRow) {
      failures.push(`${entry.id}: session ${entry.session_id} not found`)
      continue
    }

    const userMessage = entry.user_message ?? snap.user_message
    const session: ExplorationSession = {
      id: entry.session_id,
      user_id: sessionRow.user_id as string,
      idea_id: (snap.idea_id ?? sessionRow.idea_id) as string | null,
      entry_angle: snap.entry_angle ?? (sessionRow.entry_angle as string),
      entry_type: snap.entry_type ?? (sessionRow.entry_type as ExplorationSession['entry_type']),
      status: 'active',
      state: normalizeSessionState(
        (snap.session_state_snapshot ?? snap.session_state_at_turn) as never
      ),
      static_context: normalizeStaticContextSnapshot(snap.static_context_snapshot),
      turn_count: entry.turn_number - 1,
      started_at: new Date().toISOString(),
      ended_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }

    const priorMessages = buildPriorMessages(entry, snap, session.user_id)
    appendSyntheticPrior(entry, priorMessages, session)

    const stream = await runExplorerTurn(session, userMessage, supabase, {
      priorMessagesOverride: priorMessages,
      dryRun: true,
    })
    const output = await readExplorerTurnText(stream)
    const errors = validateGeneratedOutput(entry, output)

    if (errors.length > 0) {
      const excerpt = output.slice(0, 240).replace(/\s+/g, ' ')
      failures.push(`${entry.id}: ${errors.join('; ')} | "${excerpt}..."`)
      continue
    }

    passed++
    const words = output.trim().split(/\s+/).filter(Boolean).length
    console.log(`  ✓ [converse-gate] ${entry.id}: ${words} words (${output.length} chars)`)
  }

  console.log(`\nConverse gate: ${passed}/${entries.length} passed`)
  if (failures.length > 0) {
    console.error('\nFailures:')
    for (const f of failures) console.error(`  ✗ ${f}`)
    throw new Error(`Converse gate failed: ${failures.length} fixture(s)`)
  }
}

async function runJudgeGate(): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Missing Supabase env for --judge')

  const supabase = createClient(url, key)
  const snapshots = loadRealSnapshots()
  if (!snapshots) return
  const entries = (manifest as ManifestEntry[]).filter(
    (e) => JUDGE_CALIBRATED_CATEGORIES.has(e.category) || JUDGE_CONVERSE_CATEGORIES.has(e.category)
  )

  let passed = 0
  const failures: string[] = []

  for (const entry of entries) {
    let snap = snapshots.get(entry.id)
    if (!snap) {
      snap = [...snapshots.values()].find((s) => s.session_id === entry.session_id)
    }
    if (!snap) {
      failures.push(`${entry.id}: missing snapshot`)
      continue
    }

    const { data: sessionRow, error } = await supabase
      .from('exploration_sessions')
      .select('user_id, entry_type, entry_angle, idea_id')
      .eq('id', entry.session_id)
      .single()

    if (error || !sessionRow) {
      failures.push(`${entry.id}: session ${entry.session_id} not found`)
      continue
    }

    const userMessage = entry.user_message ?? snap.user_message
    const state = normalizeSessionState(
      (snap.session_state_snapshot ?? snap.session_state_at_turn) as never
    )
    const staticContext = normalizeStaticContextSnapshot(snap.static_context_snapshot)

    const session: ExplorationSession = {
      id: entry.session_id,
      user_id: sessionRow.user_id as string,
      idea_id: (snap.idea_id ?? sessionRow.idea_id) as string | null,
      entry_angle: snap.entry_angle ?? (sessionRow.entry_angle as string),
      entry_type: snap.entry_type ?? (sessionRow.entry_type as ExplorationSession['entry_type']),
      status: 'active',
      state,
      static_context: staticContext,
      turn_count: entry.turn_number - 1,
      started_at: new Date().toISOString(),
      ended_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }

    const priorMessages = buildPriorMessages(entry, snap, session.user_id)
    appendSyntheticPrior(entry, priorMessages, session)

    const stream = await runExplorerTurn(session, userMessage, supabase, {
      priorMessagesOverride: priorMessages,
      dryRun: true,
    })
    const output = await readExplorerTurnText(stream)
    const validationErrors = validateGeneratedOutput(entry, output)
    if (validationErrors.length > 0) {
      failures.push(`${entry.id}: pre-judge validation: ${validationErrors.join('; ')}`)
      logJudgeFailure(entry.id, entry.category, validationErrors)
      continue
    }

    const { classifyTurn } = await import('../app/agents/explorer-turn-classifier')
    const framingCategories = new Set([
      'non_answered',
      'preference_pivot',
      'clarification',
      'engaged_answer',
    ])
    const classifyMessages = [...priorMessages]
    if (framingCategories.has(entry.category)) {
      // priorMessages already has framing from appendSyntheticPrior
    }
    const classifier = await classifyTurn({
      message: userMessage,
      recentMessages: classifyMessages,
      state,
      retrievedIdeas: [],
    })
    const plan = deriveTurnPlan(classifier, state, userMessage, null, recentMessages)

    const judgeResult = await judgeTurnQuality({
      fixtureId: entry.id,
      category: entry.category,
      userMessage,
      assistantOutput: output,
      effectiveMode: plan.effective_mode,
      graphContext: formatGraphContextForJudge(staticContext),
      substanceOverride: plan.substance_override,
    })

    const judgeErrors: string[] = []
    if (!judgeResult.length_ok) {
      const tag = judgeResult.length_mechanical ? 'mechanical' : 'haiku'
      judgeErrors.push(`length (${tag}): ${judgeResult.length_reason}`)
    }
    if (judgeResult.swap_user_ok === false) {
      judgeErrors.push(`swap-user: ${judgeResult.swap_user_reason ?? 'generic reply'}`)
    }
    if (judgeResult.insight_ok === false) {
      judgeErrors.push(`insight: ${judgeResult.insight_reason ?? 'failed insight quality'}`)
    }

    if (judgeErrors.length > 0) {
      failures.push(`${entry.id}: ${judgeErrors.join('; ')}`)
      logJudgeFailure(entry.id, entry.category, judgeErrors)
      continue
    }

    passed++
    const swapNote =
      judgeResult.swap_user_ok === true ? ' + swap-user ok' : ''
    console.log(
      `  ✓ [judge] ${entry.id}: length ok${swapNote} (${judgeResult.length_reason.slice(0, 60)}...)`
    )
  }

  console.log(`\nJudge gate: ${passed}/${entries.length} passed`)
  if (failures.length > 0) {
    console.error('\nFailures:')
    for (const f of failures) console.error(`  ✗ ${f}`)
    throw new Error(`Judge gate failed: ${failures.length} fixture(s)`)
  }
}

async function main(): Promise<void> {
  const replay = process.argv.includes('--replay')
  const generate = process.argv.includes('--generate')
  const deliverGate = process.argv.includes('--deliver-gate')
  const calibratedGate = process.argv.includes('--calibrated-gate')
  const converseGate = process.argv.includes('--converse-gate')
  const judgeGate = process.argv.includes('--judge')
  const insightJudgeGate = process.argv.includes('--insight-judge')
  const stress = process.argv.includes('--stress')
  const contentPlatform = process.argv.includes('--content-platform')

  if (contentPlatform) {
    console.log('Explorer content-platform domain voice\n')
    runContentPlatformTests()
    console.log('\nContent-platform checks passed.')
    return
  }

  if (stress) {
    console.log('Explorer stress test (all gates)\n')
    runSyntheticFixtures()
    runInputCalibrationTests()
    runContentPlatformTests()
    runEngagementLengthTests()
    runRegisterBiasTests()
    runMechanicalJudgeTests()
    runScenarioMatrixCoverageTest()
    runPersonalizationAnchorTests()
    runInsightBriefTests()
    runJsonParseTests()
    runStateDeltaParseTests()
    await runSearchFormatTests()
    runEngagementTests()
    runFormatHeuristicTests()
    console.log('')
    await runReplayClassifierGate()
    console.log('')
    await runGenerationReplayGate()
    console.log('')
    await runInsightJudgeGate()
    console.log('')
    await runDeliverPersonalizationGate()
    console.log('')
    await runCalibratedGate()
    console.log('')
    await runConverseGate()
    console.log('')
    await runJudgeGate()
    console.log('\nAll stress gates passed.')
    return
  }

  if (insightJudgeGate) {
    console.log('Explorer insight quality judge gate\n')
    await runInsightJudgeGate()
    console.log('\nInsight judge gate passed.')
    return
  }

  if (judgeGate) {
    console.log('Explorer LLM judge gate\n')
    await runJudgeGate()
    console.log('\nJudge gate passed.')
    return
  }

  if (converseGate) {
    console.log('Explorer converse gate\n')
    await runConverseGate()
    console.log('\nConverse gate passed.')
    return
  }

  if (calibratedGate) {
    console.log('Explorer calibrated reply gate\n')
    await runCalibratedGate()
    console.log('\nCalibrated gate passed.')
    return
  }

  if (deliverGate) {
    console.log('Explorer deliver personalization gate\n')
    await runDeliverPersonalizationGate()
    console.log('\nDeliver personalization gate passed.')
    return
  }

  if (generate) {
    console.log('Explorer G0 generation replay (categories 1–6: graph substance)\n')
    await runGenerationReplayGate()
    console.log('\nGeneration replay gate passed.')
    return
  }

  if (replay) {
    console.log('Explorer G0 replay gate (live classifyTurn on real fixtures)\n')
    await runReplayClassifierGate()
    console.log('\nReplay classifier gate passed.')
    return
  }

  console.log('Explorer unit regression (synthetic deriveTurnPlan)\n')
  runSyntheticFixtures()
  runInputCalibrationTests()
  runArtifactSelectionFollowUpTests()
  runContentPlatformTests()
  runEngagementLengthTests()
  runRegisterBiasTests()
  runMechanicalJudgeTests()
  runScenarioMatrixCoverageTest()
  runPersonalizationAnchorTests()
  runInsightBriefTests()
  runJsonParseTests()
  runStateDeltaParseTests()
  await runSearchFormatTests()
  runEngagementTests()
  runFormatHeuristicTests()

  if (process.argv.includes('--live')) {
    const { classifyTurn } = await import('../app/agents/explorer-turn-classifier')
    const sample = await classifyTurn({
      message: 'Give me a GTM strategy for hospital trust recovery',
      recentMessages: [],
      state: initSessionState(),
      retrievedIdeas: [],
    })
    assert(sample.mode === 'deliver', `live classifier expected deliver, got ${sample.mode}`)
    console.log('  ✓ live classifyTurn deliver sample')
  }

  console.log('\nUnit checks passed. Run with --replay for real-session classifier gate.')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
