import {
  GRAPH_NARRATIVE_CONNECTION_FLOOR,
  type GraphContext,
} from '@/lib/agents/graph-retrieval'
import { withFinanceSearchHardening } from '@/lib/agents/finance-domain'

/**
 * Advisor evidence triage — fixed order every run:
 * T1 own graph history (mandatory first — anchor the call)
 * T2 internal logical reasoning (always)
 * T3 external verifiable facts (only if decision hinges on checkable external fact)
 * T4 domain-standard frameworks (only if T1–3 leave a gap)
 *
 * Exit constraint unlike Analyst: MUST end on recommendation (yes/no/not_yet/reframe).
 */

export type AdvisorTierPlan = {
  tier1_has_history: boolean
  tier3_eligible: boolean
  /** Reflex/anticipation/transfer mechanism — Tier 3 should search sports-science literature. */
  tier3_mechanism_claim: boolean
  tier3_search_attempted: boolean
  tier3_has_material: boolean
  tier4_available: boolean
}

const STOPWORDS = new Set([
  'should', 'would', 'could', 'about', 'there', 'their', 'these', 'those',
  'which', 'where', 'when', 'what', 'this', 'that', 'with', 'from', 'have',
  'been', 'being', 'does', 'make', 'good', 'idea', 'worth',
])

/** Judgment / selection decisions — Tier 3 stays off unless fact-dependent override. */
const JUDGMENT_DECISION_PATTERN =
  /\b(should i|should we|who should|pick|bench|lineup|start \w+|worth pursuing|worth it|good idea to|raise now|hire|fire|quit|leave|accept the offer|go with|choose between)\b/i

/** Decision explicitly hinges on a verifiable external fact — Tier 3 on. */
const FACT_DEPENDENT_DECISION_PATTERN =
  /\b(does this rule|does the rule|is this (deadline|date|requirement|regulation|law|policy|eligible|allowed|permitted|still valid|still apply|actually apply)|what (is|are) the (current|new|latest) (rule|regulation|requirement|deadline|policy|rate|limit)|under the (new|current) (law|regulation|policy|rule)|before the deadline|regulatory|compliance|legal(ly)?\s+(allowed|permitted|required)|am i (eligible|qualified|allowed))\b/i

/** Timing or market facts that gate the decision — Tier 3 on. */
const TIMING_FACT_PATTERN =
  /\b(current (market|rate|interest|valuation|regime)|interest rates|market conditions|right time to (raise|sell|buy|launch)|what (is|are) the (current|latest) (rate|rates|price|prices))\b/i

/** Training/mechanism claims — reframe may depend on verifiable sports-science distinction. */
const MECHANISM_CLAIM_PATTERN =
  /\b(reaction time|reflex training|reflex\b|reaction training|anticipation training|perceptual.cognitive|transfer of training|transfer.of.training|f1.?style|formula one|\bf1\b|neuro.?motor|speed training|pattern recognition training|muscle.?mind|coordination training|high.?intens(e|ive)|intensive training|stimulus response|response speed|anticipatory reading|improve.*reaction|reaction.*improve)\b/i

/** Capture is about a training/intervention plan — graph mechanism neighbors can trigger Tier 3. */
const INTERVENTION_CAPTURE_PATTERN =
  /\b(training|drill|protocol|planning|program|intervention|reflex|reaction|f1|intensity|conditioning)\b/i

/** Coaching/process explanation — "we're teaching it wrong". */
const DRILL_DESIGN_PATTERN =
  /\b(drill design|how we'?re setting up|setting up that drill|coaching process|trained.?in error|that drill rather than|setup that drill|how we'?re drilling)\b/i

/** Player-cognition explanation — individual deficit. */
const PLAYER_DEFICIT_PATTERN =
  /\b(cannot read|can'?t read|game sense|pattern recognition|anticipat|read and react|individual (issue|deficit|player)|approaching them and pressing)\b/i

function narrativeEligibleIdeas(graphContext: GraphContext) {
  return graphContext.relevant_ideas.filter(
    (i) => i.relevance_score >= GRAPH_NARRATIVE_CONNECTION_FLOOR
  )
}

function sharesSubjectMatter(focalContent: string, priorContent: string): boolean {
  const prior = priorContent.toLowerCase()
  const tokens = focalContent
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w))
  return tokens.some((t) => prior.includes(t))
}

export function hasAdvisorTier1History(
  graphContext: GraphContext,
  captureContent: string
): boolean {
  const focal = graphContext.focal_idea
  if (!focal) return false

  for (const idea of narrativeEligibleIdeas(graphContext)) {
    if (idea.id === focal.id) continue

    const focalThemes = new Set(focal.themes ?? [])
    const sharedThemes = idea.themes.filter((t) => focalThemes.has(t))
    if (sharedThemes.length >= 1) return true

    if (sharesSubjectMatter(focal.raw_content, idea.raw_content)) return true
    if (sharesSubjectMatter(captureContent, idea.raw_content)) return true
  }

  return false
}

export function hasMechanismClaimInText(text: string): boolean {
  return MECHANISM_CLAIM_PATTERN.test(text)
}

function graphHasMechanismClaim(graphContext: GraphContext): boolean {
  const focal = graphContext.focal_idea
  if (focal && hasMechanismClaimInText(focal.raw_content)) return true
  for (const idea of narrativeEligibleIdeas(graphContext)) {
    if (hasMechanismClaimInText(idea.raw_content)) return true
  }
  for (const edge of graphContext.strong_edges) {
    if (edge.insight && hasMechanismClaimInText(edge.insight)) return true
  }
  return false
}

/** Tier 3: checkable external fact OR mechanism claim the reframe depends on. */
export function isAdvisorTier3Eligible(
  captureContent: string,
  graphContext?: GraphContext
): boolean {
  if (FACT_DEPENDENT_DECISION_PATTERN.test(captureContent)) return true
  if (TIMING_FACT_PATTERN.test(captureContent)) return true
  if (hasMechanismClaimInText(captureContent)) return true
  if (
    graphContext &&
    INTERVENTION_CAPTURE_PATTERN.test(captureContent) &&
    graphHasMechanismClaim(graphContext)
  ) {
    return true
  }

  if (JUDGMENT_DECISION_PATTERN.test(captureContent)) return false

  return false
}

export function isAdvisorMechanismTier3Claim(
  captureContent: string,
  graphContext?: GraphContext
): boolean {
  if (hasMechanismClaimInText(captureContent)) return true
  if (
    graphContext &&
    INTERVENTION_CAPTURE_PATTERN.test(captureContent) &&
    graphHasMechanismClaim(graphContext)
  ) {
    return true
  }
  return false
}

/** Hint when graph holds structurally different causal frames — inject into prompt. */
export function buildCompetingExplanationsHint(
  graphContext: GraphContext,
  captureContent: string
): string | null {
  let hasDrillDesign = DRILL_DESIGN_PATTERN.test(captureContent)
  let hasPlayerDeficit = PLAYER_DEFICIT_PATTERN.test(captureContent)

  for (const idea of narrativeEligibleIdeas(graphContext)) {
    if (DRILL_DESIGN_PATTERN.test(idea.raw_content)) hasDrillDesign = true
    if (PLAYER_DEFICIT_PATTERN.test(idea.raw_content)) hasPlayerDeficit = true
  }

  if (hasDrillDesign && hasPlayerDeficit) {
    return `COMPETING CAUSAL FRAMES in graph — do NOT merge into one tidy binary:
1. Process/drill-design: the setup or coaching intervention may be wrong ("teaching it wrong").
2. Player-cognition: individual anticipatory / pattern-reading deficit ("they can't read the game").
These are NOT the same claim. If drill design is flawed, BOTH reflex-speed training AND anticipation training may fail — players get drilled into the wrong response either way.
Populate competing_explanations with each frame explicitly. Do not fold drill-design into "anticipation" without saying so. Rule out or rank paths before reframing.`
  }

  if (hasDrillDesign) {
    return `Drill-design hypothesis present in graph — hold it as a competing explanation to individual player-deficit framing until observation rules it out. Include in competing_explanations if applicable.`
  }

  return null
}

export function buildAdvisorTierPlan(
  graphContext: GraphContext,
  captureContent: string,
  domainFrame: string | null | undefined,
  tier3: { attempted: boolean; hasMaterial: boolean }
): AdvisorTierPlan {
  const tier3Eligible = isAdvisorTier3Eligible(captureContent, graphContext)
  return {
    tier1_has_history: hasAdvisorTier1History(graphContext, captureContent),
    tier3_eligible: tier3Eligible,
    tier3_mechanism_claim: isAdvisorMechanismTier3Claim(captureContent, graphContext),
    tier3_search_attempted: tier3.attempted,
    tier3_has_material: tier3.hasMaterial,
    tier4_available: Boolean(domainFrame?.trim()),
  }
}

export function buildAdvisorTier1StatusBlock(
  graphContext: GraphContext,
  captureContent: string
): string {
  const hasHistory = hasAdvisorTier1History(graphContext, captureContent)
  const focal = graphContext.focal_idea

  if (!hasHistory) {
    return `TIER 1 — OWN GRAPH HISTORY: none on this decision thread.
Surface that plainly in context_from_thinking. Proceed to Tier 2 (and Tier 3 only if eligible). Do not invent prior captures or import population advice to fill the gap.`
  }

  const snippets = narrativeEligibleIdeas(graphContext)
    .filter((i) => i.id !== focal?.id)
    .slice(0, 5)
    .map((i) => `- "${i.raw_content.slice(0, 120)}${i.raw_content.length > 120 ? '…' : ''}"`)
    .join('\n')

  return `TIER 1 — OWN GRAPH HISTORY: present — anchor context_from_thinking and recommendation here FIRST.
Relevant prior captures (≥${(GRAPH_NARRATIVE_CONNECTION_FLOOR * 100).toFixed(0)}% connection strength):
${snippets || '(see graph context above)'}
The thinker's own notes on this situation outweigh generic external advice. Name contradictions in their captures if present.`
}

export function buildAdvisorTierTriageInstructions(plan: AdvisorTierPlan): string {
  const tier3Block = !plan.tier3_eligible
    ? `TIER 3 — EXTERNAL VERIFIABLE FACTS: not eligible — judgment call grounded in graph + reasoning.
Do NOT run population studies, practitioner wisdom, or generic decision frameworks from memory.
Set external_sources_used=false. Leave external_evidence.what_works, what_fails, and conditions as empty strings ("").
Do NOT put graph reasoning or Tier 2 tradeoffs in external_evidence — those belong in context_from_thinking, tension, and recommendation_reasoning.`
    : plan.tier3_has_material
      ? plan.tier3_mechanism_claim
        ? `TIER 3 — MECHANISM / TRANSFER LITERATURE: eligible; search returned material this turn.
This is NOT a coaching judgment call — the reflex-vs-anticipation / transfer-of-training distinction is checkable in sports science.
Use ONLY facts from the EXTERNAL REFERENCES block below — never from training memory.
You MUST cite retrieved material in recommendation_reasoning and external_evidence when it bears on whether F1-style reflex training transfers to team-sport anticipatory decision-making.
Set external_sources_used=true. Do NOT write "unverified by Tier 3" — search ran and returned material.`
        : `TIER 3 — EXTERNAL VERIFIABLE FACTS: eligible; search ran this turn.
Use ONLY facts from the EXTERNAL REFERENCES block below — never from training memory.
For mechanism/training-transfer claims: verify or hedge the distinction — do not present as settled if retrieval is mixed.
Set external_sources_used=true only if you actually used retrieved material.
Populate external_evidence from retrieved facts only.`
      : plan.tier3_search_attempted
        ? `TIER 3 — EXTERNAL VERIFIABLE FACTS: eligible; search was attempted but returned thin/no usable material this turn.
Do not invent literature, studies, or practitioner claims from memory.
Do NOT write "unverified by Tier 3" as if skipping search was correct — say "Tier 3 search attempted; retrieval thin this turn" in evidence_basis.
Set external_sources_used=false. Leave external_evidence fields empty. Recommendation may be not_yet pending external verification.`
        : `TIER 3 — EXTERNAL VERIFIABLE FACTS: eligible but search did not run or failed.
Do not present specific external facts from memory. State that live verification was unavailable this turn.`

  const tier4Block = plan.tier4_available
    ? `TIER 4 — DOMAIN FRAMEWORKS: available via domain_frame — invoke ONLY if Tiers 1–3 leave a real gap AFTER exhausting graph history.
Use as fallback tradeoff framing — never as opening authority, never with fake citations. Never before Tier 1.`
    : `TIER 4 — DOMAIN FRAMEWORKS: domain_frame unset — use only Tiers 1–3.`

  return `ADVISOR EVIDENCE TRIAGE — run in this fixed order every time:

TIER 1 — OWN GRAPH HISTORY: mandatory first (status below). Stress-test the decision against what this thinker already captured before any external material.
TIER 2 — INTERNAL LOGICAL REASONING: always run. Weigh tradeoffs, contradictions, and implications in what they wrote — no citation needed.
${tier3Block}
${tier4Block}

COMMIT-TO-CALL (non-negotiable exit constraint):
- You MUST output recommendation: yes, no, not_yet, or reframe. Never stop at diagnosis or open questions.
- not_yet IS a committed call — specify exactly what must change before yes.
- reframe IS a committed call — name the right question and why the original framing fails.
- Do not present options without picking one. The thinker came for a call.

COMPETING EXPLANATIONS (when graph offers them):
- When prior captures offer structurally different causal models (e.g. drill-design/process vs player-cognition vs speed-of-execution), list each in context_from_thinking.competing_explanations.
- Do NOT collapse distinct hypotheses into one clean binary without naming what you merged and what you dropped.
- A drill-design flaw falsifies both "train reflex speed" AND "train anticipation" — name that if relevant.
- Pick a reframe only after comparing paths; say which path your call rests on and which remain live.

ANTI-REDUNDANCY (each section adds new information):
- pattern: cross-capture pattern only — not the call itself.
- competing_explanations: distinct causal frames — not restated pattern.
- tension: where frames or facts pull apart — not the recommendation.
- recommendation_reasoning: synthesised call — do NOT repeat pattern, tension, or what_to_find_out_first verbatim.
- what_to_find_out_first: one concrete observation/test — must differ in substance from recommendation_reasoning (action vs rationale).

CONFIDENCE / DISCLOSURE:
- Set tiers_used and evidence_basis to reflect which tiers had real material.
- NEVER write "high confidence" on a reframe when only Tiers 1+2 fired AND the pivot rests on a contested mechanism claim without Tier 3 verification.
- NEVER write "unverified by Tier 3" when tier3_has_material is true — use what retrieval returned.
- Tier 3 mechanism material present → cite it; confidence may rise only where retrieval supports the distinction. Mixed retrieval → hedge explicitly.
- Tier 2 only + mechanism claim unverified → use "medium" or "contingent" confidence and name what remains unverified.
- Equal graph connection scores do NOT mean equally valid causal explanations — weigh by fit to this decision.

GRAPH NEIGHBORS (≥${(GRAPH_NARRATIVE_CONNECTION_FLOOR * 100).toFixed(0)}% strength only):
- Only cite connections at or above the narrative floor in context_from_thinking.relevant_captures.
- Weak peripheral ties are withheld — do not force cross-domain bridges into the recommendation.`
}

export function buildAdvisorTier3SearchPrompt(captureContent: string): string {
  if (hasMechanismClaimInText(captureContent)) {
    return `Search sports-science and motor-learning literature for training-mechanism distinctions relevant to this coaching decision.

Decision / plan: "${captureContent}"

Find checkable evidence on:
1. Reaction-time / simple reflex training vs perceptual-cognitive / anticipation training — are these distinct mechanisms in team sports?
2. Transfer-of-training specificity — does isolated reflex-speed training (e.g. F1-style, known-stimulus protocols) transfer to novel in-game anticipatory decision-making on a football pitch?
3. Whether some reflex protocols use unpredictable stimuli and partially train anticipation — note if the clean binary is oversimplified
4. What conditions (if any) make reflex training appropriate vs when anticipation/perceptual training is indicated

Cite specific findings with caveats. Say explicitly if evidence is mixed or context-dependent. Facts only — no coaching recommendation.`
  }

  return withFinanceSearchHardening(
    `Verify the specific external fact(s) this decision depends on.

Decision: "${captureContent}"

Retrieve ONLY checkable facts relevant to the decision hinge:
1. Applicable rules, regulations, eligibility requirements, or deadlines
2. Current rates, market conditions, company results, or policy changes IF the decision explicitly depends on them
3. Factual status of claims the decision rests on

Provide specific verified facts with sources/timeframes. Say explicitly if unavailable.
Do not invent figures, studies, or practitioner opinions. Return facts only — no recommendation.`,
    captureContent
  )
}
