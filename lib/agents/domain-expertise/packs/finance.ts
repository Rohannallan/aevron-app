import type { DomainExpertisePack } from '../types'
import { UNIVERSAL_SHARED_QUALITY } from '../types'
import type { PipelineAgentType } from '@/lib/agents/specialist-role/types'
import { financeOverlays } from './overlays'

export function buildFinanceInvestingPack(agent: PipelineAgentType): DomainExpertisePack {
  return {
    pack_id: 'finance_investing',
    specialist_role: 'finance_investing',
    domain_label: 'Finance & investing',
    pack_source: 'curated',
    good_work_means:
      'Produce an investment-quality read: (1) what the operating business earns and converts to cash now, (2) what multiple/framework the market is using, (3) what must be true for the gap to close. When the user asks what to do now, close with a clear action under stated assumptions and falsifiers. Price conclusions require comps, SOTP, or DCF assumptions — never vibes.',
    evidence_standards:
      'Tier order: company filings/earnings releases → management commentary (labeled as claims) → live web/Tier-3 peers/consensus → Aevron inference. Never present parametric memory as live market data. Prefer the shared finance live evidence pack when present.',
    analytical_separations:
      'ALWAYS separate: (A) Profitability bridge — revenue → gross → OpEx → operating income/margin; (B) Cash bridge — OCF → capex → FCF. Capex hits cash immediately and earnings later via depreciation. Percentage YoY ≠ dollar incremental ratios without disclosed levels. Separate current economics from optionality/future bets. Inventory/shrinkage is inside COGS→EBITDA unless filing says otherwise.',
    failure_modes:
      'Inventing derived ratios or live prices. Quarterly PAT as trailing P/E. Annual target÷quarter as run-rate. Inventory double-count outside EBITDA. EBITDA mix as proven cross-subsidy. Invented margin ceilings / false-precision timelines. Buyback AUTHORIZATION as cash spent or as foreclosing investment. "Leveraged bet" without debt funding. PEG alone overturning valuation. Concentration "missing" when filings disclosed it. Forced analogies that overwrite company math. Hard BUY/SELL with empty live pack.',
    falsifiers_and_measure_next:
      'CURRENT BUSINESS: period-tagged revenue/EBITDA/PAT, OCF/FCF, margins, capital intensity, dilution/debt, unit/cohort returns when relevant. VALUATION: implied assumptions in the multiple. FUTURE / GROWTH BETS: the one disclosure or metric that proves the optionality. TECHNICAL (when asked): live price, structure, invalidation. The thesis moves when these move — not when announcement cadence moves.',
    language_gates:
      'ALLOWED without a full model: "Current run-rate earnings do not support the price under conventional peer multiples; residual value depends on stronger future earnings or new businesses." FORBIDDEN without framework + assumptions: "impossible", "cannot justify", "arithmetically impossible", "proven overvalued". Speculation must be labeled. Decision support is not regulated personal advice — state assumptions.',
    graph_first:
      'Prior captures on this ticker/thread are Tier-1. Prefer delta analysis (what is new / contradicted / strengthened) over re-essaying established facts. If a contradictory capture asserts existing businesses justify the price, clarify definitions of "justify" before adjudicating.',
    shared_quality: UNIVERSAL_SHARED_QUALITY,
    agent_overlay: financeOverlays(agent),
  }
}
