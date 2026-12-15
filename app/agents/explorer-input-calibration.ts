import type { PersonalizationShape } from '@/app/agents/explorer-turn-types'
import type { SessionMessage } from '@/app/agents/explorer-types'

export type InputCalibration = {
  word_count: number
  preference_pivot: boolean
  tight_calibrated: boolean
}

export const ARTIFACT_OR_EXPLORE_SIGNAL =
  /\b(create|draft|write|give me|help me think|explain|how do|how should|think through|walk me through)\b/i

const LONG_FORM_NOUN =
  /\b(post|linkedin|thread|essay|article|newsletter|caption|copy|write[- ]?up|monologue|rant|story|blog|substack|tweet|social\s+media|landing\s+page|email\s+sequence|script|speech)\b/i

const LONG_FORM_VERB =
  /\b(write|draft|compose|create|give me|help me write|finish|complete|continue|expand|polish|rewrite|refine|flesh out|turn this into|reformat)\b/i

/** Thinker wants a complete publish-ready piece — not a tight calibrated reply. */
export function isLongFormDeliverableRequest(message: string): boolean {
  const text = message.trim()
  if (!text) return false

  if (LONG_FORM_VERB.test(text) && LONG_FORM_NOUN.test(text)) return true

  if (/\b(complete|full|entire|whole|publish[- ]ready)\s+(post|draft|piece|version|write[- ]?up|article|thread)\b/i.test(text)) {
    return true
  }

  // Pasted draft for completion, feedback, or handoff — structural markers + length.
  if (
    userWordCount(text) >= 60 &&
    (/\bhere('s| is) (the|my|a) (complete|full|draft|post|version|write[- ]?up)\b/i.test(text) ||
      /^---\s*$/m.test(text) ||
      /\*\*title:\*\*/i.test(text) ||
      /^title:\s*.+/im.test(text))
  ) {
    return true
  }

  // Short continuation after a partial long-form draft.
  if (
    userWordCount(text) <= 16 &&
    /\b(continue|finish|keep going|complete it|the rest|don't stop|go on|pick up where|finish the post|finish the draft)\b/i.test(
      text
    )
  ) {
    return true
  }

  return false
}

export const LONG_FORM_DELIVER_INSTRUCTION = `LONG-FORM DELIVERABLE (mandatory):
- The thinker wants a complete, publish-ready piece — not a summary, outline, or partial draft.
- Write from hook/title through a natural closing. Do not stop mid-thought or mid-sentence.
- Do not truncate for brevity. Match the requested length, voice, and platform.
- If they pasted a partial draft, continue or complete it seamlessly from where it left off.
- End on the piece itself — no meta-commentary about copying, exporting, or next steps unless they asked.`

export const LONG_FORM_REVISION_INSTRUCTION = `LONG-FORM REVISION (mandatory):
- The thinker is editing a draft already in this session (your last long reply or their paste).
- Output the COMPLETE revised piece — not a changelog, not bullet feedback, not "here's what I'd change."
- Apply every edit they specified. Preserve everything they did not ask to change.
- Keep the same format, title/hook structure, and platform voice unless they asked otherwise.
- Do not ask whether to proceed — deliver the full rewritten post now.`

export const LONG_FORM_REVISION_INSTRUCTION_SINGLE_POINT = `LONG-FORM REVISION — SINGLE POINT (mandatory):
- The thinker gave one specific edit note on a draft already in this session — not a full list of changes.
- Before the piece, one short sentence (max ~15 words) naming what you changed and why — e.g. "Swapped the closing line — the old one leaned on a line everyone uses."
- Then output the COMPLETE revised piece. Apply only what they asked. Preserve everything else exactly.
- Do not ask whether to proceed — deliver the acknowledgment + full rewritten post now.`

const EDIT_SIGNAL =
  /\b(edit|change|update|revise|rewrite|fix|adjust|tweak|make it|tone|cut|trim|shorten|add|remove|delete|instead of|don't say|do not say|less|more|punchier|softer|stronger|weaker|hook|opening|closing|cta|call to action|paragraph|section|line|wording|voice|corporate|conversational|casual|formal)\b/i

/**
 * Genuine directive to change the piece — deliberately narrower than EDIT_SIGNAL,
 * which also matches purely descriptive nouns (closing, line, hook, tone) that a
 * reaction sentence ("I don't like the closing line") would naturally contain
 * without instructing any change.
 */
const EDIT_IMPERATIVE_VERB =
  /\b(edit|change|update|revise|rewrite|fix|adjust|tweak|make|cut|trim|shorten|add|remove|delete|swap|replace|instead of|don't say|do not say)\b/i

/**
 * Short edit-note verbs. Deliberately excludes "can you" — politeness wrapping
 * a reflective ask ("can you help me think through it?") is not a revision.
 */
const SHORT_EDIT_VERB =
  /\b(make|change|cut|add|remove|fix|update|rewrite|revise|try|shorten|trim|tweak|edit|delete|swap|replace)\b/i

/** The note is aimed at the existing draft, not a new topic. */
const DRAFT_REFERENT =
  /\b(this|that|it)\b|\b(?:the|my|your)\b.{0,24}\b(post|draft|plan|piece|copy|hook|opening|closing|paragraph|section|line|title|cta|version)\b|\b(hook|opening|closing|paragraph|section|cta)\b/i

export function hasEditFeedbackList(text: string): boolean {
  const lines = text.split('\n').map((line) => line.trim())
  const bulletLines = lines.filter((line) => /^[-*•\d.)]+/.test(line))
  return bulletLines.length >= 2
}

/** Most recent long-form draft already in this session (assistant or thinker paste). */
export function lastLongFormDraftInThread(
  recentMessages: SessionMessage[]
): string | null {
  for (let i = recentMessages.length - 1; i >= 0; i--) {
    const msg = recentMessages[i]
    if (looksLikeLongFormDraft(msg.content)) return msg.content
  }
  return null
}

/** @deprecated Prefer lastLongFormDraftInThread */
export function lastAssistantLongFormDraft(
  recentMessages: SessionMessage[]
): string | null {
  for (let i = recentMessages.length - 1; i >= 0; i--) {
    const msg = recentMessages[i]
    if (msg.role !== 'assistant') continue
    return looksLikeLongFormDraft(msg.content) ? msg.content : null
  }
  return null
}

export function looksLikeLongFormDraft(text: string): boolean {
  const trimmed = text.trim()
  const words = userWordCount(trimmed)
  if (words < 70) return false

  if (
    /^#{1,3}\s/m.test(trimmed) ||
    /^---\s*$/m.test(trimmed) ||
    /\*\*title:\*\*/i.test(trimmed) ||
    /^title:\s*.+/im.test(trimmed)
  ) {
    return true
  }

  return trimmed.split(/\n\s*\n/).length >= 3 && words >= 100
}

/** Thinker gave edit notes on a draft already in the session — wants full rewrite. */
export function isLongFormRevisionRequest(
  message: string,
  recentMessages?: SessionMessage[]
): boolean {
  const text = message.trim()
  if (!text || !recentMessages?.length) return false

  const priorDraft = lastLongFormDraftInThread(recentMessages)
  if (!priorDraft) return false

  const wordCount = userWordCount(text)

  if (
    /\b(here are my edits|my edits|apply these|with these changes|updated version|revise (the|this)|rewrite (the|this|with)|update the (post|draft|piece|copy)|new version)\b/i.test(
      text
    )
  ) {
    return true
  }

  if (hasEditFeedbackList(text) && EDIT_SIGNAL.test(text)) return true

  if (EDIT_IMPERATIVE_VERB.test(text) && wordCount >= 6) return true

  if (
    wordCount <= 45 &&
    SHORT_EDIT_VERB.test(text) &&
    DRAFT_REFERENT.test(text)
  ) {
    return true
  }

  return false
}

/** New long-form request OR revision of a draft already in session. */
export function isLongFormDeliverableTurn(
  message: string,
  recentMessages?: SessionMessage[]
): boolean {
  return (
    isLongFormDeliverableRequest(message) ||
    isLongFormRevisionRequest(message, recentMessages)
  )
}

function looksLikeMarkdownTable(text: string): boolean {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('|') && line.endsWith('|'))
  if (lines.length < 2) return false
  const dataRows = lines.filter((line) => !/^\|[\s\-:|]+\|$/.test(line))
  return dataRows.length >= 2
}

/** Structured deliverable already in thread — table, matrix, or long-form artifact. */
export function looksLikeStructuredArtifact(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return false
  if (looksLikeLongFormDraft(trimmed)) return true
  return looksLikeMarkdownTable(trimmed)
}

/** Most recent structured artifact from an assistant reply in this session. */
export function lastStructuredArtifactInThread(
  recentMessages: SessionMessage[]
): string | null {
  for (let i = recentMessages.length - 1; i >= 0; i--) {
    const msg = recentMessages[i]
    if (msg.role !== 'assistant') continue
    if (looksLikeStructuredArtifact(msg.content)) return msg.content
  }
  return null
}

const ARTIFACT_SELECTION_SIGNAL =
  /\b(pick|choose|select|narrow (?:down|to)|focus on|start with|go with|which one|which (?:skill|option|path|one)|best (?:one|option|skill|path|choice|pick)|top (?:pick|choice|option)|help me (?:pick|choose|decide)|one (?:skill|path|option)(?:\s+(?:to|I should|first))?|first (?:skill|step|move))\b/i

export const ARTIFACT_SELECTION_FOLLOWUP_INSTRUCTION = `ARTIFACT SELECTION FOLLOW-UP (mandatory):
- Your prior reply in this session already delivered a structured artifact (table, inventory, ranked list, or comparable deliverable).
- Do NOT regenerate the full artifact, table, matrix, or inventory.
- Name ONE recommendation — at most two with a clear winner if the thinker asked to compare learn-vs-monetize paths.
- Justify in 2–4 graph-grounded sentences: why this one, why now, and the first concrete step.
- Reference prior options by name; do not rebuild the matrix or re-list every row.`

/** Thinker is narrowing from a structured artifact already delivered this session. */
export function isArtifactSelectionFollowUp(
  message: string,
  recentMessages?: SessionMessage[]
): boolean {
  const text = message.trim()
  if (!text || !recentMessages?.length) return false
  if (isLongFormRevisionRequest(text, recentMessages)) return false
  if (isLongFormDeliverableRequest(text)) return false
  if (!lastStructuredArtifactInThread(recentMessages)) return false
  if (!ARTIFACT_SELECTION_SIGNAL.test(text)) return false
  // Full re-rank / new inventory — not a single pick.
  if (
    /\b(rank|ranking|prioriti[sz]e|full (?:list|table|breakdown|inventory)|all (?:skills|options|paths)|every (?:skill|option))\b/i.test(
      text
    ) &&
    !/\b(best|one|which|pick|choose|focus|start with)\b/i.test(text)
  ) {
    return false
  }
  return true
}

/** Explicit analysis-grade request — triggers analysis_synthesis shape. */
export function isAnalysisRequest(message: string): boolean {
  return /\b(analy[sz]e|analysis|break(?:\s+this)?\s+down|map out|deep dive|diagnose|where is this fragile|what breaks first|pressure[- ]test the (?:whole|full|system)|stress[- ]test the (?:whole|full|system))\b/i.test(
    message
  )
}

/**
 * Which structured artifact form the room is asking for.
 * Used so Explorer emits structure in-body instead of only prose that offers it later.
 */
export type ArtifactRoomKind =
  | 'comparison'
  | 'framework'
  | 'timeline'
  | 'ranking'
  | 'inventory'
  | 'tradeoffs'
  | 'process'
  | 'general'

/**
 * Detect when the thinker's question needs an in-body artifact (table, matrix,
 * framework, timeline, ranked list, inventory, tradeoff board, process steps).
 * Comparative asks are one case — not the only case.
 */
export function detectArtifactRoom(message: string): ArtifactRoomKind | null {
  const text = message.trim()
  if (text.length < 28) return null

  // Short preference pivots and acknowledgements never need artifacts.
  if (isPreferencePivot(text)) return null

  // Very short casual turns without a clear structure cue stay prose-only.
  // Strong artifact verbs can still unlock structure at short length.
  const hasExplicitArtifactVerb =
    /\b(rank|ranking|prioriti[sz]e|roadmap|timeline|framework|scorecard|inventory|catalogue|catalog|trade[- ]?offs?|pros?\s+and\s+cons?|step[- ]by[- ]step|playbook|matrix|table|checklist|rubric)\b/i.test(
      text
    )
  if (userWordCount(text) <= 12 && !text.includes('?') && !hasExplicitArtifactVerb) {
    return null
  }

  if (isComparativeArtifactRoom(text)) return 'comparison'
  if (isTradeoffArtifactRoom(text)) return 'tradeoffs'
  if (isTimelineArtifactRoom(text)) return 'timeline'
  if (isRankingArtifactRoom(text)) return 'ranking'
  if (isInventoryArtifactRoom(text)) return 'inventory'
  if (isProcessArtifactRoom(text)) return 'process'
  if (isFrameworkArtifactRoom(text)) return 'framework'
  if (isGeneralStructuredArtifactRoom(text)) return 'general'
  return null
}

/** True when Explorer should unlock artifact format and emit structure in-body. */
export function needsInBodyArtifact(message: string): boolean {
  return detectArtifactRoom(message) != null
}

/**
 * @deprecated Prefer detectArtifactRoom / needsInBodyArtifact — comparative is one artifact room.
 */
export function isComparativeRequest(message: string): boolean {
  return detectArtifactRoom(message) === 'comparison'
}

function isComparativeArtifactRoom(text: string): boolean {
  const hasCompareSignal =
    /\b(versus|vs\.?|compared to|compare|comparison|relative to|against)\b/i.test(text) ||
    /\b(how many|how much|supply|demand|need|needed|shortage|gap|ratio)\b/i.test(text) ||
    /\b(trajectory|projection|forecast|outlook|trend)\b/i.test(text) ||
    /\b(by|in|through)\s+20\d{2}\b/i.test(text) ||
    /20\d{2}\s*[,/–—-]\s*20\d{2}/.test(text) ||
    /\b(now|today|currently).{0,40}\b(need|should|versus|vs\.?)\b/i.test(text)

  if (!hasCompareSignal) return false

  const entityCue =
    /\b(doctors?|engineers?|lawyers?|teachers?|nurses?|professionals?|roles?|jobs?|sectors?|industries?|categories|cohorts?|segments?|options?|scenarios?|paths?|models?|markets?|countries|states|cities|regions?)\b/i.test(
      text
    ) ||
    (text.match(/,/g) ?? []).length >= 2 ||
    /\b\w+\s+or\s+\w+\s+or\s+\w+\b/i.test(text) ||
    /\b(and|,)\s+\w+(\s+\w+)?\s+(and|,)\s+\w+/i.test(text)

  const multiHorizon =
    (text.match(/20\d{2}/g) ?? []).length >= 2 ||
    /\b(short[- ]term|medium[- ]term|long[- ]term|near[- ]term|over time|next (?:5|10|15|20) years)\b/i.test(
      text
    )

  const multiAxis =
    /\b(2\s*[x×]\s*2|matrix|grid|table|across (?:both|dimensions|axes)|on one axis|on the other)\b/i.test(
      text
    )

  return entityCue || multiHorizon || multiAxis
}

function isTradeoffArtifactRoom(text: string): boolean {
  return (
    /\b(trade[- ]?offs?|pros?\s+and\s+cons?|advantages?\s+and\s+disadvantages?|costs?\s+and\s+benefits?|upside\s+and\s+downside)\b/i.test(
      text
    ) ||
    (/\b(should i|do i|which|either|or)\b/i.test(text) &&
      /\b(risk|benefit|cost|downside|upside|constraint)\b/i.test(text) &&
      userWordCount(text) >= 18)
  )
}

function isTimelineArtifactRoom(text: string): boolean {
  return (
    /\b(timeline|roadmap|milestones?|phased|phases?|sequence|sequencing|schedule|when should|in what order|over the next)\b/i.test(
      text
    ) ||
    (/\b(year|quarter|month|week)\s+\d/i.test(text) &&
      /\b(plan|build|rollout|launch|stage)\b/i.test(text))
  )
}

function isRankingArtifactRoom(text: string): boolean {
  return /\b(rank|ranking|prioriti[sz]e|priorit(?:y|ies)|top\s+\d+|order these|what (?:matters|comes) first|stack rank|most important)\b/i.test(
    text
  )
}

function isInventoryArtifactRoom(text: string): boolean {
  return (
    /\b(inventory|catalogue|catalog|audit|stock[- ]take|what (?:do|does) (?:we|i) (?:have|own|already)|list (?:all|out)|enumerate)\b/i.test(
      text
    ) ||
    (/\b(how many|what are (?:all|the))\b/i.test(text) &&
      /\b(types?|kinds?|categories|components?|pieces|parts|assets?|skills?)\b/i.test(text))
  )
}

function isProcessArtifactRoom(text: string): boolean {
  return (
    /\b(step[- ]by[- ]step|playbook|sop|operating procedure|workflow|process for|how (?:do|should|to) (?:i|we) (?:run|execute|implement|set up))\b/i.test(
      text
    ) ||
    (/\b(walk me through|take me through)\b/i.test(text) &&
      /\b(process|setup|implementation|launch|hiring|onboarding|fundraising)\b/i.test(text))
  )
}

function isFrameworkArtifactRoom(text: string): boolean {
  return (
    /\b(framework|mental model|taxonomy|schema|structure this|architecture for|operating model|scorecard|rubric|checklist)\b/i.test(
      text
    ) ||
    (/\b(how (?:should|do) (?:i|we) (?:think about|frame|structure|organize))\b/i.test(text) &&
      userWordCount(text) >= 16)
  )
}

function isGeneralStructuredArtifactRoom(text: string): boolean {
  // Explicit asks for structured output without naming a form.
  if (
    /\b(give me|show me|produce|generate|draft|build)\b/i.test(text) &&
    /\b(table|matrix|framework|outline|breakdown|scorecard|one[- ]pager|brief|map)\b/i.test(text)
  ) {
    return true
  }

  // Dense multi-part information asks that usually fail as pure prose.
  const multiPart =
    (text.match(/\b(and|or|,)\b/gi) ?? []).length >= 3 &&
    userWordCount(text) >= 35 &&
    (text.includes('?') ||
      /\b(what|how|where|which)\b/i.test(text))

  const informationDensity =
    /\b(numbers?|data|metrics?|evidence|capacities?|capabilities|headcount|workforce|pipeline|curriculum|regulation|policy)\b/i.test(
      text
    ) && userWordCount(text) >= 40

  return multiPart && informationDensity
}

export function artifactRoomInstruction(kind: ArtifactRoomKind): string {
  const common = `ROOM ARTIFACT (mandatory for this turn):
- Read the room: prose alone will under-serve this ask. Emit the structured artifact IN THIS REPLY — do not merely offer to build one later.
- Keep surrounding analysis conversational and graph-grounded.
- End on the completed artifact or its supported conclusion. Do not append a forced decision fork or meta-instructions.`

  switch (kind) {
    case 'comparison':
      return `${common}
- Form: markdown table or 2×2 / N×M matrix comparing entities, options, professions, or horizons across consistent dimensions.`
    case 'tradeoffs':
      return `${common}
- Form: tradeoff board or two-column markdown table (upside / downside, cost / benefit, keep / kill) with a clear recommendation row.`
    case 'timeline':
      return `${common}
- Form: phased timeline or roadmap (markdown table or numbered phases with dates/triggers).`
    case 'ranking':
      return `${common}
- Form: ranked list or priority table with the ranking criterion made explicit.`
    case 'inventory':
      return `${common}
- Form: inventory / catalogue table or structured list of what exists vs what is missing.`
    case 'process':
      return `${common}
- Form: numbered process / playbook with concrete steps the thinker can run.`
    case 'framework':
      return `${common}
- Form: named framework, taxonomy, or scorecard with labeled parts — not a vague verbal sketch.`
    default:
      return `${common}
- Form: whichever structure best fits (table, matrix, outline, scorecard, phased list). Choose the densest readable form.`
  }
}

/** Short preference / priority pivot — not an invitation to explore. */
export function isPreferencePivot(message: string): boolean {
  const trimmed = message.trim()
  const wordCount = userWordCount(trimmed)
  if (wordCount > 15 || trimmed.includes('?')) return false
  if (ARTIFACT_OR_EXPLORE_SIGNAL.test(trimmed)) return false
  // Structured artifact asks are not preference pivots — even if they say "prioritize".
  if (
    /\b(rank|ranking|roadmap|timeline|framework|scorecard|inventory|catalogue|catalog|trade[- ]?offs?|pros?\s+and\s+cons?|step[- ]by[- ]step|playbook|matrix|table|checklist|rubric|versus|vs\.?|compare)\b/i.test(
      trimmed
    )
  ) {
    return false
  }

  return (
    /\bi need both\b/i.test(trimmed) ||
    /\b(it is|it's)\s+both\b/i.test(trimmed) ||
    /\blooking\s+more\s+for\b/i.test(trimmed) ||
    /\b(but|though)\s+more\b/i.test(trimmed) ||
    /\bmore\s+.+\s+than\b/i.test(trimmed) ||
    /\bprioriti[sz]e\b/i.test(trimmed) ||
    /\bprefer\b/i.test(trimmed) ||
    (/\bmore\b/i.test(trimmed) &&
      (/\bless\b/i.test(trimmed) || /\bover\b/i.test(trimmed) || /\bnot\b/i.test(trimmed)))
  )
}

/**
 * Meta-instruction about reply length/format — not a new content request.
 * Must override misclassified deliver/artifact turns ("I need a shorter reply").
 */
export function isOutputLengthMetaAsk(message: string): boolean {
  const trimmed = message.trim()
  const wordCount = userWordCount(trimmed)
  if (!trimmed || wordCount > 15) return false
  // Keep real revision asks for long-form pieces on the deliver path.
  if (isLongFormDeliverableRequest(trimmed)) return false
  if (LONG_FORM_NOUN.test(trimmed) && LONG_FORM_VERB.test(trimmed)) return false

  if (/\btoo long\b/i.test(trimmed)) return true
  if (/\b(be|keep (it )?)\s*(more )?brief\b/i.test(trimmed)) return true
  if (/\bshort(er)?\s+(reply|response|answer|version)\b/i.test(trimmed)) return true
  if (
    /\b(shorter|brief(er)?|concise|tighter|less verbose|trim (it|this)|cut (it|this) down)\b/i.test(
      trimmed
    ) &&
    /\b(reply|response|answer|please|make|need|want|keep|one|it|this)\b/i.test(trimmed)
  ) {
    return true
  }
  return false
}

export function userWordCount(message: string): number {
  return message.trim().split(/\s+/).filter(Boolean).length
}

export function detectInputCalibration(
  message: string,
  personalizationShape: PersonalizationShape,
  substanceOverride: boolean,
  recentMessages?: SessionMessage[]
): InputCalibration {
  const word_count = userWordCount(message)
  const preference_pivot = isPreferencePivot(message)

  // Long-form copy must never inherit short-reply caps — the room is the deliverable.
  if (isLongFormDeliverableTurn(message, recentMessages)) {
    return { word_count, preference_pivot: false, tight_calibrated: false }
  }

  const tight_calibrated =
    personalizationShape === 'calibrated_reply' &&
    !substanceOverride &&
    (preference_pivot || word_count <= 15)

  return { word_count, preference_pivot, tight_calibrated }
}

/** Cap output length proportional to how much the thinker said. */
export function applyProportionalTokenCap(
  modeMaxTokens: number,
  calibration: InputCalibration
): number {
  if (!calibration.tight_calibrated) return modeMaxTokens

  const { word_count, preference_pivot } = calibration
  const perWord = preference_pivot ? 42 : 35
  const ceiling = preference_pivot ? 420 : 500
  const floor = preference_pivot ? 220 : 180

  return Math.min(modeMaxTokens, ceiling, Math.max(floor, word_count * perWord))
}

/** Tight cap for preference-pivot initiative turns — prevents explore-length drift and truncation. */
export function applyInitiativeTokenCap(
  maxTokens: number,
  requireInitiative: boolean,
  calibration: InputCalibration | null
): number {
  if (!requireInitiative || !calibration?.preference_pivot) return maxTokens
  return Math.min(maxTokens, CALIBRATED_INITIATIVE_TOKEN_CEILING)
}

export function responseWordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length
}

export function exceedsCalibratedInitiativeLimit(text: string): boolean {
  return responseWordCount(text) > CALIBRATED_INITIATIVE_WORD_LIMIT
}

export function looksTruncated(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return true
  return !/[.?!]["']?$/.test(trimmed)
}

export const CALIBRATED_INITIATIVE_WORD_LIMIT = 100
export const CALIBRATED_INITIATIVE_TOKEN_CEILING = 280

export const CALIBRATED_LENGTH_RETRY_INSTRUCTION = `LENGTH VIOLATION — prior draft was too long or incomplete. Rewrite in at most 100 words and at most 3 sentences. Answer the current request precisely. Finish the thought; omit forced novelty, questions, or forks. No paragraph breaks.`

export const CALIBRATED_INITIATIVE_REQUIRED = `CONCISE FOLLOW-THROUGH: Give the most useful supported response to the current message. A clarification, implication, precise reflection, or conclusion can be complete. Add a question or decision only when it is necessary.
HARD LENGTH: Maximum ${CALIBRATED_INITIATIVE_WORD_LIMIT} words. Maximum 3 sentences. No paragraph breaks. Complete the thought without inventing a third beat.`

export const CALIBRATED_SHARP_INSTRUCTION = `CALIBRATED SHARP REPLY: Match their length; do not match their vagueness.
ACCURATE RESPONSE: Respond to their actual meaning. Precise reflection or agreement is valid when warranted; avoid generic flattery. Do not invent novelty to avoid acknowledging a correct point.
- First: address their current choice, correction, or question.
- Beat 2 (optional): Sharpen the implication if beat 1 did not already carry it — specific to their graph, pilot, or constraint.
- Stop when the useful contribution is complete. No mandatory question, fork, stress test, or offer.
- Sharp means dense and particular. Brevity is not blandness. No filler, no preamble, no "here's the thing," no "clean priority."
- FORBIDDEN unless substance_override: belief arcs, "two months ago you logged", contradiction essays, positioning lectures, headers, bullets, bold.
- Do not reopen dormant graph threads before the first move lands.`
