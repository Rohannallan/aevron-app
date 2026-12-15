/**
 * Phase R0 — threads research model scaffolding (no Anthropic, no network LLM).
 *
 *   THREADS_RESEARCH_MODEL_V1=1 npx tsx scripts/phase-threads-research-r0.ts
 */
import {
  inferCaptureRoleHeuristic,
  isLiteratureCaptureHint,
  isThreadsResearchLlmEnabled,
  isThreadsResearchModelEnabled,
  normalizeEntailedClaimKey,
  normalizeWorkingQuestionInput,
  pickWorkingQuestionFromCaptures,
  proposeSubproblemText,
} from '../lib/threads'

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

function main() {
  process.env.THREADS_RESEARCH_MODEL_V1 = '1'
  process.env.THREADS_RESEARCH_LLM_ENABLED = '0'

  assert(isThreadsResearchModelEnabled(), 'research model flag should be on')
  assert(!isThreadsResearchLlmEnabled(), 'LLM flag must stay off in tests')

  const picked = pickWorkingQuestionFromCaptures([
    {
      ideaId: 'a',
      position: 1,
      content: 'Notes on pricing.',
    },
    {
      ideaId: 'b',
      position: 2,
      content: 'Are 8–10x ARR comps still valid for high-growth SaaS?',
    },
  ])
  assert(picked?.sourceIdeaId === 'b', 'question-like capture should win')
  assert(picked?.text.includes('ARR'), 'working question text preserved')

  const norm = normalizeWorkingQuestionInput('  How   fast?  ')
  assert(norm === 'How fast?', 'normalize trims and caps')

  assert(
    isLiteratureCaptureHint('NEJM 2024 review https://example.com/paper'),
    'literature hint'
  )

  const role = inferCaptureRoleHeuristic({
    captureText: 'Survey n=200 shows PCP comfort below 15%.',
    priorCaptureTexts: ['What is uptake in primary care?'],
  })
  assert(role === 'support' || role === 'fragment', 'heuristic role assigned')

  const restates = inferCaptureRoleHeuristic({
    captureText: 'Are 8–10x ARR comps still valid for high-growth SaaS?',
    priorCaptureTexts: ['Are 8-10x ARR comps still valid for high growth SaaS'],
  })
  assert(restates === 'restates', 'near-duplicate should restate')

  assert(
    normalizeEntailedClaimKey('Excel rebuild cycles!') ===
      normalizeEntailedClaimKey('excel rebuild cycles'),
    'entailed claim dedupe key normalizes punctuation'
  )

  const sub = proposeSubproblemText({
    captureText: 'Which analyst metric must move in the Bizwit demo?',
    captureRole: 'test',
  })
  assert(sub?.includes('Bizwit'), 'question captures propose subproblems')

  console.log('[phase-threads-research-r0] ok — pure functions, zero API calls')
}

main()
