export type {
  FinanceMode,
  FinanceModeDetection,
  FinanceLivePack,
  FinanceLiveField,
  FinanceLiveFieldKey,
  FinanceVerdict,
  FinanceVerdictAction,
  FinanceFact,
  FinanceCalcResult,
  FinanceMetricId,
  FinanceCurrency,
  FinanceUnit,
  FinanceScope,
  FinanceMeasurementBasis,
  FinanceCorporateActionStatus,
  FinanceSourceQuality,
  FinanceAccountingType,
  FinancePeriodType,
} from './types'

export {
  assessFinanceFy28Sensitivity,
  formatFinanceFy28SensitivityAssessment,
  type FinanceFy28SensitivityAssessment,
} from './fy28-sensitivity-contract'

export { financeFactValueCrore, financeFactsComparable, findFinanceFactConflicts } from './fact-normalize'
export { financeFactAuthorityScore, selectAuthoritativeFinanceFact, findSecondaryFinanceFactVariances } from './fact-authority'
export { enforceFinanceNumericalIntegrityContract, type FinanceNumericalIntegrityViolationCode, type FinanceNumericalIntegrityViolation } from './numerical-integrity-contract'
export { enforceFinanceValuationBridgeContract, type FinanceValuationBridgeViolationCode, type FinanceValuationBridgeViolation } from './valuation-bridge-contract'

export {
  detectFinanceMode,
  financeModeForStance,
  financeModeLabel,
  hasFinanceEntitySignal,
  isFinanceCodeOrMethodologyAsk,
  isFinanceResultListAsk,
  isFinanceReflectiveNarrativeAsk,
  financeAskNeedsLiveLookup,
} from './mode-intent'

export {
  normalizeFinanceExchangeAliases,
  financeExchangeContextFromMessages,
} from './exchange-normalize'

export {
  FINANCE_NAMED_WATCHLIST_CAP,
  extractNamedFinanceWatchlistEntities,
  isFinanceNamedWatchlistAsk,
  classifyFinanceWatchlistCriteria,
  buildNamedWatchlistPhraseBlock,
  fetchNamedWatchlistQuotes,
  formatNamedWatchlistQuoteEvidence,
} from './named-watchlist'

export { requiredLiveFieldsForMode, formatLiveFieldChecklist } from './live-fields'

export {
  isFinanceLivePackFresh,
  shouldForceFinanceRefresh,
  buildFinanceLivePackStub,
  formatFinanceLivePackBlock,
  parseFinanceLivePack,
  financePackEntityMatchesAsk,
} from './live-pack'

export {
  conceptsForFinanceMode,
  buildFinanceConceptBlock,
} from './concept-modules'

export {
  FINANCE_EXPLORER_SEARCH_TIMEOUT_MS,
  FINANCE_EXPLORER_MAX_RESULTS,
  FINANCE_EXPLORER_MAX_QUERY_WORDS,
  FINANCE_EXPLORER_TOKEN_FLOOR,
  FINANCE_EXPLORER_CODE_TOKEN_FLOOR,
  financeSearchQueryHint,
  buildExplorerFinancePhraseBlock,
  shouldAlwaysInjectFinanceSearch,
  applyFinanceExplorerTokenFloor,
} from './explorer-finance'

export {
  buildFinanceSearchQueryPasses,
  buildFinanceAdaptiveExpansionPasses,
  buildFinanceQuoteOnlyPasses,
  formatFinanceSearchMissNote,
  runFinanceMultiPassSearch,
  mergeFinanceSearchResults,
  financeEvidenceLooksThin,
  financeEvidenceIsOnTarget,
  financeEvidenceIsWrongEntity,
  financeEvidenceHasCashCue,
  financeEvidenceHasQuoteCue,
  financeSearchShouldEarlyStop,
  filterWrongEntitySearchResults,
  extractCompanyPhrase,
  isFinanceEntityNoisePhrase,
  resolveFinanceEntity,
  financeEntityIsLocked,
  financeAskWithEntityLock,
  messageNeedsValuationSearch,
  messageHasForwardTargetOnlyFy,
  buildFinanceListingFactBlock,
  buildFinanceListingFactBlockForMessage,
  listingMetaForAlias,
  reconcileListingWithEvidence,
  applyListingRegistryToFields,
  buildFinancePrivateCompanyGateBlock,
  buildFinanceTier3SearchHardeningAppendix,
  formatFinanceMultiPassEvidenceBlock,
  withFinanceSearchHardening,
  FINANCE_MULTI_PASS_TIMEOUT_MS,
  FINANCE_MULTI_PASS_MAX,
  FINANCE_MULTI_PASS_ADAPTIVE_RESERVE_MS,
  type FinanceListingMeta,
} from './multi-pass-search'

export {
  resolveFinanceEntityClosest,
  formatFinanceEntityClarifyPrompt,
  FINANCE_COMPANY_ALIASES,
  FINANCE_ENTITY_RESOLVE_STOPWORDS,
  isFinanceEntityStopPhrase,
  type ClosestFinanceEntity,
  type FinanceEntityCandidate,
  type FinanceEntityConfidence,
} from './entity-resolve'

export { isDecisionAsk, isAnalysisAsk, isHorizonAsk } from './claim-contract'

export {
  buildAdvisorFinanceVerdictPromptBlock,
  parseFinanceVerdict,
  forceFinanceVerdictWait,
  FINANCE_VERDICT_ACTIONS,
} from './verdict-schema'

export {
  extractFinanceLiveFields,
  gapsFromFields,
  formatStructuredFieldsBlock,
  applyChecklistCashToFields,
  applyChecklistToLiveFields,
  applyUserStatedPriceToFields,
  extractUserStatedMark,
} from './extract-live-fields'

export {
  extractFinanceFacts,
  extractCorporateActionFacts,
  extractDisclosureTableFacts,
  formatFinanceFactsBlock,
} from './fact-extract'

export {
  projectFinanceFactsToFields,
  attachFinanceFactsToPack,
} from './fact-project'

export {
  buildFinanceCalcLedger,
  attachFinanceCalcsToPack,
  formatFinanceCalcLedgerBlock,
  getFinanceCalc,
} from './calc-service'

export {
  runFinanceValidationGates,
  formatFinanceValidationGateBlock,
  type FinanceValidationGateResult,
  type FinanceValidationViolation,
  type FinanceValidationCode,
} from './validation-gates'

export {
  runFinanceCompletenessPass,
  formatCompletenessMissBlock,
  completenessTargetsForMode,
  type CompletenessPassResult,
  type CompletenessMiss,
} from './completeness-pass'

export {
  buildFinanceClaimLedger,
  formatFinanceClaimLedgerBlock,
  formatFinanceEvidenceStrengthChip,
  enforceFinanceClaimLedgerContract,
  type FinanceClaimType,
  type FinanceClaimLedgerRow,
} from './claim-ledger'

export {
  resolveFinanceCompanyTemplate,
  formatFinanceCompanyTemplateBlock,
  type FinanceCompanyTemplate,
  type FinanceCompanyTemplateId,
} from './company-templates'

export {
  buildFinanceHypothesisTable,
  formatFinanceHypothesisTableBlock,
  type FinanceHypothesis,
  type FinanceHypothesisStatus,
} from './hypothesis-table'

export {
  buildFinanceOsInjection,
  buildFinanceShortThesisShapeBlock,
  type FinanceOsInjection,
} from './os-injection'

export {
  runFinanceAdversarialVerifier,
  type FinanceVerifierResult,
  type FinanceVerifierVerdict,
  type FinanceVerifierFinding,
} from './adversarial-verifier'

export {
  scoreFinanceGraphConnection,
  filterFinanceGraphConnections,
  formatFinanceGraphSuppressBlock,
  type GraphConnectionCandidate,
  type GraphConnectionScored,
} from './graph-suppress'

export {
  adjudicateFinanceContradictions,
  formatContradictionAdjudicationBlock,
  type ContradictionFinding,
} from './contradiction-adjudicate'

export {
  assessFinanceTableGaps,
  planFinanceGapDirectedRetries,
  formatFinanceTablesFirstRule,
  messageNeedsFilingTableDeepen,
  type FinanceTableGapAssessment,
  type FinanceTableGapKey,
} from './table-completeness'

export {
  diffFinanceLivePacks,
  formatFinanceThesisDeltaBlock,
  buildFinanceScenarioTable,
  formatFinanceScenarioTableBlock,
  type FinanceThesisDelta,
  type FinanceScenario,
} from './thesis-scenarios'

export {
  resolveFinanceLivePack,
  reResolveFinanceLivePackFromEvidence,
  financeEvidenceHasDeepenBlocks,
  FINANCE_LIVE_PACK_EVIDENCE_MAX_CHARS,
  persistFinanceLivePack,
  assertFinancePackListingInvariant,
  attachFinanceSearchMissNote,
  technicalQuoteSearchHint,
  type ResolveFinanceLivePackResult,
} from './resolve-live-pack'

export {
  messageNeedsResultsSearch,
  extractResultsPeriodHints,
  buildFinanceResultsQueryPasses,
  buildFinanceResultsAdaptivePasses,
  financeEvidenceHasResultsCue,
  financePackHasResultsFigures,
  formatFinanceResultsMissNote,
  attachFinanceResultsMissNote,
  formatFinanceResultsEvidenceBlock,
  resolveResultsSearchModel,
  resolveResultsEscalateModel,
  shouldEscalateResultsSearch,
  FINANCE_RESULTS_MULTI_PASS_MAX,
  FINANCE_RESULTS_MULTI_PASS_TIMEOUT_MS,
  FINANCE_RESULTS_MULTI_PASS_RESULTS_PER,
} from './results-fetch'
// runFinanceResultsMultiPassSearch + split search live in *server.ts modules —
// import those paths directly (never re-export here) so client barrels stay clean.

// Split search + PDF deepen are server-only modules — import from their paths
// (e.g. `@/lib/agents/finance-domain/split-finance-search`), never via this
// barrel, so client bundles that pull rewriteFinanceNarrative stay free of
// pdf-parse / @napi-rs/canvas.

export {
  buildFinanceRetrievalDiagnostics,
  canMarkFinanceFieldNotDisclosed,
  type FinanceRetrievalDiagnostics,
  type FinanceRetrievalFailure,
  type FinanceRetrievalFailureReason,
  type FinancePrimaryAuthorityState,
} from './retrieval-diagnostics'
export {
  financeSourceClass,
  inferFinanceReportingPeriod,
  inferFinancePublicationDate,
  dedupeFinanceRetrievalAttempts,
  rankFinanceSourcesByAuthority,
  calculateFinanceRetrievalServiceMetrics,
  financeRetrievalServiceTargetsMet,
  FINANCE_RETRIEVAL_SERVICE_TARGETS,
  classifyFinanceRegressionFailure,
  type FinanceRetrievalRun,
  type FinanceRetrievalAttempt,
  type FinanceRetrievalServiceMetrics,
  type FinanceSourceClass,
  type FinanceRegressionFailureDomain,
} from './retrieval-run'
export {
  computeFinanceForwardValuation,
  buildFinanceForwardValuationForPack,
  extractVerifiedFinanceComparables,
  formatFinanceForwardValuation,
  type FinanceComparable,
  type FinanceForwardScenarioInput,
  type FinanceForwardScenarioResult,
  type FinanceForwardValuation,
} from './forward-valuation'

// Browser-safe page scoring / strip only. HTTP PDF extract is server-only
// (page-deepen.server.ts) — do not re-export it here or client builds pull pdf-parse.
export {
  selectFinanceUrlsForDeepen,
  scoreFinanceEvidenceUrl,
  isFinancePageUrlAllowed,
  isSafeFinanceFetchHostname,
  stripHtmlToPlainText,
  formatPageFetchEvidenceBlock,
  shouldRunFinancePageDeepen,
  FINANCE_PAGE_FETCH_MAX,
  FINANCE_PAGE_FETCH_TIMEOUT_MS,
  FINANCE_PAGE_FETCH_MAX_CHARS,
  FINANCE_PDF_FETCH_TIMEOUT_MS,
  FINANCE_PDF_FETCH_MAX_CHARS,
  type EvidencePageFetchResult,
} from './page-fetch'

// Pure URL helper (browser-safe)
export { looksLikePdfUrl } from './pdf-url'

// Hub pure helpers (no Node PDF deps) — async hub fetch stays out of barrel chains
// used by thin client imports of rewriteFinanceNarrative etc.
export {
  extractPdfLinksFromHtml,
  resolveHrefAgainstBase,
  scoreIrDiscoveredPdf,
  selectFinanceIrHubUrls,
  selectDiscoveredPdfsFromHtml,
  FINANCE_IR_HUB_MAX,
  FINANCE_IR_PDF_DISCOVER_MAX,
  type DiscoveredPdfLink,
} from './ir-hub-discover'

export {
  filterGraphContextForFinanceDecisionImpact,
  type FinanceGraphFilterOpts,
} from './graph-context-filter'

export {
  quoteSnapshotFromWebEvidence,
  formatQuoteSnapshotBlock,
  getConfiguredQuoteVendor,
  fetchFinanceQuoteSnapshot,
  applyQuoteSnapshotToFields,
  yahooSymbolCandidates,
  parseYahooChartMeta,
  type FinanceQuoteSnapshot,
  type FetchFinanceQuoteSnapshotInput,
} from './market-data'

export {
  shouldAttemptQuoteVendor,
  enrichPackWithQuoteVendor,
  type EnrichPackWithQuoteVendorResult,
} from './quote-vendor'

export { buildFinanceModeOutputShapeBlock } from './mode-output-shape'

export {
  isFinancePackThinForAsk,
  financePackHasUsableQuote,
  buildFinanceThinPackShapeBlock,
  formatFinanceThinPackSummary,
  thinPackExplorerTokenCap,
  packChipSummary,
} from './thin-pack'

export {
  computeValuationSnapshot,
  formatValuationComputeBlock,
  buildValuationComputeBlockForPack,
  parseMoneyCrore,
  type ValuationComputeResult,
} from './compute-valuation'

export {
  enforceFinanceClaimContract,
  type FinanceClaimViolation,
  type FinanceClaimViolationCode,
  type FinanceClaimContractResult,
} from './claim-contract'

export {
  enforceFinanceArithmeticContract,
  computeImpliedEbitdaMargin,
  computePriorEbitdaMargin,
  computeMarginDeltaPp,
  FINANCE_MARGIN_TOLERANCE_PP,
  type FinanceArithmeticViolation,
  type FinanceArithmeticContractResult,
  type FinanceArithmeticMetricsInput,
  type FinanceImpliedMargin,
  type FinanceMarginDelta,
} from './arithmetic-contract'

export {
  enforceFinanceDecisionStructureContract,
  type DecisionStructureContractResult,
} from './decision-structure-contract'

export {
  assessFinanceVerdictEligibility,
  enforceFinanceDecisionEvidenceContract,
  FINANCE_DECISION_EVIDENCE_FALLBACK,
  FINANCE_PRIMARY_RETRIEVAL_FALLBACK,
  type FinanceVerdictEligibility,
  type FinanceDecisionEvidenceContractResult,
  type FinanceDecisionEvidenceViolation,
  type FinanceDecisionEvidenceViolationCode,
} from './decision-evidence-contract'

export {
  enforceFinanceFinalQualityContract,
  type FinanceFinalQualityViolation,
  type FinanceFinalQualityViolationCode,
} from './final-quality-contract'
export {
  enforceFinanceMetricIdentityContract,
  type FinanceMetricIdentityViolation,
  type FinanceMetricIdentityViolationCode,
} from './metric-identity-contract'

export {
  enforceFinanceIntegrityContract,
  type IntegrityContractResult,
} from './integrity-contract'

export {
  getCachedQuote,
  setCachedQuote,
  clearQuoteCache,
  quoteCacheKey,
  quoteCacheSize,
} from './quote-cache'

export {
  gateFinanceValuationOutput,
  applyFinanceOutputGate,
  formatFinanceGateCorrection,
  financeOutputGateForPersist,
  appendFinanceGateCorrection,
  rewriteFinanceNarrative,
  rewriteFinanceObjectNarrativesInPlace,
  persistFinanceOutputGateRun,
  type FinanceGateViolation,
  type FinanceGateResult,
} from './gate-finance-output'

export { buildSharedFinanceHonestyBlocks } from './shared-honesty'

export {
  buildFinanceDeterministicHeader,
  shouldBufferFinanceTurn,
  stripFinanceHeaderFromUserText,
} from './finance-header'

export { buildFinanceExecutorWatchlistBlock } from './executor-watchlist'

export {
  inferFinanceRiskBias,
  buildRiskPreferenceBlock,
  type FinanceRiskBias,
} from './risk-preference'
