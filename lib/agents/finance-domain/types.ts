/**
 * Finance & investing domain — shared types for all pipeline agents + Explorer.
 */

export type FinanceMode =
  | 'fundamental'
  | 'company'
  | 'sector'
  | 'technical'
  | 'verdict'

export type FinanceLiveFieldKey =
  | 'as_of'
  | 'entity'
  | 'period'
  | 'source_notes'
  | 'graph_prior'
  | 'revenue'
  | 'ebitda_or_op'
  | 'revenue_prior'
  | 'ebitda_or_op_prior'
  | 'pat'
  | 'ocf_fcf'
  | 'valuation_anchor'
  | 'one_offs'
  | 'business_mix'
  | 'peers'
  | 'management_vs_disclosure'
  | 'sector_definition'
  | 'cycle_snapshot'
  | 'last_price'
  | 'session_change'
  | 'structure'
  | 'support_resistance'
  | 'invalidation'
  | 'verdict_anchors'
  | 'listing_status'
  | 'ticker'
  | 'market_cap'
  | 'shares_outstanding'
  | 'net_debt'

export type FinanceFieldStatus = 'filled' | 'not_retrieved' | 'not_disclosed' | 'stale' | 'unclear'

export type FinanceLiveField = {
  key: FinanceLiveFieldKey
  status: FinanceFieldStatus
  value?: string | null
  period?: string | null
  source?: string | null
}

export type FinanceLivePack = {
  mode: FinanceMode
  entity: string | null
  as_of: string
  source_notes: string[]
  fields: FinanceLiveField[]
  /** Raw search / Tier-3 text used to build the pack */
  raw_evidence: string
  search_queries: string[]
  /** Missing required fields for this mode */
  gaps: FinanceLiveFieldKey[]
  /**
   * Stage A fact ledger (OS-1). Optional for backward-compatible packs.
   * Prefer reading numbers from facts when present; fields stay as projection.
   */
  facts?: FinanceFact[]
  /**
   * Stage B calculation ledger (OS-1). Explicit formulas + stored results.
   * Gates and prompts should prefer calcs for margins / growth / Δpp.
   */
  calcs?: FinanceCalcResult[]
  /** FI2: whether current-period primary evidence actually reached the fact ledger. */
  primary_authority_state?: import('./retrieval-diagnostics').FinancePrimaryAuthorityState
  /** Internal traceability from retrieval through final gate. */
  retrieval_trace_id?: string | null
}

// ── OS-1 Stage B calc ledger ────────────────────────────────────────────────

export type FinanceCalcResult = {
  metric: string
  formula: string
  inputs: Record<string, number | string | null | undefined>
  result: number | null
  display: string
  refused?: string
  /** Fact-level provenance used to validate period/scope/basis compatibility. */
  source_fact_ids?: string[]
  period?: string | null
  scope?: FinanceScope
  measurement_basis?: FinanceMeasurementBasis
}

// ── OS-1 structured facts (Stage A) ─────────────────────────────────────────

export type FinanceCurrency = 'INR' | 'USD' | 'EUR' | 'GBP' | 'other' | 'unknown'

export type FinanceUnit =
  | 'crore'
  | 'lakh'
  | 'million'
  | 'billion'
  | 'trillion'
  | 'absolute'
  | 'percent'
  | 'per_share'
  | 'unknown'

export type FinancePeriodType = 'quarterly' | 'annual' | 'ttm' | 'spot' | 'unknown'

export type FinanceScope =
  | 'consolidated'
  | 'standalone'
  | 'segment'
  | 'project'
  | 'group'
  | 'unknown'

export type FinanceMeasurementBasis =
  | 'reported'
  | 'adjusted'
  | 'annualized_run_rate'
  | 'guidance'
  | 'scenario'
  | 'spot'
  | 'unknown'

export type FinanceComparisonType = 'sequential' | 'year_over_year' | 'multi_year' | 'none' | 'unknown'
export type FinanceOwnershipCategory =
  | 'promoter_foreign_entity'
  | 'public_fpi'
  | 'promoter_domestic'
  | 'public_domestic'
  | 'other'
  | 'unknown'

export type FinanceAccountingType = 'reported' | 'adjusted' | 'estimated' | 'unknown'

export type FinanceSourceQuality =
  | 'filing'
  | 'presentation'
  | 'management'
  | 'vendor'
  | 'media'
  | 'analyst'
  | 'user'
  | 'unknown'

/** Corporate action / instrument lifecycle — board approval ≠ issued debt. */
export type FinanceCorporateActionStatus =
  | 'proposed'
  | 'board_approved'
  | 'shareholder_approved'
  | 'filed'
  | 'issued'
  | 'completed'
  | 'received'
  | 'n_a'
  | 'unknown'

export type FinanceMetricId =
  | 'revenue'
  | 'adjusted_ebitda'
  | 'ebitda'
  | 'operating_profit'
  | 'pat'
  | 'pat_owners'
  | 'pat_nci'
  | 'ebitda_margin'
  | 'ocf'
  | 'fcf'
  | 'net_debt'
  | 'market_cap'
  | 'last_price'
  | 'ncd_facility'
  | 'gross_debt'
  | 'finance_cost'
  | 'depreciation'
  | 'tax'
  | 'capacity_mw'
  | 'capacity_target_mw'
  | 'cost_of_debt'
  | 'roic'
  | 'net_debt_ebitda'
  | 'ebitda_guidance'
  | 'net_debt_guidance'
  | 'cash_roic'
  | 'ppa_tenure_years'
  | 'leverage_guidance_low'
  | 'leverage_guidance_high'
  | 'segment_revenue'
  | 'capacity_addition_mw'
  | 'cash_sga_ratio'
  | 'power_sales_sga_total_income_ratio'
  | 'ownership_percent'
  | 'other'

export type FinanceFact = {
  /** Stable within one pack; lets calculations and claims cite their inputs. */
  fact_id?: string
  /** Canonical metric id */
  metric: FinanceMetricId
  /** Human label e.g. Adjusted EBITDA */
  label: string
  value: number | null
  /** Raw snippet as seen in evidence when value parse is partial */
  raw_value?: string | null
  currency: FinanceCurrency
  unit: FinanceUnit
  period: string | null
  period_type: FinancePeriodType
  scope: FinanceScope
  segment: string
  accounting_type: FinanceAccountingType
  /** Explicitly separates reported facts, run-rates, guidance and scenarios. */
  measurement_basis?: FinanceMeasurementBasis
  /** Only for NCD / raise / debt instruments */
  corporate_action_status?: FinanceCorporateActionStatus
  source_quality: FinanceSourceQuality
  source_ref: string | null
  /** Publication/evidence timestamp when known; separate from reporting period. */
  as_of?: string | null
  confidence: 'high' | 'medium' | 'low'
  restated: boolean
  entity: string | null
  numerator_metric?: string | null
  denominator_metric?: string | null
  comparison_type?: FinanceComparisonType
  ownership_category?: FinanceOwnershipCategory
}

export type FinanceModeDetection = {
  mode: FinanceMode
  needsLive: boolean
  forceSearch: boolean
  signals: string[]
  /** Soft finance ask (ticker/company) even if mode is company default */
  isFinanceDomainAsk: boolean
}

export type FinanceVerdictAction =
  | 'add'
  | 'hold'
  | 'trim'
  | 'exit'
  | 'wait'
  | 'avoid'
  | 'no_new_capital'

export type FinanceVerdict = {
  action: FinanceVerdictAction
  urgency: 'now' | 'into_next_catalyst' | 'only_after_proof_point'
  horizon: string
  conviction: 'high' | 'medium' | 'low'
  thesis_one_liner: string
  assumptions: string[]
  falsifier: string
  live_anchors: string[]
  graph_delta: string
  mode_basis: 'fundamental' | 'technical' | 'sector' | 'mixed' | 'company'
  do_not_do: string
  next_proof_point: string
  disclaimer_frame: string
}
