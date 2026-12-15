/**
 * Phase 3d verification — prompt assembly + deterministic classifier.
 * No model calls.
 *
 *   npx tsx scripts/phase3d-evidence-triage.ts
 */
import { initSessionState } from '../app/agents/explorer-state'
import { deriveTurnPlan } from '../app/agents/explorer-turn-plan'
import {
  classifyTurnDeterministic,
  nonDeliverWarrantsValidator,
  resolveExplicitSpecialistAsk,
} from '../app/agents/explorer-turn-classifier'
import { isLongFormRevisionRequest, isArtifactSelectionFollowUp } from '../app/agents/explorer-input-calibration'
import {
  appendEvidenceTriageToTurnInstructions,
  buildExplorerEvidenceTriageBlock,
} from '../lib/exploration/explorer-evidence-triage'
import type { ClassifierOutput } from '../app/agents/explorer-turn-types'
import type { SessionMessage } from '../app/agents/explorer-types'

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

const AGENT_IDENTITY =
  /\b(validator|executor|analyst|explainer|advisor|developer)\b/i

const AGENT_PROMPT_LEAKS = [
  'VALIDATOR_SYSTEM_PROMPT',
  'EXECUTOR_USER_PROMPT_SUFFIX',
  'You are the Validator',
  'You are the Executor',
  'Return valid JSON only',
]

function draftThread(): SessionMessage[] {
  const body = [
    '# April content plan',
    '',
    '**Week 1** — opening post, supporting post, and a short Saturday observation.',
    '',
    '**Week 2** — hiring decision as editorial fuel, with titles and a publishing cadence.',
    '',
    '**Week 3** — execution gap, calendar, and the constraint that every post needs a specific detail.',
    '',
    'Twelve posts across four weeks. Three per week. No hashtag blocks. The series premise is how decisions actually get made inside a growing company before the playbook exists.',
  ].join('\n')
  return [
    {
      id: 'draft-1',
      session_id: 's',
      user_id: 'u',
      role: 'assistant',
      content: body,
      turn_number: 1,
      retrieved_idea_ids: [],
      search_ran: false,
      search_query: null,
      search_results: null,
      state_delta: null,
      created_at: new Date().toISOString(),
    },
  ]
}

function emptyState() {
  return initSessionState()
}

function planFor(classifier: ClassifierOutput, message: string) {
  return deriveTurnPlan(classifier, emptyState(), message, null, [], null)
}

function main() {
  const validatorBlock = buildExplorerEvidenceTriageBlock('validator')
  const executorBlock = buildExplorerEvidenceTriageBlock('executor')
  const nullBlock = buildExplorerEvidenceTriageBlock(null)
  const developerBlock = buildExplorerEvidenceTriageBlock('developer')

  assert(validatorBlock, 'validator block missing')
  assert(executorBlock, 'executor block missing')
  assert(nullBlock === null, 'null matching_agent must inject nothing')
  assert(developerBlock === null, 'developer has no triage module')

  assert(
    validatorBlock.includes('Stress-test against the thinker'),
    'validator triage content missing'
  )
  assert(
    validatorBlock.includes('web_search'),
    'live validator triage must tell the model to use web_search'
  )
  assert(
    validatorBlock.includes('ATTRIBUTION:'),
    'live validator triage must require named-source attribution'
  )
  assert(
    validatorBlock.includes('Training memory'),
    'live validator triage must apply sourcing to training-memory numbers'
  )
  assert(
    validatorBlock.includes('FALSIFIER:'),
    'live validator triage must require an explicit falsifier'
  )
  assert(
    validatorBlock.includes('What would prove this wrong:'),
    'live validator triage must prescribe the falsifier opener'
  )
  assert(
    !validatorBlock.includes('search did not run'),
    'live validator triage must not claim search did not run'
  )
  assert(
    executorBlock.includes('OUTPUT IS AN ARTIFACT'),
    'executor triage content missing'
  )
  assert(
    validatorBlock.includes('Stress-test against the thinker') &&
      !executorBlock.includes('Stress-test against the thinker'),
    'validator and executor blocks should differ'
  )
  assert(
    executorBlock.includes('OUTPUT IS AN ARTIFACT') &&
      !validatorBlock.includes('OUTPUT IS AN ARTIFACT'),
    'executor-specific artifact line must not appear in validator block'
  )

  for (const [label, block] of [
    ['validator', validatorBlock],
    ['executor', executorBlock],
  ] as const) {
    assert(!AGENT_IDENTITY.test(block), `${label} block leaked an agent name`)
    for (const leak of AGENT_PROMPT_LEAKS) {
      assert(!block.includes(leak), `${label} block leaked ${leak}`)
    }
  }

  const exploreClassifier: ClassifierOutput = {
    mode: 'explore',
    engagement: null,
    substance_hit: null,
    elevation_override: null,
    matching_agent: null,
    user_requested_no_challenge: false,
    personalization_shape: 'connection_forward',
  }
  const exploreMsg = 'I have been thinking about hiring. Can you help me think through it?'
  const basePlan = planFor(exploreClassifier, exploreMsg)
  const unchanged = appendEvidenceTriageToTurnInstructions(
    basePlan.turn_instructions,
    null
  )
  assert(
    unchanged === basePlan.turn_instructions,
    'null matching_agent must be byte-identical'
  )

  const validatorPlan = planFor(
    { ...exploreClassifier, matching_agent: 'validator' },
    'Most people who skip a morning review lose the day. Where am I wrong?'
  )
  assert(
    validatorPlan.max_tokens >= 8000,
    `validator-triaged live turns need room for specialist depth, got ${validatorPlan.max_tokens}`
  )
  // Stream by default so persona-rich turns do not blank-buffer; floor/finance
  // gates may still force buffer when verification rewrite is required.
  assert(
    typeof validatorPlan.buffer_generation === 'boolean',
    'validator-triaged plan must set buffer_generation'
  )
  const validatorAssembled = appendEvidenceTriageToTurnInstructions(
    validatorPlan.turn_instructions,
    'validator'
  )
  assert(
    validatorAssembled.includes('SPECIALIST DEPTH'),
    'validator turn_instructions missing persona depth block'
  )
  assert(
    validatorAssembled.includes('Stress-test against the thinker'),
    'validator turn_instructions missing triage content'
  )
  assert(
    !validatorAssembled.includes(basePlan.turn_instructions) ||
      validatorAssembled.startsWith(validatorPlan.turn_instructions),
    'validator fold should append to existing instructions'
  )
  assert(
    validatorAssembled.startsWith(validatorPlan.turn_instructions),
    'validator fold must keep existing turn_instructions prefix'
  )
  assert(
    validatorAssembled !== validatorPlan.turn_instructions,
    'validator fold must change the assembled instructions'
  )

  const executorPlan = planFor(
    {
      ...exploreClassifier,
      mode: 'deliver',
      matching_agent: 'executor',
      personalization_shape: 'artifact_synthesis',
    },
    'Write me a campaign plan for January'
  )
  const executorAssembled = appendEvidenceTriageToTurnInstructions(
    executorPlan.turn_instructions,
    'executor'
  )
  assert(
    executorAssembled.includes('SPECIALIST DEPTH'),
    'executor turn_instructions missing persona depth block'
  )
  assert(
    executorAssembled.includes('OUTPUT IS AN ARTIFACT'),
    'executor turn_instructions missing triage content'
  )
  assert(
    !executorAssembled.includes('Stress-test against the thinker'),
    'executor assembly must not include validator triage'
  )

  const delta = validatorAssembled.slice(validatorPlan.turn_instructions.length)
  assert(!AGENT_IDENTITY.test(delta), 'injected delta leaked an agent name')
  console.log('PASS 3d-i prompt assembly')

  assert(
    !nonDeliverWarrantsValidator(
      'I have been thinking about hiring. Can you help me think through it?'
    ),
    'reflective hire think-through must not warrant validator'
  )
  assert(
    resolveExplicitSpecialistAsk('Please validate whether this subscription idea is worth pursuing') ===
      'validator',
    'explicit validate ask must resolve validator'
  )
  assert(
    resolveExplicitSpecialistAsk('Should I launch this next week or wait?') === 'advisor',
    'explicit should-I ask must resolve advisor'
  )
  assert(
    resolveExplicitSpecialistAsk('Build me a plan for the January campaign') === 'executor',
    'explicit build-plan ask must resolve executor'
  )
  assert(
    resolveExplicitSpecialistAsk('Explain how cohort retention works for this product') ===
      'explainer',
    'explicit explain ask must resolve explainer'
  )
  assert(
    resolveExplicitSpecialistAsk('Analyze the key drivers of churn for this idea') === 'analyst',
    'explicit analyze ask must resolve analyst'
  )
  assert(
    resolveExplicitSpecialistAsk('Implement the API design for this feature') === 'developer',
    'explicit implement ask must resolve developer'
  )
  assert(
    !nonDeliverWarrantsValidator('Yeah that tracks — what should I do next week?'),
    'casual follow-up must not warrant validator'
  )
  assert(
    nonDeliverWarrantsValidator(
      'Most people who skip a morning review lose the day. Where am I wrong?'
    ),
    'empirical challenge must warrant validator'
  )
  assert(
    nonDeliverWarrantsValidator(
      'Is our TAM actually $4B, or is that deck fiction?'
    ),
    'TAM fact-check must warrant validator'
  )

  const empirical = classifyTurnDeterministic({
    message:
      'Most people who skip a morning review lose the day. Where am I wrong about that pattern?',
  })
  assert(
    empirical.mode === 'challenge' || empirical.mode === 'explore',
    `empirical challenge mode was ${empirical.mode}`
  )
  assert(
    empirical.matching_agent === 'validator',
    `empirical claim matching_agent=${empirical.matching_agent}`
  )

  const reflective = classifyTurnDeterministic({
    message:
      "I've been thinking about hiring. Can you help me think through it?",
  })
  assert(
    reflective.mode === 'explore' || reflective.mode === 'converse',
    `reflective mode was ${reflective.mode}`
  )
  assert(
    reflective.matching_agent == null,
    `reflective matching_agent=${reflective.matching_agent}`
  )

  const longExplore = classifyTurnDeterministic({
    message:
      "I've been going back and forth for weeks now about hiring. Part of me wants to wait until the book is clearer. Help me think through whether this is even the right role before we instrument anything.",
  })
  assert(longExplore.mode === 'explore', `long explore mode was ${longExplore.mode}`)
  assert(
    longExplore.matching_agent == null,
    `long explore matching_agent=${longExplore.matching_agent}`
  )

  const followUp = classifyTurnDeterministic({
    message: 'Yeah that makes sense, what should I do next?',
  })
  assert(
    followUp.matching_agent == null,
    `follow-up matching_agent=${followUp.matching_agent}`
  )

  const deliverPlan = classifyTurnDeterministic({
    message: 'Write me a campaign plan for January with a weekly sequence',
  })
  assert(deliverPlan.mode === 'deliver', `campaign mode was ${deliverPlan.mode}`)
  assert(
    deliverPlan.matching_agent === 'executor',
    `campaign matching_agent=${deliverPlan.matching_agent}`
  )

  const deliverAnalysis = classifyTurnDeterministic({
    message: 'Give me an analysis of the funnel metrics and conversion numbers',
  })
  assert(
    deliverAnalysis.mode === 'deliver',
    `analysis deliver mode was ${deliverAnalysis.mode}`
  )
  assert(
    deliverAnalysis.matching_agent === 'analyst',
    `analysis matching_agent=${deliverAnalysis.matching_agent}`
  )

  const longForm = classifyTurnDeterministic({
    message: 'Write a LinkedIn post about why we are building in public',
  })
  assert(longForm.mode === 'deliver', `long-form mode was ${longForm.mode}`)
  assert(
    longForm.matching_agent === 'executor',
    `long-form matching_agent=${longForm.matching_agent}`
  )

  const explainDeliver = classifyTurnDeterministic({
    message: 'Write an explanation of compounding for a beginner with examples',
  })
  assert(explainDeliver.mode === 'deliver', `explain mode was ${explainDeliver.mode}`)
  assert(
    explainDeliver.matching_agent === 'explainer',
    `explain matching_agent=${explainDeliver.matching_agent}`
  )

  const priorDraft = draftThread()
  const failingCase =
    "I've been thinking about whether a LinkedIn series is even the right move. Can you help me think through it?"
  assert(
    !isLongFormRevisionRequest(failingCase, priorDraft),
    'reflective follow-up must not count as a revision after a long draft'
  )
  const afterDraft = classifyTurnDeterministic({
    message: failingCase,
    recentMessages: priorDraft,
  })
  assert(
    afterDraft.mode === 'explore' || afterDraft.mode === 'converse',
    `after-draft reflective mode was ${afterDraft.mode}`
  )
  assert(
    afterDraft.matching_agent == null,
    `after-draft reflective matching_agent=${afterDraft.matching_agent} (3d-ii must run, not deliver/executor)`
  )

  const hookPunchier = classifyTurnDeterministic({
    message: 'can you make the hook punchier',
    recentMessages: priorDraft,
  })
  assert(hookPunchier.mode === 'deliver', `hook punchier mode was ${hookPunchier.mode}`)
  assert(
    hookPunchier.matching_agent === 'executor',
    `hook punchier matching_agent=${hookPunchier.matching_agent}`
  )
  assert(
    isLongFormRevisionRequest('shorten this to 3 bullets', priorDraft),
    'shorten this to 3 bullets must stay a revision'
  )
  const shorten = classifyTurnDeterministic({
    message: 'shorten this to 3 bullets',
    recentMessages: priorDraft,
  })
  assert(shorten.mode === 'deliver', `shorten mode was ${shorten.mode}`)
  assert(
    shorten.matching_agent === 'executor',
    `shorten matching_agent=${shorten.matching_agent}`
  )

  assert(
    !isLongFormRevisionRequest('can you say more about that', priorDraft),
    'can you say more about that is not a revision'
  )
  const sayMore = classifyTurnDeterministic({
    message: 'can you say more about that',
    recentMessages: priorDraft,
  })
  assert(
    sayMore.mode !== 'deliver',
    `say more mode was ${sayMore.mode}`
  )
  assert(
    sayMore.matching_agent == null,
    `say more matching_agent=${sayMore.matching_agent}`
  )

  assert(
    isLongFormRevisionRequest('can you cut the second paragraph', priorDraft),
    'cut the second paragraph must stay a revision'
  )
  const cutPara = classifyTurnDeterministic({
    message: 'can you cut the second paragraph',
    recentMessages: priorDraft,
  })
  assert(cutPara.mode === 'deliver', `cut paragraph mode was ${cutPara.mode}`)
  assert(
    cutPara.matching_agent === 'executor',
    `cut paragraph matching_agent=${cutPara.matching_agent}`
  )

  const empiricalAfterDraft = classifyTurnDeterministic({
    message:
      'Most people who skip a morning review lose the day. Where am I wrong about that pattern?',
    recentMessages: priorDraft,
  })
  assert(
    empiricalAfterDraft.matching_agent === 'validator',
    `3d-ii after draft matching_agent=${empiricalAfterDraft.matching_agent}`
  )

  const skillsTable = `## Skills You Can Monetise Right Now

| SKILL | EVIDENCE | MONETISATION |
| --- | --- | --- |
| AI workflow design | Debugged MCP integrations | Consulting |`
  const skillsThread: SessionMessage[] = [
    {
      id: 'u-skills',
      session_id: 's-skills',
      user_id: 'u',
      role: 'user',
      content: 'What skills can I monetise from my graph?',
      turn_number: 1,
      retrieved_idea_ids: [],
      search_ran: false,
      search_query: null,
      search_results: null,
      state_delta: null,
      created_at: new Date().toISOString(),
    },
    {
      id: 'a-skills',
      session_id: 's-skills',
      user_id: 'u',
      role: 'assistant',
      content: skillsTable,
      turn_number: 1,
      retrieved_idea_ids: [],
      search_ran: false,
      search_query: null,
      search_results: null,
      state_delta: null,
      created_at: new Date().toISOString(),
    },
  ]
  const pickBestMsg =
    'I want to first pick up the best skill that I have and the one that I can easily monetize or even learn and then monetize.'
  assert(isArtifactSelectionFollowUp(pickBestMsg, skillsThread), 'pick-best is selection follow-up')
  const pickBest = classifyTurnDeterministic({
    message: pickBestMsg,
    recentMessages: skillsThread,
    hasPriorQuestion: true,
  })
  assert(pickBest.mode === 'converse', `pick-best mode was ${pickBest.mode}`)
  assert(
    pickBest.personalization_shape === 'calibrated_reply',
    `pick-best shape was ${pickBest.personalization_shape}`
  )
  assert(pickBest.matching_agent === 'advisor', `pick-best agent was ${pickBest.matching_agent}`)
  const pickBestPlan = deriveTurnPlan(pickBest, initSessionState(), pickBestMsg, null, skillsThread)
  assert(
    pickBestPlan.turn_instructions.includes('ARTIFACT SELECTION FOLLOW-UP'),
    'pick-best plan includes selection instruction'
  )
  assert(
    !pickBestPlan.turn_instructions.includes('ROOM ARTIFACT'),
    'pick-best plan skips room artifact'
  )
  assert(pickBestPlan.use_insight_prep === false, 'pick-best skips insight prep')

  console.log('PASS 3d-ii classifier', {
    empirical: `${empirical.mode}/${empirical.matching_agent}`,
    reflective: `${reflective.mode}/${reflective.matching_agent}`,
    longExplore: `${longExplore.mode}/${longExplore.matching_agent}`,
    followUp: `${followUp.mode}/${followUp.matching_agent}`,
    campaign: `${deliverPlan.mode}/${deliverPlan.matching_agent}`,
    analysis: `${deliverAnalysis.mode}/${deliverAnalysis.matching_agent}`,
    longForm: `${longForm.mode}/${longForm.matching_agent}`,
    explain: `${explainDeliver.mode}/${explainDeliver.matching_agent}`,
    afterDraftReflective: `${afterDraft.mode}/${afterDraft.matching_agent}`,
    hookPunchier: `${hookPunchier.mode}/${hookPunchier.matching_agent}`,
    shorten: `${shorten.mode}/${shorten.matching_agent}`,
    sayMore: `${sayMore.mode}/${sayMore.matching_agent}`,
    cutPara: `${cutPara.mode}/${cutPara.matching_agent}`,
    empiricalAfterDraft: `${empiricalAfterDraft.mode}/${empiricalAfterDraft.matching_agent}`,
    pickBest: `${pickBest.mode}/${pickBest.matching_agent}`,
  })

  console.log('ALL PASS')
}

main()
