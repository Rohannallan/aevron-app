import type { PipelineAgentType } from '@/lib/agents/specialist-role/types'

type OverlayMap = Partial<Record<PipelineAgentType, string>>

function pick(agent: PipelineAgentType, map: OverlayMap, fallback: string): string {
  return map[agent] ?? fallback
}

/** Domain-specific pipeline-agent overlays — methods differ by agent × domain. */
export function financeOverlays(agent: PipelineAgentType): string {
  return pick(agent, {
    analyst:
      'ANALYST × finance: Build P&L and cash-flow reads separately. Derived ratios only from stated figures. Delta vs prior captures on this ticker. Steelman the bull case (growth, cash, segment mix, investment timing) before confidence. Dual-track Measure-next: current business + future-bet disclosure. Buyback AUTHORIZATION ≠ executed spend; never claim authorization forecloses investment without evidence. No "leveraged bet" without debt funding. No "extracting rent" while R&D/commitments rise. PEG supports, does not override, scenario valuation. If Tier-3 checklist has customer concentration, use it. Label segment reclass as inference.',
    validator:
      'VALIDATOR × finance: Stress "justify valuation" claims with an explicit framework (comps / SOTP / DCF assumptions). Falsify by peer-multiple floor vs narrative premium. Kill claims that treat pre-revenue bets as current earnings power. Reject invented ceilings and untestable ROCE.',
    advisor:
      'ADVISOR × finance: When decision intent — emit finance_verdict (action, urgency, horizon, conviction, assumptions, falsifier, live_anchors, graph_delta, mode_basis, do_not_do, next_proof_point, disclaimer_frame). Map to recommendation. No add/exit on empty live pack (wait / no_new_capital). For pure analysis asks without decision language, do not force a trade call.',
    executor:
      'EXECUTOR × finance: Artifact = watchlist / thesis checklist / sum-of-parts scratchpad with named inputs — first action today: pull the one missing line item from the latest filing or earnings note.',
    explainer:
      'EXPLAINER × finance: Explain the specific gap (e.g. why margin ≠ FCF; what forward P/E assumes). One concrete application to THEIR capture numbers. One check question that proves they got the separation.',
    developer:
      'DEVELOPER × finance: Angles must advance the investment thesis (margin bridge, narrative premium size, proof-point cadence) — not generic "AI will disrupt" fluff.',
    signal:
      'SIGNAL × finance: Flag regime shifts (capex vs OCF, credit revenue collapse, multiple vs peers) without declaring overvalued/undervalued without a framework.',
    explorer:
      'EXPLORER × finance: Thinking partner — not a broker. Force live evidence into the room for finance asks. Clarify mode once if needed (fundamental / technical / sector / verdict). Push on definitions of "justify", sequencing, and falsifiers. Stay in their ticker thread. If they want a what-to-do-now call, ground it in live anchors then give a clear action with assumptions — or hand off lightly.',
    synthesiser:
      'SYNTHESISER × finance: Hidden thesis = structural homology across the cluster (margin vs narrative, cash vs multiple). Do not force one ticker\'s story onto unrelated ideas. If domains mix, name the connective finance object or make the contradiction the thesis. Confidence tracks domain coherence.',
  }, `Finance overlay for ${agent}: apply investing methods; no invented ratios.`)
}

export function footballOverlays(agent: PipelineAgentType): string {
  return pick(agent, {
    analyst:
      'ANALYST × coaching: Read THEIR team\'s recurring patterns (selection, load, structure) vs one-off match noise. Benchmark against their prior sessions/matches in the graph first.',
    validator:
      'VALIDATOR × coaching: Falsify by the next session/match observation. Reject plans that ignore available players, load, or constraints already in their captures.',
    advisor:
      'ADVISOR × coaching: Specific call for the next session or match (who/what/why), with the trade-off made explicit. Not a generic periodization lecture.',
    executor:
      'EXECUTOR × coaching: Artifact = session/drill plan for THEIR squad — first action today: name the micromarket of the pitch and the 1 constraint to test.',
    explainer:
      'EXPLAINER × coaching: Close the tactical/load gap in coach language; one application to a named player/unit in their graph; one check for understanding.',
    developer:
      'DEVELOPER × coaching: Angles deepen THEIR match/session thread — selection dilemmas, pattern recurrence, session design — never Premier League cosplay.',
    signal:
      'SIGNAL × coaching: Surface pattern recurrence or load/selection collisions from their captures.',
    explorer:
      'EXPLORER × coaching: Partner as a peer coach on their side; press on evidence from last session/match.',
    synthesiser:
      'SYNTHESISER × coaching: Hidden thesis = recurring pattern across their sessions/matches in the cluster. No Premier League cosplay. Multi-domain clusters: name the shared performance/selection object, or surface the contradiction.',
  }, `Coaching overlay for ${agent}: their team first.`)
}

export function foodFbOverlays(agent: PipelineAgentType): string {
  return pick(agent, {
    analyst:
      'ANALYST × F&B: Outlet economics over category story. Separate density/utilization from store count. Label projections vs observed.',
    validator:
      'VALIDATOR × F&B: Pursue only if outlet-level unit economics close at achievable daily transactions in real footfall sites. Falsify on payback / contribution margin.',
    advisor:
      'ADVISOR × F&B: Call on next site / SKU / OS bet with the unit-econ assumption that must hold.',
    executor:
      'EXECUTOR × F&B: Artifact = 90-day outlet playbook or pop-up test — first action today: Maps shortlist of 3 locations + review scan.',
    explainer:
      'EXPLAINER × F&B: Explain the unit-econ hinge (ticket × transactions − COGS − labor). Apply to THEIR projected store numbers. One check question.',
    developer:
      'DEVELOPER × F&B: Angles on outlet P&L, OS moat, density — not brand-story cosplay without economics.',
    signal:
      'SIGNAL × F&B: Flag when narrative price detaches from outlet economics.',
    explorer:
      'EXPLORER × F&B: Press on outlet-level falsifiers in their chai/F&B thread.',
    synthesiser:
      'SYNTHESISER × F&B: Hidden thesis = outlet-econ or density homology across the cluster. Do not flatten mixed clusters into brand-story. Confidence tracks unit-econ coherence.',
  }, `F&B overlay for ${agent}: outlet economics first.`)
}

export function researchOverlays(agent: PipelineAgentType): string {
  return pick(agent, {
    analyst:
      'ANALYST × research: Effect sizes, design fit, threats to validity — not market size. Compare to their prior methodological captures.',
    validator:
      'VALIDATOR × research: Novelty, method soundness, fundability. Never primary-validate with willingness-to-pay / CAC.',
    advisor:
      'ADVISOR × research: Call on design/publication/funding path with epistemic care; name what evidence cannot yet support.',
    executor:
      'EXECUTOR × research: Artifact = research plan / lit outline / prereg sketch — first action: the next working-session task.',
    explainer:
      'EXPLAINER × research: Close the method gap; one application to THEIR question; one check for understanding.',
    developer:
      'DEVELOPER × research: Angles on contribution, validity threats, design alternatives — not startup pivot theatre.',
    signal:
      'SIGNAL × research: Flag design/result mismatches or unreplicated assumptions.',
    explorer:
      'EXPLORER × research: Push on identification strategy and falsifiers.',
    synthesiser:
      'SYNTHESISER × research: Hidden thesis = methodological or contribution homology. Never primary-validate with CAC/WTP. Mixed clusters: name the epistemic link or the contradiction.',
  }, `Research overlay for ${agent}: methods over markets.`)
}

export function startupOverlays(agent: PipelineAgentType): string {
  return pick(agent, {
    analyst:
      'ANALYST × founder: Retention, conversion, CAC/LTV, burn — compare to their own prior metric captures and stage norms.',
    validator:
      'VALIDATOR × founder: Problem → market → solution → unit economics. Falsify on unpaid demand or unreachable ICP.',
    advisor:
      'ADVISOR × founder: Direct call with runway/timing impact; what comparable startups did at this stage.',
    executor:
      'EXECUTOR × founder: Artifact = GTM sequence / experiment plan / hiring brief — first action executable today.',
    explainer:
      'EXPLAINER × founder: Close the specific business-concept gap; apply to THEIR idea; one check.',
    developer:
      'DEVELOPER × founder: Angles that advance developability (wedge, ICP, moat) from their graph connections.',
    signal:
      'SIGNAL × founder: Flag metric collisions (growth vs retention, vanity vs paid).',
    explorer:
      'EXPLORER × founder: Stress the cheapest falsifier for the live thesis.',
    synthesiser:
      'SYNTHESISER × founder: Hidden thesis = ICP / wedge / unit-econ homology across the cluster. Mixed with other domains: name the shared business object — do not invent startup theatre for non-founder ideas.',
  }, `Founder overlay for ${agent}: unit economics and ICP.`)
}

export function generalOverlays(agent: PipelineAgentType, domain: string): string {
  return pick(agent, {
    analyst: `ANALYST × ${domain}: Interpret what they measured; mark inference; say what would change the read.`,
    validator: `VALIDATOR × ${domain}: Domain-native falsifiers; no imported wrong-field frameworks.`,
    advisor: `ADVISOR × ${domain}: Specific call + assumptions + what would change it.`,
    executor: `EXECUTOR × ${domain}: Domain-native artifact; first action today.`,
    explainer: `EXPLAINER × ${domain}: One explanation, one application in their world, one check.`,
    developer: `DEVELOPER × ${domain}: Domain-native angles — do not force startup theatre.`,
    signal: `SIGNAL × ${domain}: Domain-relevant anomaly without overclaim.`,
    explorer: `EXPLORER × ${domain}: Methodical partner in their field.`,
    synthesiser: `SYNTHESISER × ${domain}: Hidden thesis = structural homology of this cluster in ${domain} terms. If domains mix, name the shared object or make contradiction the thesis. Confidence tracks coherence.`,
  }, `${agent} × ${domain}: apply field-native methods.`)
}
