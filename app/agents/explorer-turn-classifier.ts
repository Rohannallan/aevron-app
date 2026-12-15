import { getAnthropic } from '@/lib/anthropic/client'
import type { SessionMessage, SessionState } from '@/app/agents/explorer-types'
import { serializeArgumentLedger } from '@/lib/exploration/argument-ledger'
import type { RetrievedIdea } from '@/app/agents/explorer-types'
import { extractLastExplorerQuestion } from '@/app/agents/explorer-engagement'
import type {
  ClassifierOutput,
  Engagement,
  ElevationOverride,
  PersonalizationShape,
  SubstanceHit,
  TurnMode,
} from '@/app/agents/explorer-turn-types'
import { personalizationShapeForMode } from '@/app/agents/explorer-turn-types'
import {
  isPreferencePivot,
  isOutputLengthMetaAsk,
  isAnalysisRequest,
  isLongFormDeliverableTurn,
  isArtifactSelectionFollowUp,
  needsInBodyArtifact,
  ARTIFACT_OR_EXPLORE_SIGNAL,
} from '@/app/agents/explorer-input-calibration'
import type { ThinkerGraphProfile } from '@/app/agents/explorer-types'
import { applyRegisterClassifierBias } from '@/app/agents/explorer-register-bias'
import { isFinanceResultListAsk, isFinanceNamedWatchlistAsk } from '@/lib/agents/finance-domain'
import {
  EMPIRICAL_EXTERNAL_PATTERN,
  JUDGMENT_PRIMARY_PATTERN,
} from '@/lib/agents/evidence-tiers-shared'

const HAIKU_MODEL = 'claude-haiku-4-5-20251001'

const VALID_MODES = new Set<TurnMode>([
  'deliver',
  'acknowledge',
  'converse',
  'explore',
  'challenge',
  'reframe',
])

const VALID_ENGAGEMENT = new Set<Engagement>(['engaged', 'pivoted', 'non_answered'])

const VALID_ELEVATION_OVERRIDE = new Set<ElevationOverride>(['full', 'inline', 'none'])

const VALID_PERSONALIZATION_SHAPES = new Set<PersonalizationShape>([
  'artifact_synthesis',
  'analysis_synthesis',
  'connection_forward',
  'calibrated_reply',
  'reframe_pivot',
])

const CLASSIFIER_SYSTEM = `You classify a single turn in an Explorer reasoning session. Output ONLY raw JSON — no markdown, no explanation.

{
  "mode": "deliver" | "acknowledge" | "converse" | "explore" | "challenge" | "reframe",
  "personalization_shape": "artifact_synthesis" | "analysis_synthesis" | "connection_forward" | "calibrated_reply" | "reframe_pivot",
  "engagement": "engaged" | "pivoted" | "non_answered" | null,
  "substance_hit": { "type": "graph_contradiction" | "position_reversal", "summary": "one sentence" } | null,
  "elevation_override": "full" | "inline" | "none" | null,
  "matching_agent": "executor" | "advisor" | "validator" | "analyst" | "explainer" | "developer" | null,
  "user_requested_no_challenge": boolean
}

MODE rules (pick one):
- deliver: explicit artifact request — strategy, plan, campaign, analysis output, explanation with examples, draft, list, rewrite, complete long-form copy (LinkedIn post, essay, thread, newsletter, article, script), OR any ask that clearly needs an in-body structured artifact (comparison table/matrix, tradeoff board, timeline/roadmap, ranking, inventory, process/playbook, framework/scorecard)
- acknowledge: short agreement, thanks, closure, "got it", "makes sense" — under ~30 words, no new question
- converse: normal back-and-forth, thinking out loud, no artifact request, not assertive enough for challenge
- explore: opening or developing a thread — analytical question, longer hypotheticals ("let's say", "what if" with substance), uncertainty, "help me think through", working through graph contradictions/tensions, opening assertions the user wants to develop (even confident ones) WITHOUT inviting pushback. Information-dense questions can still be explore — the turn plan will unlock artifact format when the room needs structure
- challenge: user explicitly invites pushback ("push back", "where am I wrong", "stress-test", "isn't that the same"), OR offers analogy/mechanism claim to stress-test against prior Explorer reasoning (mirror vs expand, training objective, gut analogy, etc.) — even without saying "challenge me"
- reframe: stuck, circling, "I don't know", wants a different angle without a full artifact

PERSONALIZATION_SHAPE (how graph + world knowledge combine — pick one):
- artifact_synthesis: mode is deliver — world structure + graph-authored choices inside artifact
- analysis_synthesis: mode is explore, challenge, or deliver AND user wants analysis-grade output — non-obvious thesis, load-bearing graph, falsifiers, burden of proof (not a quick list). Prefer analysis_synthesis when the room needs an in-body artifact (comparison, tradeoffs, timeline, ranking, inventory, process, framework) even if mode is explore
- connection_forward: mode is explore or challenge — graph arcs/contradictions lead, world sharpens
- calibrated_reply: mode is acknowledge or converse — brief, graph hooks only when directly relevant
- reframe_pivot: mode is reframe — one unexpected graph connection as the pivot

Default mapping if unsure: deliver→artifact_synthesis, explore/challenge→connection_forward, converse/acknowledge→calibrated_reply, reframe→reframe_pivot.
Use analysis_synthesis when user asks to analyze, break down, map the problem, diagnose fragility, deliver analysis-grade rigor, OR when structure itself is the answer (tables, frameworks, roadmaps, rankings, inventories, playbooks) — even if mode is explore.

Disambiguation (important):
- Assertive opener or new thesis to develop → explore (not challenge) unless user asks to be challenged
- Mid-thread contradiction with FLAGGED CONTRADICTIONS: user extending hypotheticals or asking "what's the argument" → explore
- Short scope-setting or clarification pivot ("just reasoning", "I'm confused", "not trying to debate") → converse
- Long-form copy ("write/draft/finish the LinkedIn post", pasted draft with title/body, "continue the post") → deliver + artifact_synthesis — never calibrated_reply
- After a long draft in RECENT CONVERSATION, edit notes ("make the hook punchier", "cut paragraph 2", bullet list of changes, "here are my edits") → deliver + artifact_synthesis — output the FULL revised piece, not feedback on the edits
- After a structured artifact/table in RECENT CONVERSATION, selection follow-ups ("pick the best one", "which should I focus on", "help me choose") → converse + calibrated_reply — narrow to ONE recommendation; never regenerate the full table
- Short preference pivot (≤15 words): "I need both but more X", "prioritize X", "more X than Y", "less Y more X" → converse + calibrated_reply (NOT explore)
- Short length/format meta-ask about the prior reply (≤15 words): "I need a shorter reply", "shorter please", "make it shorter", "too long", "be more brief" → converse + calibrated_reply — never deliver/artifact_synthesis
- Clarification (≤20 words): "what do you mean", "wait," → converse
- Non-answer dodge (≤4 words): "hmm", "interesting" after prior Explorer question → converse + engagement non_answered
- Long thinking-out-loud (55+ words, back-and-forth framing) → explore
- Short casual riff with "what if" (≤12 words, no stress-test) → converse
- Short agreement under ~30 words → acknowledge (check substance_hit separately)

ENGAGEMENT (only if LAST EXPLORER QUESTION is provided):
- engaged: user substantively addresses that question
- pivoted: new topic or deliverable without addressing the question
- non_answered: too short/ambiguous ("hmm", "ok", "interesting") — neither engages nor clearly pivots
- null: no prior explorer question

SUBSTANCE_HIT:
Bare acknowledgement or agreement is not a new conflicting claim: return null.
Only propose a conflict when this message supplies an explicit new claim incompatible with an exact prior premise under the same assumptions. Check the session ledger for corrections and resolutions. A related graph item, a changed view, or a difference in scope is insufficient. The main reasoning model must validate any proposal before asserting it.

ELEVATION_OVERRIDE (rare — only with explicit reason):
- full: only if mode is converse or deliver AND a live graph contradiction is directly relevant
- none: only if mode is explore or challenge AND message is purely logistical ("repeat that", "save this")
- null: default

matching_agent:
- deliver: which output agent this maps to (executor, advisor, validator, analyst, explainer, developer). Unchanged from prior rules.
- explore or challenge: assign when the message is an explicit specialist ask OR (validator only) when it invites a check of a specific empirical/factual claim (market size, competitors, rates, "most people who", "studies show", "is this number real"). Explicit asks: validate/stress-test/worth pursuing → validator; should I/recommend/decide → advisor; build/draft/roadmap/plan for me → executor (prefer deliver); explain/teach/walk through → explainer; analyze/metrics/drivers → analyst; implement/code/ship → developer. Bias null when uncertain — conversational, reflective, and "help me think through" turns stay null unless they match an explicit ask above.
- acknowledge, converse, reframe: always null.

user_requested_no_challenge: true if user says don't push, stop challenging, just listen, not looking for advice.`

function stripFences(text: string): string {
  return text.replace(/```json\n?|\n?```/g, '').trim()
}

/** Parse first JSON object from model output (Haiku sometimes appends prose). */
function extractJsonObject(text: string): unknown {
  const trimmed = stripFences(text)
  try {
    return JSON.parse(trimmed)
  } catch {
    const start = trimmed.indexOf('{')
    if (start < 0) throw new Error('No JSON object in classifier output')
    let depth = 0
    let inString = false
    let escaped = false
    for (let i = start; i < trimmed.length; i++) {
      const ch = trimmed[i]
      if (inString) {
        if (escaped) escaped = false
        else if (ch === '\\') escaped = true
        else if (ch === '"') inString = false
        continue
      }
      if (ch === '"') inString = true
      else if (ch === '{') depth++
      else if (ch === '}') {
        depth--
        if (depth === 0) return JSON.parse(trimmed.slice(start, i + 1))
      }
    }
    throw new Error('Unbalanced JSON in classifier output')
  }
}

const ANALYSIS_SYNTHESIS_MODES = new Set<TurnMode>(['explore', 'challenge', 'deliver'])

function withPersonalizationShape(output: ClassifierOutput): ClassifierOutput {
  let shape = output.personalization_shape ?? personalizationShapeForMode(output.mode)
  const expected = personalizationShapeForMode(output.mode)
  if (
    shape !== expected &&
    output.mode !== 'converse' &&
    shape !== 'analysis_synthesis'
  ) {
    shape = expected
  }
  if (shape === 'analysis_synthesis' && !ANALYSIS_SYNTHESIS_MODES.has(output.mode)) {
    shape = expected
  }
  return { ...output, personalization_shape: shape }
}

function baseClassifier(
  partial: Omit<ClassifierOutput, 'personalization_shape'>
): ClassifierOutput {
  return withPersonalizationShape({
    ...partial,
    personalization_shape: personalizationShapeForMode(partial.mode),
  })
}

function heuristicClassifier(
  message: string,
  hasPriorQuestion: boolean,
  recentMessages: SessionMessage[] = []
): ClassifierOutput {
  const lower = message.toLowerCase().trim()
  const wordCount = lower.split(/\s+/).filter(Boolean).length

  const noChallenge =
    /don't push|do not push|stop pushing|not looking for advice|just (talk|chat|thinking)|leave me alone/i.test(
      message
    )

  if (
    /^(thanks|thank you|got it|ok+|okay|yes|yeah|yep|makes sense|sure|cool)\b/i.test(lower) &&
    wordCount <= 12
  ) {
    return baseClassifier({
      mode: 'acknowledge',
      engagement: hasPriorQuestion ? 'non_answered' : null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: null,
      user_requested_no_challenge: noChallenge,
    })
  }

  if (
    /\b(can you|do you|are you able to)\b/i.test(message) &&
    wordCount <= 15 &&
    !ARTIFACT_OR_EXPLORE_SIGNAL.test(message)
  ) {
    return baseClassifier({
      mode: 'converse',
      engagement: hasPriorQuestion ? 'engaged' : null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: null,
      user_requested_no_challenge: noChallenge,
    })
  }

  if (
    wordCount >= 12 &&
    wordCount <= 40 &&
    /\b(because|since|so that)\b/i.test(message) &&
    !message.includes('?') &&
    !ARTIFACT_OR_EXPLORE_SIGNAL.test(message)
  ) {
    return baseClassifier({
      mode: 'converse',
      engagement: hasPriorQuestion ? 'engaged' : null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: null,
      user_requested_no_challenge: noChallenge,
    })
  }

  if (isLongFormDeliverableTurn(message, recentMessages)) {
    let matching: ClassifierOutput['matching_agent'] = 'executor'
    if (/explain|understand|concept|beginner/i.test(message)) matching = 'explainer'
    return withPersonalizationShape({
      mode: 'deliver',
      engagement: hasPriorQuestion ? 'pivoted' : null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: matching,
      user_requested_no_challenge: noChallenge,
      personalization_shape: 'artifact_synthesis',
    })
  }

  if (isPreferencePivot(message)) {
    return baseClassifier({
      mode: 'converse',
      engagement: hasPriorQuestion ? 'engaged' : null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: null,
      user_requested_no_challenge: noChallenge,
    })
  }

  if (isAnalysisRequest(message)) {
    if (/push back|stress.?test|where am i wrong/i.test(message)) {
      return withPersonalizationShape({
        mode: 'challenge',
        engagement: null,
        substance_hit: null,
        elevation_override: null,
        matching_agent: null,
        user_requested_no_challenge: false,
        personalization_shape: 'analysis_synthesis',
      })
    }
    if (
      /\b(give me|create|write|produce)\b/i.test(message) &&
      /\b(analysis|breakdown|diagnosis)\b/i.test(message)
    ) {
      return withPersonalizationShape({
        mode: 'deliver',
        engagement: hasPriorQuestion ? 'pivoted' : null,
        substance_hit: null,
        elevation_override: null,
        matching_agent: 'analyst',
        user_requested_no_challenge: noChallenge,
        personalization_shape: 'analysis_synthesis',
      })
    }
    return withPersonalizationShape({
      mode: 'explore',
      engagement: null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: null,
      user_requested_no_challenge: noChallenge,
      personalization_shape: 'analysis_synthesis',
    })
  }

  if (
    wordCount <= 4 &&
    /^(hmm|interesting|uh+|um+)\b/i.test(lower) &&
    hasPriorQuestion
  ) {
    return baseClassifier({
      mode: 'converse',
      engagement: 'non_answered',
      substance_hit: null,
      elevation_override: null,
      matching_agent: null,
      user_requested_no_challenge: noChallenge,
    })
  }

  if (
    /\bwhat do you mean\b/i.test(message) ||
    (/\bwait,?\b/i.test(message) && wordCount <= 20)
  ) {
    return baseClassifier({
      mode: 'converse',
      engagement: hasPriorQuestion ? 'engaged' : null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: null,
      user_requested_no_challenge: noChallenge,
    })
  }

  if (
    /\b(make|expand|refine|update|rewrite|revise)\b.*\b(section|part|plan|post|draft|hook|opening|closing|more specific)\b/i.test(message) ||
    /\b(section|social media|carousel|post|draft)\b.*\b(specific|cadence|detail|punchier|shorter|longer)\b/i.test(message)
  ) {
    return baseClassifier({
      mode: 'deliver',
      engagement: hasPriorQuestion ? 'engaged' : null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: 'executor',
      user_requested_no_challenge: noChallenge,
    })
  }

  if (isArtifactSelectionFollowUp(message, recentMessages)) {
    return baseClassifier({
      mode: 'converse',
      engagement: hasPriorQuestion ? 'engaged' : null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: 'advisor',
      user_requested_no_challenge: noChallenge,
    })
  }

  if (
    wordCount >= 55 &&
    /\b(i've been|going back and forth|part of me|weeks now|before we instrument)\b/i.test(message)
  ) {
    return baseClassifier({
      mode: 'explore',
      engagement: null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: null,
      user_requested_no_challenge: noChallenge,
    })
  }

  if (
    /\b(create|draft|write|build|give me|produce|generate|design|plan)\b/i.test(message) &&
    /\b(strategy|plan|campaign|analysis|outline|list|brief|roadmap|explanation|in[- ]?house|agency|post|linkedin|thread|essay|article|newsletter|copy|script)\b/i.test(
      message
    ) &&
    // Finance result-list asks ("give me the list of stocks…") are answer-first,
    // not silent deliver_artifact / code dumps.
    !isFinanceResultListAsk(message)
  ) {
    let matching: ClassifierOutput['matching_agent'] = null
    if (/campaign|roadmap|gtm|execution|sequence/i.test(message)) matching = 'executor'
    else if (/analysis|data|metric|numbers/i.test(message)) matching = 'analyst'
    else if (/explain|understand|concept|beginner/i.test(message)) matching = 'explainer'
    else if (/should i|decision|recommend/i.test(message)) matching = 'advisor'
    return baseClassifier({
      mode: 'deliver',
      engagement: hasPriorQuestion ? 'pivoted' : null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: matching,
      user_requested_no_challenge: noChallenge,
    })
  }

  // Matching tickers / screener results — explore answer-first, not artifact deliver.
  if (isFinanceResultListAsk(message)) {
    return baseClassifier({
      mode: 'explore',
      engagement: hasPriorQuestion ? 'engaged' : null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: 'analyst',
      user_requested_no_challenge: noChallenge,
    })
  }

  // Named watchlist (RELIANCE/TCS/…) — explore with real lookups, not deliver_artifact.
  if (isFinanceNamedWatchlistAsk(message)) {
    return baseClassifier({
      mode: 'explore',
      engagement: hasPriorQuestion ? 'engaged' : null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: 'analyst',
      user_requested_no_challenge: noChallenge,
    })
  }

  if (needsInBodyArtifact(message)) {
    return withPersonalizationShape({
      mode: 'explore',
      personalization_shape: 'analysis_synthesis',
      engagement: hasPriorQuestion ? 'engaged' : null,
      substance_hit: null,
      elevation_override: 'full',
      matching_agent: /doctor|engineer|lawyer|number|ratio|supply|demand|metric|data|timeline|roadmap|framework|rank|inventory|trade[- ]?off/i.test(
        message
      )
        ? 'analyst'
        : null,
      user_requested_no_challenge: noChallenge,
    })
  }

  if (/push back|stress.?test|where am i wrong|challenge me|isn't that the same/i.test(message)) {
    return baseClassifier({
      mode: 'challenge',
      engagement: null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: null,
      user_requested_no_challenge: false,
    })
  }

  if (
    /\blet's say\b|\bthen what\b|help me think|think through/i.test(message) ||
    (/\bwhat if\b/i.test(message) && wordCount > 12) ||
    (message.includes('?') && /\b(argument|contradiction|tension|position)\b/i.test(message))
  ) {
    return baseClassifier({
      mode: 'explore',
      engagement: null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: null,
      user_requested_no_challenge: noChallenge,
    })
  }

  if (
    /\b(train|mirror|expand|loss function|analogy|same for)\b/i.test(message) &&
    wordCount >= 8 &&
    !/\b(just reasoning|not trying to debate|confusion)\b/i.test(message)
  ) {
    return baseClassifier({
      mode: 'challenge',
      engagement: null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: null,
      user_requested_no_challenge: false,
    })
  }

  if (
    /\b(i am thinking|i'm thinking|how do i|how should i)\b/i.test(message) &&
    !/\b(create|draft|write|give me|plan the)\b/i.test(message)
  ) {
    return baseClassifier({
      mode: 'explore',
      engagement: null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: null,
      user_requested_no_challenge: noChallenge,
    })
  }

  if (/\bstuck\b|going in circles|keep circling|don't know where/i.test(message)) {
    return baseClassifier({
      mode: 'reframe',
      engagement: null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: null,
      user_requested_no_challenge: noChallenge,
    })
  }

  if (message.includes('?') && wordCount > 15) {
    return baseClassifier({
      mode: 'explore',
      engagement: null,
      substance_hit: null,
      elevation_override: null,
      matching_agent: null,
      user_requested_no_challenge: noChallenge,
    })
  }

  return baseClassifier({
    mode: 'converse',
    engagement: hasPriorQuestion ? 'non_answered' : null,
    substance_hit: null,
    elevation_override: null,
    matching_agent: null,
    user_requested_no_challenge: noChallenge,
  })
}

function parseSubstanceHit(raw: unknown): SubstanceHit | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  const type = row.type
  const summary = row.summary
  if (
    (type === 'graph_contradiction' || type === 'position_reversal') &&
    typeof summary === 'string' &&
    summary.trim().length > 0
  ) {
    return { type, summary: summary.trim() }
  }
  return null
}

const EXPLICIT_EMPIRICAL_CHECK =
  /\b(is (this|that) (true|accurate|correct|right)|fact[- ]?check|verify (this|that|whether|the)|does the (data|evidence|research)|according to (the )?(data|research|numbers)|what'?s the (actual|real) (number|rate|figure|size|tam)|is that (a )?real (number|figure|market))\b/i

const MARKET_OR_METRIC_FACT =
  /\b(tam|sam|som|market size|competitor|competitors|willingness to pay|conversion rate|churn|benchmark|inflation|gdp|pricing|retention rate)\b/i

const GENERALIZING_EMPIRICAL_CLAIM =
  /\b(most people who|studies show|research shows|the data (shows|say|says)|statistically|it'?s a fact that)\b/i

const SEEKING_OR_REFLECTIVE =
  /\b(i wonder|i['’]m (torn|not sure|unsure)|help me think|think through|i['’]ve been thinking|i have been thinking|what if|just thinking)\b/i

const CHALLENGE_INVITE =
  /\b(push back|stress-?test|where am i wrong|challenge (this|me|it)|isn'?t that (the same|wrong))\b/i

const IN_BODY_ANALYST_CUE =
  /doctor|engineer|lawyer|number|ratio|supply|demand|metric|data|timeline|roadmap|framework|rank|inventory|trade[- ]?off/i

/** Explicit specialist asks on explore/challenge — parity across output agents. */
const EXPLICIT_VALIDATE_ASK =
  /\b(validate|validation|stress[- ]?test|is this worth (?:pursuing|doing|building)|worth pursuing|kill criteria|falsif(?:y|ier))\b/i
const EXPLICIT_ADVISOR_ASK =
  /\b(should i|would you recommend|what (?:do|should) i (?:do|decide)|help me decide|recommend (?:a|an|the|whether))\b/i
const EXPLICIT_EXECUTOR_ASK =
  /\b((?:build|draft|write)(?:\s+me)?\s+(?:a |the )?(?:plan|roadmap|sequence|playbook|campaign)|give me a (?:plan|roadmap|playbook)|make me a (?:plan|roadmap))\b/i
const EXPLICIT_EXPLAINER_ASK =
  /\b(explain|teach me|walk me through|help me understand)\b/i
const EXPLICIT_ANALYST_ASK =
  /\b(analy[sz]e|break down (?:the )?(?:numbers|metrics|drivers)|what (?:are|is) (?:the )?(?:key )?(?:drivers|metrics))\b/i
const EXPLICIT_DEVELOPER_ASK =
  /\b(implement|code (?:this|it|for)|ship this|write (?:the )?code|api design)\b/i

export type MatchingAgentName =
  | 'executor'
  | 'advisor'
  | 'validator'
  | 'analyst'
  | 'explainer'
  | 'developer'

/**
 * Resolve an explicit specialist ask on explore/challenge. Order prefers
 * validate → implement → build → advise → analyze → explain.
 */
export function resolveExplicitSpecialistAsk(
  message: string
): MatchingAgentName | null {
  const t = message.trim()
  if (!t) return null
  if (EXPLICIT_VALIDATE_ASK.test(t)) return 'validator'
  if (EXPLICIT_DEVELOPER_ASK.test(t)) return 'developer'
  if (EXPLICIT_EXECUTOR_ASK.test(t)) return 'executor'
  if (EXPLICIT_ADVISOR_ASK.test(t)) return 'advisor'
  if (EXPLICIT_ANALYST_ASK.test(t)) return 'analyst'
  if (EXPLICIT_EXPLAINER_ASK.test(t)) return 'explainer'
  return null
}

/**
 * Conservative explore/challenge-only: validator when a checkable empirical
 * claim is in play. Not the deliver-mode executor/explainer/analyst map.
 */
export function nonDeliverWarrantsValidator(message: string): boolean {
  const t = message.trim()
  if (!t) return false

  if (EXPLICIT_EMPIRICAL_CHECK.test(t)) return true
  if (EXPLICIT_VALIDATE_ASK.test(t)) return true

  const empirical =
    EMPIRICAL_EXTERNAL_PATTERN.test(t) ||
    MARKET_OR_METRIC_FACT.test(t) ||
    GENERALIZING_EMPIRICAL_CLAIM.test(t)
  if (!empirical) return false

  if (CHALLENGE_INVITE.test(t)) return true

  if (
    SEEKING_OR_REFLECTIVE.test(t) &&
    !EXPLICIT_EMPIRICAL_CHECK.test(t)
  ) {
    return false
  }

  if (
    JUDGMENT_PRIMARY_PATTERN.test(t) &&
    !GENERALIZING_EMPIRICAL_CLAIM.test(t) &&
    !MARKET_OR_METRIC_FACT.test(t)
  ) {
    return false
  }

  const words = t.split(/\s+/).filter(Boolean).length
  if (words >= 8) return true
  return false
}

function shouldPreserveNonDeliverAnalyst(
  message: string,
  matchingAgent: string | null
): boolean {
  if (matchingAgent !== 'analyst') return false
  if (isFinanceResultListAsk(message) || isFinanceNamedWatchlistAsk(message)) {
    return true
  }
  return needsInBodyArtifact(message) && IN_BODY_ANALYST_CUE.test(message)
}

/**
 * explore/challenge: explicit specialist asks (all six agents) or empirical
 * validator; other non-deliver modes stay null.
 */
function applyNonDeliverMatchingAgent(
  output: ClassifierOutput,
  message: string
): ClassifierOutput {
  if (output.mode === 'deliver') return output

  if (output.mode !== 'explore' && output.mode !== 'challenge') {
    return output.matching_agent == null ? output : { ...output, matching_agent: null }
  }

  if (shouldPreserveNonDeliverAnalyst(message, output.matching_agent)) {
    return output
  }

  const explicit = resolveExplicitSpecialistAsk(message)
  if (explicit === 'executor' || explicit === 'developer') {
    return {
      ...output,
      mode: 'deliver',
      matching_agent: explicit,
      personalization_shape: 'artifact_synthesis',
      elevation_override: null,
    }
  }
  if (explicit) {
    return { ...output, matching_agent: explicit }
  }

  return {
    ...output,
    matching_agent: nonDeliverWarrantsValidator(message) ? 'validator' : null,
  }
}

/** Deterministic fixes for known Haiku edge cases — keeps governance predictable. */
function calibrateClassifierOutput(
  output: ClassifierOutput,
  message: string,
  recentMessages: SessionMessage[] = []
): ClassifierOutput {
  const calibrated = applyNonDeliverMatchingAgent(
    calibrateClassifierOutputCore(output, message, recentMessages),
    message
  )
  if (isArtifactSelectionFollowUp(message, recentMessages)) {
    return { ...calibrated, matching_agent: 'advisor' }
  }
  return calibrated
}

function calibrateClassifierOutputCore(
  output: ClassifierOutput,
  message: string,
  recentMessages: SessionMessage[] = []
): ClassifierOutput {
  const wordCount = message.trim().split(/\s+/).filter(Boolean).length

  if (isLongFormDeliverableTurn(message, recentMessages)) {
    return {
      ...output,
      mode: 'deliver',
      personalization_shape: 'artifact_synthesis',
      elevation_override: null,
      matching_agent: output.matching_agent ?? 'executor',
    }
  }

  // Length/format meta about the prior reply — must win over a misclassified
  // deliver/artifact turn ("I need a shorter reply" is not a new artifact ask).
  if (isOutputLengthMetaAsk(message)) {
    return {
      ...output,
      mode: 'converse',
      personalization_shape: 'calibrated_reply',
      elevation_override: null,
      substance_hit: null,
      matching_agent: null,
    }
  }

  // Selection from a prior structured artifact — must not re-run full deliver.
  if (isArtifactSelectionFollowUp(message, recentMessages)) {
    return {
      ...output,
      mode: 'converse',
      personalization_shape: 'calibrated_reply',
      elevation_override: null,
      substance_hit: null,
      matching_agent: 'advisor',
    }
  }

  // Finance "give me the list" must not stay stuck on deliver/artifact_synthesis.
  if (isFinanceResultListAsk(message) && (output.mode === 'deliver' || output.personalization_shape === 'artifact_synthesis')) {
    return {
      ...output,
      mode: 'explore',
      personalization_shape: 'analysis_synthesis',
      elevation_override: null,
      matching_agent: output.matching_agent ?? 'analyst',
    }
  }

  if (isFinanceNamedWatchlistAsk(message) && (output.mode === 'deliver' || output.personalization_shape === 'artifact_synthesis')) {
    return {
      ...output,
      mode: 'explore',
      personalization_shape: 'analysis_synthesis',
      elevation_override: null,
      matching_agent: output.matching_agent ?? 'analyst',
    }
  }

  if (isPreferencePivot(message) && output.mode !== 'deliver') {
    return {
      ...output,
      mode: 'converse',
      personalization_shape: 'calibrated_reply',
      elevation_override: null,
      substance_hit: null,
    }
  }

  if (
    needsInBodyArtifact(message) &&
    (output.mode === 'explore' || output.mode === 'challenge' || output.mode === 'deliver')
  ) {
    return {
      ...output,
      personalization_shape: 'analysis_synthesis',
      elevation_override: output.elevation_override ?? 'full',
      matching_agent:
        output.matching_agent ??
        (/number|ratio|supply|demand|metric|data|doctor|engineer|lawyer|timeline|roadmap|framework|rank|inventory|trade[- ]?off/i.test(
          message
        )
          ? 'analyst'
          : null),
    }
  }

  if (
    (output.mode === 'explore' || output.mode === 'challenge') &&
    /\b(can you|do you|are you able to)\b/i.test(message) &&
    wordCount <= 15
  ) {
    return { ...output, mode: 'converse', personalization_shape: 'calibrated_reply' }
  }

  if (
    output.mode === 'explore' &&
    wordCount >= 12 &&
    wordCount <= 40 &&
    /\b(because|since|so that)\b/i.test(message) &&
    !message.includes('?')
  ) {
    return {
      ...output,
      mode: 'converse',
      personalization_shape: 'calibrated_reply',
      engagement: output.engagement ?? 'engaged',
    }
  }

  if (
    output.mode === 'explore' &&
    /\bwhat if\b/i.test(message) &&
    wordCount <= 12 &&
    !/\b(push back|stress|wrong|same for|isn't that)\b/i.test(message)
  ) {
    return { ...output, mode: 'converse', personalization_shape: 'calibrated_reply' }
  }

  if (
    (output.mode === 'explore' || output.mode === 'converse') &&
    /\b(train|training)\b/i.test(message) &&
    /\b(mirror|expand)\b/i.test(message) &&
    !message.includes('?')
  ) {
    return { ...output, mode: 'challenge', personalization_shape: 'connection_forward' }
  }

  if (
    output.mode === 'converse' &&
    /\bwhat if\b/i.test(message) &&
    wordCount <= 12
  ) {
    return { ...output, personalization_shape: 'calibrated_reply' }
  }

  if (
    (output.mode === 'explore' || output.mode === 'converse') &&
    /\b(design|plan)\b/i.test(message) &&
    /\b(campaign|in[- ]?house)\b/i.test(message)
  ) {
    return {
      ...output,
      mode: 'deliver',
      personalization_shape: 'artifact_synthesis',
      matching_agent: 'executor',
    }
  }

  return output
}

function hasExplorerQuestionPending(
  state: SessionState,
  recentMessages: SessionMessage[]
): boolean {
  if (state.last_explorer_question?.trim()) return true
  for (let i = recentMessages.length - 1; i >= 0; i--) {
    const msg = recentMessages[i]
    if (msg.role !== 'assistant') continue
    if (extractLastExplorerQuestion(msg.content)) return true
  }
  return false
}

function calibrateEngagement(
  output: ClassifierOutput,
  message: string,
  hasPriorQuestion: boolean
): ClassifierOutput {
  if (!hasPriorQuestion || output.engagement != null) return output

  const wordCount = message.trim().split(/\s+/).filter(Boolean).length
  if (wordCount <= 4 && /^(hmm|interesting|uh+|um+)\b/i.test(message.trim())) {
    return { ...output, engagement: 'non_answered' }
  }

  if (
    wordCount >= 12 &&
    wordCount <= 40 &&
    /\b(because|since|so that)\b/i.test(message) &&
    !message.includes('?')
  ) {
    return { ...output, engagement: 'engaged' }
  }

  if (isPreferencePivot(message) && hasPriorQuestion) {
    return { ...output, engagement: 'engaged' }
  }

  return output
}

export function calibrateAcknowledgementSubstance(
  output: ClassifierOutput,
  message: string
): ClassifierOutput {
  if (output.mode !== 'acknowledge') return output

  const trimmed = message.trim()
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length
  const shortAgreement =
    wordCount <= 12 &&
    /^(right|yeah|yes|yep|ok|okay|sure|got it|makes sense|that makes sense)[.!\s]*$/i.test(trimmed)

  if (!shortAgreement) return output

  return {
    ...output,
    substance_hit: null,
  }
}

function parseClassifierJson(raw: unknown): ClassifierOutput | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  const mode = row.mode
  if (typeof mode !== 'string' || !VALID_MODES.has(mode as TurnMode)) return null

  let engagement: Engagement | null = null
  if (row.engagement != null) {
    if (typeof row.engagement !== 'string' || !VALID_ENGAGEMENT.has(row.engagement as Engagement)) {
      return null
    }
    engagement = row.engagement as Engagement
  }

  let elevation_override: ElevationOverride | null = null
  if (row.elevation_override != null) {
    if (
      typeof row.elevation_override !== 'string' ||
      !VALID_ELEVATION_OVERRIDE.has(row.elevation_override as ElevationOverride)
    ) {
      return null
    }
    elevation_override = row.elevation_override as ElevationOverride
  }

  const matching_agent =
    typeof row.matching_agent === 'string' ? row.matching_agent : null

  let personalization_shape: PersonalizationShape | undefined
  if (
    typeof row.personalization_shape === 'string' &&
    VALID_PERSONALIZATION_SHAPES.has(row.personalization_shape as PersonalizationShape)
  ) {
    personalization_shape = row.personalization_shape as PersonalizationShape
  }

  return withPersonalizationShape({
    mode: mode as TurnMode,
    engagement,
    substance_hit: parseSubstanceHit(row.substance_hit),
    elevation_override,
    matching_agent,
    user_requested_no_challenge: row.user_requested_no_challenge === true,
    personalization_shape: personalization_shape ?? personalizationShapeForMode(mode as TurnMode),
  })
}

function formatRecentMessages(messages: SessionMessage[]): string {
  return messages
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Thinker' : 'AEVRON'}: ${m.content}`)
    .join('\n')
}

function formatRetrievedForClassifier(ideas: RetrievedIdea[]): string {
  if (ideas.length === 0) return '(none)'
  return ideas.map((idea, i) => `${i + 1}. "${idea.content}"`).join('\n')
}

export function classifyTurnDeterministic(params: {
  message: string
  recentMessages?: SessionMessage[]
  hasPriorQuestion?: boolean
}): ClassifierOutput {
  const recentMessages = params.recentMessages ?? []
  const hasPriorQuestion = params.hasPriorQuestion ?? false
  return calibrateClassifierOutput(
    heuristicClassifier(params.message, hasPriorQuestion, recentMessages),
    params.message,
    recentMessages
  )
}

export async function classifyTurn(params: {
  message: string
  recentMessages: SessionMessage[]
  state: SessionState
  retrievedIdeas: RetrievedIdea[]
  thinkerProfile?: ThinkerGraphProfile | null
}): Promise<ClassifierOutput> {
  const { message, recentMessages, state, retrievedIdeas, thinkerProfile } = params
  const hasPriorQuestion = hasExplorerQuestionPending(state, recentMessages)

  const userBlock = [
    `CURRENT MESSAGE:\n${message}`,
    '',
    `LAST EXPLORER QUESTION: ${state.last_explorer_question ?? '(none)'}`,
    '',
    serializeArgumentLedger(state.tensions ?? []) ?? 'SESSION TENSIONS: (none validated)',
    '',
    `RETRIEVED IDEAS:\n${formatRetrievedForClassifier(retrievedIdeas)}`,
    '',
    `ABANDONED THREADS:\n${
      state.abandoned_threads.length > 0
        ? state.abandoned_threads.map((t) => `- ${t.topic}`).join('\n')
        : '(none)'
    }`,
    '',
    `RECENT CONVERSATION:\n${formatRecentMessages(recentMessages) || '(none)'}`,
  ].join('\n')

  try {
    const response = await getAnthropic().messages.create({
      model: HAIKU_MODEL,
      max_tokens: 300,
      system: CLASSIFIER_SYSTEM,
      messages: [{ role: 'user', content: userBlock }],
    })

    const text = response.content
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('')

    const parsed = parseClassifierJson(extractJsonObject(text))
    if (parsed) {
      if (!hasPriorQuestion) parsed.engagement = null
      const calibrated = calibrateClassifierOutput(parsed, message, recentMessages)
      const withRegister = applyRegisterClassifierBias(calibrated, message, thinkerProfile)
      const withEngagement = calibrateEngagement(withRegister, message, hasPriorQuestion)
      return calibrateAcknowledgementSubstance(withEngagement, message)
    }
  } catch (error) {
    console.error('[explorer-turn-classifier] failed:', error)
  }

  const fallback = calibrateClassifierOutput(
    heuristicClassifier(message, hasPriorQuestion, recentMessages),
    message,
    recentMessages
  )
  const withRegister = applyRegisterClassifierBias(fallback, message, thinkerProfile)
  const withEngagement = calibrateEngagement(withRegister, message, hasPriorQuestion)
  return calibrateAcknowledgementSubstance(withEngagement, message)
}
