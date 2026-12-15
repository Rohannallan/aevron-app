/**
 * Decision 1's "floor rule" layer (Phase 1).
 *
 * Sonnet holds `web_search` natively now and decides for itself, mid-stream,
 * whether to call it (see app/agents/explorer.ts). This module does NOT gate
 * that access — it is always available. What it does instead is match a
 * small set of deterministic text patterns on the raw current-message text
 * and turn them into mandatory instruction strings that get folded into the
 * turn's system-prompt additions, so specific phrasings reliably force or
 * suppress verification instead of depending entirely on Sonnet's own
 * judgment call by call.
 *
 * Recency words in ordinary speech ("right now I want X") are not a request
 * for a live figure. Only an explicit "check the latest" override, or recency
 * combined with a fact-shape (a number, "how many/how much", or a asked-for
 * metric), may force verification. Conversational tense must not buffer or
 * withhold the turn.
 *
 * `matchedClaimText` doubles as a temporary claim-cache key (Phase 1 only —
 * see explorer-claim-cache.ts). It is superseded once Phase 2 introduces the
 * structured entity/metric/period `groundings` tuple Sonnet will emit
 * directly; do not treat this plain-text key as the final scheme.
 */

import { CALC_MANDATORY_INSTRUCTION } from '@/lib/calc/tool'

export type ResearchFloorResult = {
  /** Mandatory instruction strings to fold into this turn's system prompt additions. */
  instructions: string[]
  /** True when a FORCE_VERIFY rule (including the "check the latest" OVERRIDE) fired. */
  forceVerify: boolean
  /** True when the OVERRIDE "don't look anything up" fired — suppresses all verification/search instructions this turn. */
  suppressAll: boolean
  /** True when the OVERRIDE "check the latest" fired — bypass the claim cache entirely (always search fresh). */
  cacheBypass: boolean
  /** Phase-1 temporary cache key: the plain text of the FORCE_VERIFY-matched claim, or the whole message for an OVERRIDE force. */
  matchedClaimText: string | null
  /** True when the message is about the thinker's own graph/history, not the world — routes to the existing retrieveRelevantIdeas path, never to FORCE_VERIFY. */
  isGraphHistoryClaim: boolean
  /**
   * Phase 3: true when the message calls for arithmetic (percentage/growth/
   * compound/ratio language, or an explicit numeric comparison) — Sonnet
   * must use the `calculate` tool rather than computing inline. Orthogonal
   * to forceVerify/suppressAll/isGraphHistoryClaim: it is computed once and
   * its instruction is appended to whichever branch below fires, since
   * calculation and web-verification are independent concerns. In
   * explorer.ts, calcRequired is also an independent trigger for
   * floorGatedTurn (forces buffer_generation) — see Part D's plan notes.
   */
  calcRequired: boolean
}

// ─── Graph-history vs. world claims ────────────────────────────────────────
// "Didn't I already say X" is a question about this thinker's own prior
// output, answered by retrieval over their graph — not a claim about the
// world that warrants a live web search.
const GRAPH_HISTORY_RE =
  /\b(didn'?t i (already|before)|have i (said|mentioned|written|talked about|brought (this|that) up)( before)?|did i (already )?(say|mention|write|note) (that|this)|as i (said|mentioned) (before|earlier|previously))\b/i

// ─── OVERRIDE — highest priority, short-circuits everything else ──────────
const OVERRIDE_SUPPRESS_RE =
  /\b(don'?t|do not|no need to) (look (anything |that )?up|search( (the|for) web)?|go verify|check (that|this|it) online)\b/i
const OVERRIDE_FORCE_RE =
  /\b(check|verify|confirm|look up|pull) (the |for )?(latest|current|newest|most recent)\b/i

// ─── FORCE_VERIFY sub-checks ────────────────────────────────────────────────
const RECENCY_RE = /\b(latest|current(ly)?|today|right now|as of (now|today)|recent(ly)?)\b/i
const RECENCY_METRIC_RE =
  /\b(rate|price|figure|percent(?:age)?|headcount|unemployment|gdp|cagr|revenue|valuation|market cap|market share)\b/i
const RECENCY_QUANTITY_ASK_RE = /\b(how many|how much)\b/i
const RECENCY_QUESTION_RE = /\b(what|which|how|what's)\b|\?/i
const REVERIFY_RE = /\b(is that still|did that change|has that changed|still (true|accurate|the case)|any updates? on)\b/i
const NUMBER_RE = /\b\d[\d,]*(\.\d+)?%?\b/
// Counting phrases ("2 more startups", "3 other ideas") are not measured
// metrics bound to an entity — matching them as FORCE_VERIFY forces
// buffer_generation + the verification gate (explorer.ts), which is a
// multi-minute failure mode for creative/writing asks.
const CASUAL_COUNT_RE = /\b\d[\d,]*(\.\d+)?\s+(more|other|additional|extra|further)\b/gi
// A capitalized token — a crude "bound to a named entity" signal. Heuristic
// only, per Decision 1 (no real entity resolution). Deliberately not
// restricted to non-sentence-initial position: "Tesla delivered 500,000
// vehicles" is the single most common real-world phrasing this needs to
// catch, and it puts the entity first. False positives are costly now
// (forceVerify → buffered gate), so pair with hasClaimBoundNumber below.
const ENTITY_TOKEN_RE = /[A-Z][a-zA-Z]{2,}/
// Named companies/users attributed as customers/clients — independent of
// whether a number co-occurs. Catches "Paytm, MakeMyTrip, ServiceNow are
// already running on it" which the entity+number rule misses entirely.
// Deliberately omits bare "using" (common in "write a post using X") — keep
// "uses" / "is|are using" / customer-list phrasing instead.
const CUSTOMER_ATTRIBUTION_RE =
  /\b((already )?running on|runs? on|powered by|customers? (include|are|of)|clients? (include|are|of)|users? (include|are)|used by|uses|(is|are) using|adopted by|deployed (at|by|with|on)|in production (at|with|for)|live (at|with|on)|are (already )?(customers?|clients?|users?)|is a (customer|client|user))\b/i

// ─── SUPPRESS — creative / non-assertive framing (checked before FORCE_VERIFY)
// "Let's take X and write a post" is example-picking, not a world claim.
const HYPOTHETICAL_RE =
  /\b(let'?s (say|take)|suppose|hypothetically|imagine if|what if|for (the sake of )?argument)\b/i
const FIRST_PERSON_RE = /\b(i'?ve?|i'?m|i|my|me|we'?ve?|we|our)\b/i

/** Model-class labels ("7B", "70B") are not measured world figures. */
const MODEL_CLASS_RE = /\b\d{1,2}B\b/gi

/** True when `text` still has a number after stripping casual counts and model-class labels. */
function hasClaimBoundNumber(text: string): boolean {
  return NUMBER_RE.test(text.replace(CASUAL_COUNT_RE, ' ').replace(MODEL_CLASS_RE, ' '))
}

/** True when recency is attached to a live-fact ask, not present-tense framing. */
function recencyRequestsLiveFact(text: string): boolean {
  if (!RECENCY_RE.test(text)) return false
  if (hasClaimBoundNumber(text)) return true
  if (RECENCY_QUANTITY_ASK_RE.test(text)) return true
  return RECENCY_METRIC_RE.test(text) && RECENCY_QUESTION_RE.test(text)
}

// ─── CALC_REQUIRED (Phase 3) — orthogonal to everything above ─────────────
// Two independent shapes: percentage/growth/compound/ratio language, or an
// explicit numeric "vs"/"versus" comparison. Deliberately does NOT match a
// bare "N to M" — "3 to 5 pm" / "pages 10 to 20" are extremely common,
// non-arithmetic phrasings that would over-trigger buffer_generation
// (calcRequired forces it, unlike the harmless-nudge cost of a false
// positive on tool *availability*, which is unconditional regardless).
const CALC_TRIGGER_LANGUAGE_RE =
  /\b(percentage|percent) (change|growth|increase|decrease)\b|\bcompound(ed)? (growth|annual growth|interest)\b|\bCAGR\b|\bgrowth rate\b|\bratio (of|between)\b/i
const CALC_TRIGGER_COMPARISON_RE = /\d[\d,]*(\.\d+)?%?\s*(vs\.?|versus)\s*\d[\d,]*(\.\d+)?%?/i

const CALC_REQUIRED_INSTRUCTION = CALC_MANDATORY_INSTRUCTION

function hasCalcTrigger(message: string): boolean {
  return CALC_TRIGGER_LANGUAGE_RE.test(message) || CALC_TRIGGER_COMPARISON_RE.test(message)
}

/** Appends CALC_REQUIRED_INSTRUCTION to `instructions` when calcRequired — used at every return site below so calculation and web-verification instructions compose regardless of which branch fires. */
function withCalcInstruction(instructions: string[], calcRequired: boolean): string[] {
  return calcRequired ? [...instructions, CALC_REQUIRED_INSTRUCTION] : instructions
}

function splitSentences(message: string): string[] {
  return message
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

export function evaluateResearchFloor(currentMessage: string): ResearchFloorResult {
  const message = currentMessage.trim()
  const isGraphHistoryClaim = GRAPH_HISTORY_RE.test(message)
  const calcRequired = hasCalcTrigger(message)

  const empty = (): ResearchFloorResult => ({
    instructions: withCalcInstruction([], calcRequired),
    forceVerify: false,
    suppressAll: false,
    cacheBypass: false,
    matchedClaimText: null,
    isGraphHistoryClaim,
    calcRequired,
  })

  if (!message) return empty()

  // OVERRIDE — checked regardless of graph-history routing, highest priority.
  if (OVERRIDE_SUPPRESS_RE.test(message)) {
    return {
      instructions: withCalcInstruction([], calcRequired),
      forceVerify: false,
      suppressAll: true,
      cacheBypass: false,
      matchedClaimText: null,
      isGraphHistoryClaim,
      calcRequired,
    }
  }
  if (OVERRIDE_FORCE_RE.test(message)) {
    return {
      instructions: withCalcInstruction(
        [
          'MANDATORY VERIFICATION (explicit override — "check the latest"): call web_search now for the fact in question before answering. Do not rely on cached or memorized figures.',
        ],
        calcRequired
      ),
      forceVerify: true,
      suppressAll: false,
      cacheBypass: true,
      matchedClaimText: message,
      isGraphHistoryClaim,
      calcRequired,
    }
  }

  // Derivations are checked through premises and proof, not through web
  // recency heuristics triggered by a theorem name, numeral, or comparison.
  const mathematicalInquiry = /\b(prove|proof|lemma|theorem|corollary|axiom|bijection|eigenvalue|manifold|topolog(?:y|ical)|quantifier)\b/i.test(message)
  const externalResearch = /\b(search|look up|latest|published|publication|citation|paper|researchers?|discovered|announced|benchmark|market|revenue)\b/i.test(message)
  if (mathematicalInquiry && !externalResearch) {
    return {
      ...empty(),
      instructions: withCalcInstruction([
        'MATHEMATICAL REASONING: establish the result from definitions, assumptions, and explicit steps. A theorem name or comparison is not a request for a web fact. Do not claim a proof is complete unless each implication follows; name any remaining gap precisely.',
      ], calcRequired),
    }
  }

  // Graph-history claims never reach FORCE_VERIFY matching — they route to
  // the existing retrieveRelevantIdeas path instead (see explorer.ts, which
  // runs that retrieval unconditionally every turn regardless of this flag).
  if (!isGraphHistoryClaim) {
    const sentences = splitSentences(message)

    // Hypothetical / example-picking framing — checked before FORCE_VERIFY so
    // "Let's take Sarvam and 2 more startups to write a LinkedIn post" does
    // not trip entity+number buffering (that path used to ship a generic
    // client error after a multi-minute gate regenerate).
    if (HYPOTHETICAL_RE.test(message)) {
      return {
        instructions: withCalcInstruction(
          [
            'Do not call web_search for this turn — the thinker is exploring a hypothetical, not asserting a verifiable claim.',
          ],
          calcRequired
        ),
        forceVerify: false,
        suppressAll: true,
        cacheBypass: false,
        matchedClaimText: null,
        isGraphHistoryClaim,
        calcRequired,
      }
    }

    const instructions: string[] = []
    let matchedClaimText: string | null = null

    const entitySentence = sentences.find(
      (s) => hasClaimBoundNumber(s) && ENTITY_TOKEN_RE.test(s)
    )
    if (entitySentence) {
      instructions.push(
        `MANDATORY VERIFICATION: the claim "${entitySentence}" binds a number to a named entity — call web_search to confirm the current figure before treating it as fact.`
      )
      matchedClaimText = entitySentence
    }
    // Distinct claim shape from entity+number: named entities attributed as
    // customers/users/clients with no quantity required.
    const customerSentence = sentences.find(
      (s) => CUSTOMER_ATTRIBUTION_RE.test(s) && ENTITY_TOKEN_RE.test(s)
    )
    if (customerSentence) {
      instructions.push(
        `MANDATORY VERIFICATION: the claim "${customerSentence}" names specific companies or users as customers/clients — call web_search to confirm that attribution before treating it as fact.`
      )
      matchedClaimText = matchedClaimText ?? customerSentence
    }
    const recencyFactSentence = sentences.find((s) => recencyRequestsLiveFact(s))
      ?? (recencyRequestsLiveFact(message) ? message : null)
    if (recencyFactSentence) {
      instructions.push(
        'MANDATORY VERIFICATION: the thinker asked for a current figure — call web_search to confirm the up-to-date value, do not answer that figure from memory. Present-tense wording alone is not a request to look something up.'
      )
      matchedClaimText = matchedClaimText ?? recencyFactSentence
    }
    if (REVERIFY_RE.test(message)) {
      instructions.push(
        'MANDATORY VERIFICATION: the thinker is explicitly asking you to re-verify a prior fact ("is that still / did that change") — call web_search, do not assume the earlier answer still holds.'
      )
      matchedClaimText = matchedClaimText ?? sentences.find((s) => REVERIFY_RE.test(s)) ?? message
    }

    if (instructions.length > 0) {
      return {
        instructions: withCalcInstruction(instructions, calcRequired),
        forceVerify: true,
        suppressAll: false,
        cacheBypass: false,
        matchedClaimText,
        isGraphHistoryClaim,
        calcRequired,
      }
    }

    const autobiographicalSentence = sentences.find(
      (s) => hasClaimBoundNumber(s) && FIRST_PERSON_RE.test(s) && !ENTITY_TOKEN_RE.test(s)
    )
    if (autobiographicalSentence) {
      return {
        instructions: withCalcInstruction(
          [
            'Do not call web_search for this turn — the number is autobiographical (about the thinker, not an external entity).',
          ],
          calcRequired
        ),
        forceVerify: false,
        suppressAll: true,
        cacheBypass: false,
        matchedClaimText: null,
        isGraphHistoryClaim,
        calcRequired,
      }
    }
  }

  return empty()
}
