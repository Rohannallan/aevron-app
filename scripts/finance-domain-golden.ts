/**
 * Finance domain golden evals — full planned coverage (no network).
 * Run: npx tsx scripts/finance-domain-golden.ts
 */

import {
  detectFinanceMode,
  financeModeForStance,
  requiredLiveFieldsForMode,
  conceptsForFinanceMode,
  buildFinanceConceptBlock,
  buildExplorerFinancePhraseBlock,
  buildAdvisorFinanceVerdictPromptBlock,
  parseFinanceVerdict,
  isFinanceLivePackFresh,
  buildFinanceLivePackStub,
  shouldForceFinanceRefresh,
  FINANCE_EXPLORER_SEARCH_TIMEOUT_MS,
  extractFinanceLiveFields,
  gapsFromFields,
  buildFinanceModeOutputShapeBlock,
  buildFinanceExecutorWatchlistBlock,
  inferFinanceRiskBias,
  buildRiskPreferenceBlock,
  quoteSnapshotFromWebEvidence,
  formatQuoteSnapshotBlock,
  getConfiguredQuoteVendor,
  buildFinanceSearchQueryPasses,
  financeEvidenceLooksThin,
  buildFinancePrivateCompanyGateBlock,
  withFinanceSearchHardening,
  buildFinanceTier3SearchHardeningAppendix,
  applyFinanceExplorerTokenFloor,
  FINANCE_EXPLORER_TOKEN_FLOOR,
  FINANCE_EXPLORER_CODE_TOKEN_FLOOR,
  financeEvidenceIsOnTarget,
  financeEvidenceIsWrongEntity,
  filterWrongEntitySearchResults,
  buildFinanceAdaptiveExpansionPasses,
  extractCompanyPhrase,
  resolveFinanceEntity,
  financeEntityIsLocked,
  applyChecklistCashToFields,
  applyUserStatedPriceToFields,
  extractUserStatedMark,
  messageNeedsValuationSearch,
  messageHasForwardTargetOnlyFy,
  financeEvidenceHasQuoteCue,
  financeSearchShouldEarlyStop,
  buildFinanceListingFactBlockForMessage,
  listingMetaForAlias,
  reconcileListingWithEvidence,
  applyListingRegistryToFields,
  requiredLiveFieldsForMode,
  computeValuationSnapshot,
  formatValuationComputeBlock,
  applyFinanceOutputGate,
  buildSharedFinanceHonestyBlocks,
  applyChecklistToLiveFields,
  buildFinanceModeOutputShapeBlock,
  buildFinanceTier3SearchHardeningAppendix,
  FINANCE_MULTI_PASS_TIMEOUT_MS,
  FINANCE_MULTI_PASS_MAX,
  resolveFinanceEntityClosest,
  formatFinanceEntityClarifyPrompt,
  enforceFinanceClaimContract,
  rewriteFinanceNarrative,
  buildFinanceDeterministicHeader,
  shouldBufferFinanceTurn,
  applyQuoteSnapshotToFields,
  yahooSymbolCandidates,
  parseYahooChartMeta,
  shouldAttemptQuoteVendor,
  formatFinanceSearchMissNote,
  buildFinanceQuoteOnlyPasses,
  assertFinancePackListingInvariant,
  attachFinanceSearchMissNote,
  computeImpliedEbitdaMargin,
  enforceFinanceArithmeticContract,
  isFinanceCodeOrMethodologyAsk,
  isFinanceResultListAsk,
  isFinanceNamedWatchlistAsk,
  isFinanceReflectiveNarrativeAsk,
  extractNamedFinanceWatchlistEntities,
  classifyFinanceWatchlistCriteria,
  buildNamedWatchlistPhraseBlock,
  normalizeFinanceExchangeAliases,
  type FinanceQuoteSnapshot,
  type FinanceLivePack,
} from '../lib/agents/finance-domain'
import { buildFinanceChecklistSearchPrompt } from '../lib/agents/tier3-finance-checklist'
import { shouldForceTier3 } from '../lib/agents/tier3-force'
import {
  buildTier3SearchPrompt,
} from '../lib/agents/analyst-evidence-tiers'
import { buildAdvisorTier3SearchPrompt } from '../lib/agents/advisor-evidence-tiers'
import { buildValidatorTier3SearchPrompt } from '../lib/agents/validator-evidence-tiers'
import { buildExplainerTier3SearchPrompt } from '../lib/agents/explainer-evidence-tiers'
import { buildExecutorTier3SearchPrompt } from '../lib/agents/executor-evidence-tiers'
import {
  computeFinanceMetrics,
  scanFinanceArithmeticRisks,
  flattenAnalystOutputForScan,
  buildCapabilityBundle,
} from '../lib/agents/capabilities'

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg)
}

// ── Intent / modes ───────────────────────────────────────────────────────────
assert(detectFinanceMode('Should I buy Eternal here?').mode === 'verdict', 'verdict intent')
assert(detectFinanceMode('NVDA support and RSI').mode === 'technical', 'technical intent')
assert(
  detectFinanceMode('Who wins in Indian quick commerce?').isFinanceDomainAsk === false,
  'sector stance alone needs entity'
)
assert(
  detectFinanceMode('Who wins in Indian quick commerce Eternal vs Blinkit?').mode === 'sector',
  'sector + entity'
)
assert(
  detectFinanceMode('Analyse Eternal Q1 unit economics and FCF').isFinanceDomainAsk,
  'fundamental/company ask'
)
assert(detectFinanceMode('what do you think about the weather').isFinanceDomainAsk === false, 'non-finance')
assert(
  detectFinanceMode('I want the flow in technical terms and design terms')
    .isFinanceDomainAsk === false,
  'bare technical terms is not finance'
)
assert(
  financeModeForStance('thoughts on the name', 'finance_investing')
    .isFinanceDomainAsk === false,
  'soft message + finance role alone is not finance'
)
assert(
  financeModeForStance('Should I buy Eternal here?', 'finance_investing')
    .forceSearch,
  'stance reinforces live when detect already says finance'
)
assert(
  detectFinanceMode(
    'Write a Python stock screener for NSE that filters on these 6 criteria: market cap, PE, closing price, volume, SMA'
  ).isFinanceDomainAsk,
  'NSE screener is still finance-domain'
)
assert(
  detectFinanceMode(
    'Write a Python stock screener for NSE that filters on these 6 criteria: market cap, PE, closing price, volume, SMA'
  ).forceSearch === false,
  'NSE screener skips live-quote search (entity=none + code shape)'
)
assert(
  detectFinanceMode('What is Eternal trading at today?').forceSearch,
  'named live quote still forces search'
)

assert(
  isFinanceCodeOrMethodologyAsk(
    'Write me a Python stock screener for NSE that filters on these 6 criteria'
  ) === true,
  'explicit python screener is code shape'
)
assert(
  isFinanceResultListAsk(
    'give me the list of NSE stocks matching these criteria: RSI > 30, price > 500'
  ) === true,
  'give me the list is a result-list ask'
)
assert(
  isFinanceCodeOrMethodologyAsk(
    'give me the list of NSE stocks matching these criteria: RSI > 30, price > 500'
  ) === false,
  'give me the list is NOT code shape'
)
assert(
  isFinanceCodeOrMethodologyAsk(
    'give me the list from this screener with PE under 25'
  ) === false,
  'screener results list is not code shape'
)

// Named watchlist vs exchange-wide result-list
const namedWatchAsk =
  'Check these NSE stocks for current price and volume: RELIANCE, TCS, INFY, HDFCBANK, SBIN, ITC, LT, BHARTIARTL, AXISBANK, MARUTI. Also say if RSI/MACD show overbought.'
assert(isFinanceNamedWatchlistAsk(namedWatchAsk) === true, 'slash/comma named list is named watchlist')
assert(isFinanceResultListAsk(namedWatchAsk) === false, 'named watchlist is NOT result-list')
assert(
  extractNamedFinanceWatchlistEntities(namedWatchAsk).entities.length >= 8,
  'named watchlist resolves ≥8 tickers'
)
assert(
  isFinanceNamedWatchlistAsk('is RELIANCE/TCS/INFY currently overbought') === true,
  'slash-separated tickers are named watchlist'
)
assert(
  isFinanceResultListAsk('is RELIANCE/TCS/INFY currently overbought') === false,
  'slash tickers do not trigger exchange-wide disclosure path'
)
const namedCriteria = classifyFinanceWatchlistCriteria(namedWatchAsk)
assert(
  namedCriteria.notVerifiableViaSearch.some((s) => /RSI/i.test(s)),
  'RSI/MACD flagged not verifiable on named path'
)
assert(
  namedCriteria.checkableViaQuoteOrSearch.some((s) => /price/i.test(s)),
  'price stays checkable on named path'
)
const namedPhrase = buildNamedWatchlistPhraseBlock(
  namedWatchAsk,
  extractNamedFinanceWatchlistEntities(namedWatchAsk)
)
assert(/NAMED WATCHLIST ASK/i.test(namedPhrase), 'named phrase block present')
assert(
  !/cannot return a live complete matching/i.test(namedPhrase),
  'named path must not use exchange-wide universe disclosure'
)
assert(
  isFinanceResultListAsk(
    'give me the list of NSE stocks matching these criteria: RSI > 30, price > 500'
  ) === true,
  'unbounded list ask still result-list'
)
assert(
  isFinanceNamedWatchlistAsk(
    'give me the list of NSE stocks matching these criteria: RSI > 30, price > 500'
  ) === false,
  'unbounded list ask is not named watchlist'
)

// Reflective / narrative NSE mention must NOT enter finance mode (skills leak bug)
const reflectiveSkillsAsk =
  'I have built a complex multi agent system, and then i also built an automated NSE trading setup. While building all these things from scratch, what are the skills i learnt'
assert(
  isFinanceReflectiveNarrativeAsk(reflectiveSkillsAsk) === true,
  'skills+NSE-trading-setup narrative is reflective'
)
assert(
  detectFinanceMode(reflectiveSkillsAsk).isFinanceDomainAsk === false,
  'reflective NSE narrative must not be finance-domain'
)
assert(
  detectFinanceMode('Should I buy Eternal after NSE session?').isFinanceDomainAsk === true,
  'live decision ask with NSE still finance'
)
assert(
  detectFinanceMode(
    'Write a Python stock screener for NSE that filters on these 6 criteria'
  ).isFinanceDomainAsk === true,
  'NSE screener code ask still finance-domain'
)
assert(
  detectFinanceMode(
    'give me the list of NSE stocks matching these criteria: RSI > 30'
  ).isFinanceDomainAsk === true,
  'NSE result-list ask still finance-domain'
)

const nscRewritten = normalizeFinanceExchangeAliases(
  'give me the list of NSC stocks with RSI > 30',
  { recentText: 'Earlier we were screening NSE technicals' }
)
assert(nscRewritten.rewritten && /\bNSE\b/.test(nscRewritten.message), 'NSC→NSE when thread has NSE')
assert(
  normalizeFinanceExchangeAliases('Should I buy NSC?', {
    recentText: 'talking about Norfolk Southern rail freight',
  }).rewritten === false,
  'NSC alone without NSE context is not rewritten'
)

// ── Live fields + structured extract ─────────────────────────────────────────
assert(requiredLiveFieldsForMode('technical').includes('last_price'), 'TA last_price')
assert(requiredLiveFieldsForMode('verdict').includes('verdict_anchors'), 'verdict anchors')

const extracted = extractFinanceLiveFields(
  `Eternal Q1 FY27. Revenue ₹20,211 crore. Adjusted EBITDA ₹555 crore. Net profit ₹92 crore.
Blinkit EBITDA ₹102 crore. Food delivery EBITDA ₹606 crore. Trailing P/E 110x.
Last price ₹2,450 up 2.1% today. Support at ₹2,300. https://example.com/filing`,
  'company'
)
assert(extracted.fields.some((f) => f.key === 'revenue' && f.status === 'filled'), 'extract revenue')
assert(extracted.fields.some((f) => f.key === 'ebitda_or_op' && f.status === 'filled'), 'extract ebitda')
assert(extracted.fields.some((f) => f.key === 'pat' && f.status === 'filled'), 'extract pat')
assert(extracted.fields.some((f) => f.key === 'valuation_anchor' && f.status === 'filled'), 'extract PE')
assert(extracted.entity != null, 'extract entity')

const taExtract = extractFinanceLiveFields(
  `NVDA trades at $120. Last price $120 up 1.5% today. Breakout above resistance $118. Invalidation below $110.`,
  'technical'
)
assert(taExtract.fields.some((f) => f.key === 'last_price' && f.status === 'filled'), 'TA price filled')
assert(
  taExtract.fields.some((f) => f.key === 'support_resistance' && f.status === 'filled') ||
    taExtract.fields.some((f) => f.key === 'invalidation' && f.status === 'filled'),
  'TA levels/invalidation'
)

const emptyGaps = gapsFromFields(extractFinanceLiveFields('', 'fundamental').fields)
assert(emptyGaps.includes('revenue'), 'empty evidence → revenue gap')

// ── Concepts including portfolio/risk/macro/compliance ───────────────────────
assert(conceptsForFinanceMode('verdict').includes('portfolio_context'), 'portfolio concept')
assert(conceptsForFinanceMode('verdict').includes('risk_preference'), 'risk concept')
assert(conceptsForFinanceMode('sector').includes('macro_overlay'), 'macro concept')
assert(buildFinanceConceptBlock('company').includes('COMPLIANCE'), 'compliance always')
assert(buildFinanceConceptBlock('company').includes('LISTING NORMS'), 'listing norms')
assert(buildFinanceConceptBlock('company').includes('ADR'), 'ADR/currency note')

// ── Mode output shapes ───────────────────────────────────────────────────────
assert(buildFinanceModeOutputShapeBlock('technical').includes('TECHNICAL'), 'TA shape')
assert(buildFinanceModeOutputShapeBlock('sector').includes('SECTOR'), 'sector shape')
assert(buildFinanceModeOutputShapeBlock('company').includes('COMPANY'), 'company shape')

// ── Risk preference + quote vendor ───────────────────────────────────────────
assert(inferFinanceRiskBias({ persona: ['founder'] }) === 'growth', 'founder→growth')
assert(
  inferFinanceRiskBias({ captureSnippet: 'capital preservation drawdown' }) === 'preservation',
  'preservation'
)
assert(buildRiskPreferenceBlock('growth').includes('growth'), 'risk block')
assert(getConfiguredQuoteVendor() === 'web_search', 'default vendor web_search')
const quote = quoteSnapshotFromWebEvidence('Last price $120 up 1.5% today', 'NVDA')
assert(quote.last_price === 120 && quote.source === 'web_search', 'quote from web evidence')
assert(formatQuoteSnapshotBlock(quote).includes('120'), 'quote block')
assert(
  formatQuoteSnapshotBlock(quoteSnapshotFromWebEvidence('no price here', 'X')).includes('unavailable'),
  'quote fail closed'
)

// ── Explorer / Advisor / Executor ────────────────────────────────────────────
const phrase = buildExplorerFinancePhraseBlock(detectFinanceMode('Should I buy NVIDIA?'))
assert(phrase.toLowerCase().includes('thinking partner'), 'explorer personality')
assert(buildAdvisorFinanceVerdictPromptBlock(true).includes('wait or no_new_capital'), 'empty→wait')
assert(parseFinanceVerdict({ action: 'hold', urgency: 'now', horizon: '1y', conviction: 'medium', thesis_one_liner: 'x', assumptions: [], falsifier: 'y', live_anchors: ['a'], graph_delta: 'none', mode_basis: 'fundamental', do_not_do: 'z', next_proof_point: 'q', disclaimer_frame: 'd' })?.action === 'hold', 'parse hold')

const pack = buildFinanceLivePackStub({ mode: 'company', rawEvidence: 'Q1…', searchQueries: ['x'] })
assert(isFinanceLivePackFresh(pack, 'company'), 'fresh pack')
assert(shouldForceFinanceRefresh('latest numbers please'), 'force refresh')
assert(
  shouldForceFinanceRefresh('I want the Q1 result of cleanmax enviro energy solutions') === true,
  'Q1 results ask forces refresh'
)
assert(
  shouldForceFinanceRefresh('Dixon operating cash flow this quarter') === true,
  'OCF ask forces refresh'
)
assert(FINANCE_EXPLORER_SEARCH_TIMEOUT_MS >= 40_000, 'timeout')

const clnePack = buildFinanceLivePackStub({
  mode: 'fundamental',
  entity: 'Clean Energy Fuels',
  rawEvidence: 'CLNE Q1 revenue $117.6M EBITDA $16.6M NYSE',
})
assert(
  isFinanceLivePackFresh(clnePack, 'fundamental', {
    message: 'Cleanmax Enviro Energy Solutions Q1 FY27 results',
  }) === false,
  'CLNE pack not fresh for Clean Max Enviro ask'
)

// Expanding-radius finance search (general + Cleanmax collision)
assert(
  extractCompanyPhrase('I want the Q1 result of cleanmax enviro energy solutions')
    ?.toLowerCase()
    .includes('cleanmax') === true,
  'extracts company phrase from lowercase ask'
)
assert(
  extractCompanyPhrase(
    'Write a Python stock screener for NSE that filters on these 6 criteria including The Closing price'
  ) == null,
  'screener ask does not extract NSE/The Closing as a company phrase'
)
assert(
  financeEntityIsLocked(
    resolveFinanceEntity(
      'Write a Python stock screener for NSE that filters on these 6 criteria:\n1. Market cap\n2. The Closing price above SMA'
    )
  ) === false,
  'screener ask does not lock phrase-fragment entity'
)
assert(
  buildFinanceSearchQueryPasses(
    'Write a Python stock screener for NSE that filters on these 6 criteria including The Closing price',
    'fundamental'
  ).length === 0,
  'entity=none screener yields zero quote query passes'
)
assert(
  resolveFinanceEntity('Q1 results for cleanmax enviro energy solutions').legal.includes(
    'Clean Max Enviro'
  ),
  'resolves Cleanmax ask to legal name'
)

const cleanmaxPasses = buildFinanceSearchQueryPasses(
  'I want the Q1 result of cleanmax enviro energy solutions',
  'fundamental'
)
assert(cleanmaxPasses.length >= 5, 'expanding radius has ≥5 planned queries')
assert(
  cleanmaxPasses[0] != null && /Clean Max Enviro/i.test(cleanmaxPasses[0]),
  'pass 1 leads with legal name Clean Max Enviro'
)
assert(
  cleanmaxPasses.some((q) => /Q1 FY27/i.test(q)),
  'bare Q1 expands to current India FY (FY27)'
)
assert(
  cleanmaxPasses.some((q) => /Economic Times|PTI|investor presentation|Reuters|Bloomberg/i.test(q)),
  'includes press/IR radius layers'
)
assert(
  cleanmaxPasses.every((q) => !/-CLNE|-"Clean Energy Fuels"/i.test(q)),
  'no Google-style negative operators (they break tool search)'
)

const nvidiaPasses = buildFinanceSearchQueryPasses(
  'NVIDIA Q2 revenue data center',
  'fundamental'
)
assert(nvidiaPasses.length >= 5, 'NVIDIA also gets full expanding radius')
assert(
  nvidiaPasses.some((q) => /investor presentation|press release|unaudited|IR PDF/i.test(q)),
  'IR/PDF layer is general not Cleanmax-only'
)
assert(
  cleanmaxPasses.some((q) => /operating cash flow|cash from operations|OCF|FCF/i.test(q)),
  'cash-flow radius layer present'
)
assert(
  nvidiaPasses.some((q) => /operating cash flow|cash from operations|OCF|FCF/i.test(q)),
  'cash-flow layer is general not Cleanmax-only'
)
assert(
  buildFinanceAdaptiveExpansionPasses(
    'cleanmax Q1',
    'fundamental',
    'Clean Energy Fuels CLNE revenue $117M'
  ).some((q) => /India|Economic Times|unaudited|investor/i.test(q)),
  'adaptive expansion widens after wrong-entity prior'
)

assert(financeEvidenceLooksThin('') === true, 'empty evidence thin')
assert(
  financeEvidenceLooksThin(
    'Revenue ₹832 crore PAT ₹55 crore Q1 FY27 results EBITDA'
  ) === false,
  'figure-bearing evidence not thin'
)
assert(
  financeEvidenceIsWrongEntity(
    'cleanmax Q1',
    'Clean Energy Fuels CLNE Q1 revenue $117.6M adjusted EBITDA'
  ) === true,
  'CLNE evidence flagged wrong entity for Cleanmax ask'
)
assert(
  financeEvidenceIsOnTarget(
    'cleanmax Q1',
    'Clean Max Enviro Energy Solutions revenue ₹832 crore PAT ₹55 crore Q1 FY27'
  ) === true,
  'India crore evidence is on-target'
)
assert(
  financeEvidenceIsOnTarget(
    'cleanmax Q1',
    'Clean Energy Fuels CLNE Q1 revenue $117.6M EBITDA $16.6M results'
  ) === false,
  'CLNE figures must not early-stop Cleanmax search'
)
assert(
  filterWrongEntitySearchResults('cleanmax Q1', [
    {
      title: 'Clean Energy Fuels Q1',
      url: 'https://example.com/clne',
      excerpt: 'CLNE revenue $117M',
    },
    {
      title: 'Clean Max Enviro posts Rs 55-cr profit',
      url: 'https://economictimes.indiatimes.com/clean-max',
      excerpt: 'Revenue Rs 832 crore PAT Rs 55 crore',
    },
  ]).length === 1,
  'filters CLNE cards out of Cleanmax merge'
)
assert(
  buildFinancePrivateCompanyGateBlock().includes('PRIVATE'),
  'private company gate'
)
assert(FINANCE_MULTI_PASS_MAX >= 7, 'enough planned passes for radius expansion')
assert(applyFinanceExplorerTokenFloor(1200) === FINANCE_EXPLORER_TOKEN_FLOOR, 'finance token floor')
assert(applyFinanceExplorerTokenFloor(5000) === 5000, 'finance floor respects higher caps')
assert(
  applyFinanceExplorerTokenFloor(4000, { codeOrMethodology: true }) ===
    FINANCE_EXPLORER_CODE_TOKEN_FLOOR,
  'code/methodology finance turns get artifact-sized token floor'
)
assert(
  applyFinanceExplorerTokenFloor(9000, { codeOrMethodology: true }) === 9000,
  'code floor respects higher deliver budgets'
)
assert(FINANCE_MULTI_PASS_TIMEOUT_MS >= 85_000, 'multi-pass timeout')
assert(FINANCE_EXPLORER_SEARCH_TIMEOUT_MS >= 85_000, 'explorer finance timeout aligned')
assert(
  shouldForceTier3('Cleanmax Q1 FY27 revenue and PAT', {}) === true,
  'force Tier3 for all agents on finance ask'
)
assert(
  withFinanceSearchHardening('base', 'Cleanmax Q1 FY27 revenue').includes('FINANCE SEARCH HARDENING'),
  'hardening appends on finance'
)
assert(
  withFinanceSearchHardening('base', 'how was practice today').includes('HARDENING') === false,
  'hardening skips non-finance'
)
assert(
  buildFinanceTier3SearchHardeningAppendix().includes('expanding') ||
    buildFinanceTier3SearchHardeningAppendix().includes('Expand search radius'),
  'hardening describes expanding radius'
)
assert(
  buildFinanceChecklistSearchPrompt('NVDA buyback', 'Revenue $30B PAT').includes(
    'PRIOR MULTI-PASS'
  ),
  'checklist accepts prior multi-pass evidence'
)
assert(
  [
    buildTier3SearchPrompt('Eternal Q1 revenue PAT'),
    buildAdvisorTier3SearchPrompt('Should I add Eternal after Q1 numbers?'),
    buildValidatorTier3SearchPrompt('Is Eternal Q1 revenue real?'),
    buildExplainerTier3SearchPrompt('Explain Eternal Q1 EBITDA'),
    buildExecutorTier3SearchPrompt('Track Eternal Q1 PAT vs plan', 'watchlist'),
  ].every((p) => p.includes('FINANCE SEARCH HARDENING')),
  'all agent Tier3 prompts harden on finance'
)

// ── Cash extract / WC / expense gates ────────────────────────────────────────
const dixonEvidence =
  'Dixon Technologies Q1 cash from operating activities ₹412 crore. Revenue ₹1,200 crore. PAT ₹85 crore.'
const dixonFields = extractFinanceLiveFields(dixonEvidence, 'fundamental')
const ocfField = dixonFields.fields.find((f) => f.key === 'ocf_fcf')
assert(ocfField?.status === 'filled', 'Dixon CFO synonym fills ocf_fcf')
assert(/412/.test(String(ocfField?.value ?? '')), 'OCF value extracted')

const checklistMapped = applyChecklistCashToFields(
  extractFinanceLiveFields('Dixon revenue ₹1,200 crore only', 'fundamental').fields,
  {
    operating_cash_flow: {
      value: 'OCF ₹412 crore',
      status: 'found',
      source_note: 'cash flow statement',
    },
  }
)
assert(
  checklistMapped.find((f) => f.key === 'ocf_fcf')?.status === 'filled',
  'checklist OCF maps into live fields'
)
assert(
  !gapsFromFields(checklistMapped).includes('ocf_fcf'),
  'checklist OCF clears ocf_fcf gap'
)

assert(
  conceptsForFinanceMode('fundamental').includes('working_capital_horizon'),
  'WC horizon concept on fundamental'
)
assert(
  buildFinanceConceptBlock('company').includes('WORKING CAPITAL HORIZON'),
  'WC horizon in concept block'
)

const wcWarns = scanFinanceArithmeticRisks(
  'This quarter working capital spiked and creates a structural funding gap for Dixon.'
)
assert(
  wcWarns.some((w) => w.code === 'wc_structural_overclaim'),
  'WC structural overclaim soft scan'
)

const opexWarns = scanFinanceArithmeticRisks(
  'OpEx grew 47% YoY so OpEx per $1 of revenue roughly doubled.',
  computeFinanceMetrics('Operating expenses increased 47%. Revenue up 20%.')
)
assert(
  opexWarns.some((w) => w.code === 'opex_unit_mismatch'),
  'OpEx/$ without absolute levels flagged'
)

// ── User-stated mark / no ask-for-price ───────────────────────────────────────
assert(
  extractUserStatedMark('At ₹1,350, is Cleanmax stretched vs FY28 EBITDA?')?.includes('1,350') ===
    true,
  'extracts user-stated ₹ mark'
)
assert(
  applyUserStatedPriceToFields(
    extractFinanceLiveFields('', 'verdict').fields,
    'At ₹1,350 should I add?'
  ).some((f) => f.key === 'last_price' && f.status === 'filled' && /1350|1,350/.test(String(f.value))),
  'user mark fills last_price'
)
assert(
  messageNeedsValuationSearch('At ₹1,350 is this stretched vs FY28 target') === true,
  'valuation ask detected'
)
assert(
  buildFinanceSearchQueryPasses(
    'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA',
    'verdict'
  ).some((q) => /NSE|BSE|CLEANMAX|share price|market cap/i.test(q)),
  'valuation radius pass when mark/valuation ask'
)
assert(
  buildExplorerFinancePhraseBlock(
    detectFinanceMode('At ₹1,350 is Cleanmax fair?'),
    'At ₹1,350 is Cleanmax fair?'
  ).includes(
    'do NOT ask them to restate'
  ),
  'explorer forbids restating user mark'
)
assert(
  buildFinancePrivateCompanyGateBlock().includes('Unlisted ≠'),
  'private gate forbids refusing price work'
)

// ── Phase A: listing registry + LISTING FACT ─────────────────────────────────
const cleanmaxEnt = resolveFinanceEntity(
  'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA?'
)
assert(cleanmaxEnt.listing.status === 'listed', 'Phase A: Cleanmax registry = listed')
assert(cleanmaxEnt.listing.nse === 'CLEANMAX', 'Phase A: Cleanmax NSE ticker')
assert(cleanmaxEnt.listing.bse === '544717', 'Phase A: Cleanmax BSE code')
const cleanmaxFact = buildFinanceListingFactBlockForMessage(
  'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA?'
)
assert(cleanmaxFact.includes('LISTING FACT'), 'Phase A: LISTING FACT header')
assert(cleanmaxFact.includes('CLEANMAX'), 'Phase A: FACT includes CLEANMAX')
assert(
  cleanmaxFact.toLowerCase().includes('forbidden') &&
    cleanmaxFact.toLowerCase().includes('unlisted'),
  'Phase A: FACT forbids unlisted claim'
)
assert(
  !cleanmaxFact.toLowerCase().includes('is unlisted'),
  'Phase A: Cleanmax FACT does not say is unlisted'
)

const unknownFact = buildFinanceListingFactBlockForMessage(
  'Is Acme Widgets fair at ₹100?'
)
assert(unknownFact.includes('status unknown'), 'Phase A: unknown names get unknown FACT')
assert(
  unknownFact.toLowerCase().includes('never') &&
    unknownFact.toLowerCase().includes('unlisted'),
  'Phase A: unknown ≠ default unlisted'
)

const nvidiaEnt = resolveFinanceEntity('NVDA valuation')
assert(nvidiaEnt.listing.status === 'listed' && nvidiaEnt.listing.nasdaq === 'NVDA', 'Phase A: NVDA listed')
assert(nvidiaEnt.aliasKey === 'nvidia', 'Phase A: NVDA ticker maps to nvidia alias')

const dixonEnt = resolveFinanceEntity('Dixon Technologies operating cash flow')
assert(dixonEnt.listing.status === 'listed' && dixonEnt.listing.nse === 'DIXON', 'Phase A: Dixon listed')

const itcEnt = resolveFinanceEntity(
  'Tell me about the fundamental analysis of ITC: what is the technical analysis, what is the current price, and should I buy it?'
)
assert(itcEnt.listing.status === 'listed' && itcEnt.listing.nse === 'ITC', 'Phase A: ITC listed')
assert(itcEnt.aliasKey === 'itc', 'Phase A: ITC alias lock')
assert(
  resolveFinanceEntityClosest('ITC Ltd buy or sell').aliasKey === 'itc',
  'Fix-0: ITC closest lock'
)

const infosysEnt = resolveFinanceEntity(
  'Infosys reported Q1 FY27 revenue of ₹48,211 crore'
)
assert(
  infosysEnt.listing.status === 'listed' && infosysEnt.listing.nse === 'INFY',
  'Phase A: Infosys listed'
)
assert(infosysEnt.aliasKey === 'infosys' || infosysEnt.aliasKey === 'infy', 'Phase A: Infosys alias')

const conflict = reconcileListingWithEvidence(
  listingMetaForAlias('cleanmax'),
  'Cleanmax remains a private company with no stock listing and no NSE listing'
)
assert(conflict.status === 'unclear', 'Phase A: evidence conflict → unclear not silent unlisted')

const emptyEv = reconcileListingWithEvidence(listingMetaForAlias('cleanmax'), '')
assert(emptyEv.status === 'listed', 'Phase A: empty evidence does not wipe listed prior')

assert(
  buildFinancePrivateCompanyGateBlock().includes('unknown ≠ unlisted') ||
    buildFinancePrivateCompanyGateBlock().includes('Listing status unknown'),
  'Phase A: private gate encodes unknown ≠ unlisted'
)

// ── Phase B: search control-flow ─────────────────────────────────────────────
const valAsk = 'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA?'
assert(messageHasForwardTargetOnlyFy(valAsk) === true, 'Phase B: FY28 is forward target only')
const valPasses = buildFinanceSearchQueryPasses(valAsk, 'company')
assert(
  /NSE|BSE|share price|CLEANMAX/i.test(valPasses[0] ?? ''),
  'Phase B: first pass is listing/quote not P&L'
)
assert(valPasses.some((q) => /CLEANMAX/i.test(q)), 'Phase B: ticker CLEANMAX in query set')
assert(
  !valPasses.some((q) => /pre-IPO|unlisted share/i.test(q)),
  'Phase B: registry-listed Cleanmax skips unlisted/pre-IPO pass'
)
assert(
  !valPasses.some((q) => /\bFY28\b/i.test(q)),
  'Phase B: vs FY28 does not appear in planned queries'
)
const pnlOnlyB =
  'Clean Max Enviro Energy Solutions Q1 revenue ₹832 crore PAT ₹55 crore EBITDA ₹494 crore operating cash flow ₹100 crore India enviro'
assert(financeEvidenceHasQuoteCue(pnlOnlyB) === false, 'Phase B: P&L+OCF is not quote cue')
assert(
  financeSearchShouldEarlyStop({
    message: valAsk,
    mode: 'company',
    evidenceSoFar: pnlOnlyB,
  }) === false,
  'Phase B: do not early-stop valuation on P&L+OCF alone'
)
assert(
  financeSearchShouldEarlyStop({
    message: valAsk,
    mode: 'company',
    evidenceSoFar: pnlOnlyB + ' NSE:CLEANMAX share price ₹1,312',
  }) === true,
  'Phase B: early-stop OK once quote cue present'
)
assert(
  isFinanceLivePackFresh(
    buildFinanceLivePackStub({
      mode: 'company',
      entity: 'Clean Max Enviro Energy Solutions',
      rawEvidence: pnlOnlyB,
    }),
    'company',
    { message: valAsk }
  ) === false,
  'Phase B: valuation ask + no quote in pack → not fresh'
)

// ── Phase C: extract listing / price / mcap / shares / debt ───────────────────
assert(
  requiredLiveFieldsForMode('company', { valuationAsk: true }).includes('listing_status'),
  'Phase C: valuation ask requires listing_status'
)
assert(
  requiredLiveFieldsForMode('company', { valuationAsk: true }).includes('market_cap'),
  'Phase C: valuation ask requires market_cap'
)
const quoteFixture = `NSE:CLEANMAX BSE:544717 Share price ₹1,312.15. Market capitalisation ₹15,550 crore. Equity capital ₹11.71 crore. Net debt ₹2,100 crore.`
const cFields = extractFinanceLiveFields(
  `At ₹1,350 is Cleanmax fair?\n\n${quoteFixture}`,
  'company',
  { valuationAsk: true }
).fields
assert(
  cFields.some((f) => f.key === 'listing_status' && f.status === 'filled' && /listed/i.test(String(f.value))),
  'Phase C: extract listing_status from NSE/BSE'
)
assert(
  cFields.some((f) => f.key === 'ticker' && f.status === 'filled' && /CLEANMAX/i.test(String(f.value))),
  'Phase C: extract ticker CLEANMAX'
)
assert(
  cFields.some(
    (f) =>
      f.key === 'last_price' &&
      f.status === 'filled' &&
      f.source === 'market' &&
      /1,?312/.test(String(f.value))
  ),
  'Phase C: market share price preferred over user At ₹1,350'
)
assert(
  cFields.some((f) => f.key === 'market_cap' && f.status === 'filled' && /15,?550/.test(String(f.value))),
  'Phase C: extract market_cap'
)
assert(
  cFields.some((f) => f.key === 'net_debt' && f.status === 'filled'),
  'Phase C: extract net_debt'
)
const regOnly = applyListingRegistryToFields(
  extractFinanceLiveFields('', 'company', { valuationAsk: true }).fields,
  listingMetaForAlias('cleanmax')
)
assert(
  regOnly.some((f) => f.key === 'listing_status' && /CLEANMAX/i.test(String(f.value))),
  'Phase C: registry fills listing when evidence empty'
)
assert(
  regOnly.some((f) => f.key === 'ticker' && f.value === 'CLEANMAX'),
  'Phase C: registry fills ticker'
)

// ── Phase D: valuation compute / refuse ──────────────────────────────────────
const thinPack = (() => {
  const stub = buildFinanceLivePackStub({
    mode: 'company',
    entity: 'Clean Max Enviro',
    rawEvidence: 'Q1 EBITDA ₹494 crore',
  })
  let fields = extractFinanceLiveFields(
    'At ₹1,350 stretched vs FY28\n\nQ1 EBITDA ₹494 crore',
    'company',
    { valuationAsk: true }
  ).fields
  fields = applyUserStatedPriceToFields(fields, 'At ₹1,350 stretched vs FY28')
  return { ...stub, fields }
})()
const thinCompute = computeValuationSnapshot(
  thinPack,
  'At ₹1,350 is Cleanmax stretched vs FY28 EBITDA?'
)
assert(thinCompute.refuseEvMultiple === true, 'Phase D: refuse EV without mcap')
assert(thinCompute.refusePeerMultiples === true, 'Phase D: refuse peer multiples when empty')
assert(thinCompute.mark.value === 1350, 'Phase D: user mark parsed')
assert(
  thinCompute.ebitdaAnnualizedRunRateCrore === 494 * 4 ||
    thinCompute.ebitdaCrore === 494,
  'Phase D: EBITDA extracted'
)
assert(
  formatValuationComputeBlock(thinCompute).includes('EV_EBITDA: REFUSED'),
  'Phase D: block says EV refused'
)
assert(
  formatValuationComputeBlock(thinCompute).includes('LABELED') ||
    formatValuationComputeBlock(thinCompute).toLowerCase().includes('forward'),
  'Phase D: forward FY labeled scenario note'
)

const fullPack = (() => {
  const stub = buildFinanceLivePackStub({
    mode: 'company',
    entity: 'Clean Max Enviro',
    rawEvidence: 'mcap',
  })
  const fields = extractFinanceLiveFields(
    'Market capitalisation ₹15,550 crore. Net debt ₹2,100 crore. Q1 EBITDA ₹494 crore. Peers Adani Green EV/EBITDA 18x.',
    'company',
    { valuationAsk: true }
  ).fields
  return { ...stub, fields }
})()
const fullCompute = computeValuationSnapshot(fullPack, 'Cleanmax valuation')
assert(fullCompute.refuseEvMultiple === false, 'Phase D: allow EV when mcap+debt+EBITDA')
assert(fullCompute.impliedEvEbitda != null, 'Phase D: implied EV/EBITDA set')
assert(fullCompute.refusePeerMultiples === false, 'Phase D: peers filled → allow peer refs')

// ── Phase E: prompt contract ─────────────────────────────────────────────────
const ePhrase = buildExplorerFinancePhraseBlock(
  detectFinanceMode('At ₹1,350 is Cleanmax stretched vs FY28?'),
  'At ₹1,350 is Cleanmax stretched vs FY28?'
)
assert(ePhrase.includes('VALUATION COMPUTE'), 'Phase E: explorer obeys VALUATION COMPUTE')
assert(ePhrase.includes('LISTING FACT'), 'Phase E: explorer obeys LISTING FACT')
assert(
  /Analysis asks|no hold/i.test(ePhrase),
  'Phase E: analysis ≠ trade call'
)
assert(ePhrase.includes('listing_status'), 'Phase E: valuation checklist includes listing_status')
assert(
  buildFinanceConceptBlock('company').includes('VALUATION COMPUTE'),
  'Phase E: valuation concept references compute'
)
assert(
  buildFinancePrivateCompanyGateBlock().includes('VALUATION COMPUTE'),
  'Phase E: private gate references compute'
)
assert(
  buildFinanceTier3SearchHardeningAppendix().includes('FIRST') ||
    buildFinanceTier3SearchHardeningAppendix().includes('NSE'),
  'Phase E: Tier3 hardens NSE/quote-first'
)
assert(
  buildFinanceModeOutputShapeBlock('company').includes('VALUATION COMPUTE'),
  'Phase E: company output shape references compute'
)

const watch = buildFinanceExecutorWatchlistBlock(
  { ...pack, gaps: ['ocf_fcf', 'peers'] },
  parseFinanceVerdict({
    action: 'wait',
    urgency: 'only_after_proof_point',
    horizon: 'next print',
    conviction: 'low',
    thesis_one_liner: 'need OCF',
    assumptions: ['filings'],
    falsifier: 'OCF miss',
    live_anchors: [],
    graph_delta: 'no prior',
    mode_basis: 'fundamental',
    do_not_do: 'do not add',
    next_proof_point: 'Q2 OCF',
    disclaimer_frame: 'decision support',
  })
)
assert(watch.includes('Proof point'), 'executor proof point')
assert(watch.includes('ocf_fcf'), 'executor gap')

// ── Arithmetic goldens (prior) ───────────────────────────────────────────────
assert(
  computeFinanceMetrics(`Tesla Q2 revenue $28.24 billion up 26%. Operating expenses increased 47%.`)
    .derived.incrementalOpexPerRevenueDollar == null,
  'G1 no invented OpEx/$'
)
const eternal = computeFinanceMetrics(
  `Blinkit adjusted EBITDA ₹102 crore. Inventory losses ₹308 crore already included in COGS. Food delivery EBITDA ₹606 crore.`
)
assert(eternal.extracted.inventoryLossAlreadyInEbitda === true, 'G3 layering')
assert(
  scanFinanceArithmeticRisks(
    flattenAnalystOutputForScan({
      t: 'cash drag from shrinkage is 3× EBITDA so net-subsidised',
    }),
    eternal
  ).some((w) => w.code === 'inventory_loss_double_count'),
  'G3 soft scan'
)

const pe = computeFinanceMetrics(`Valued at ₹2.86 trillion. Net profit ₹92 crore in the quarter.`)
assert(pe.derived.trailingPeFromAnnualizedPat != null, 'G4 annualised PE')

const bundle = buildCapabilityBundle({
  pipelineAgent: 'analyst',
  specialistRole: 'finance_investing',
  domainLabel: 'Finance',
  captureContent: 'Should I buy Eternal after Q1?',
  financeMode: 'verdict',
})
assert(bundle.capabilitiesBlock.includes('FINANCE CONCEPT MODULES'), 'concepts in bundle')
assert(bundle.capabilitiesBlock.includes('portfolio'), 'portfolio in concepts')
assert(bundle.artifacts.finance_mode === 'verdict', 'mode artifact')

// ── Phase F: hard output gate ────────────────────────────────────────────────
const gateAsk = 'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA?'
const gateThinStub = buildFinanceLivePackStub({
  mode: 'company',
  entity: 'Clean Max Enviro Energy Solutions',
  rawEvidence: 'Q1 EBITDA ₹494 crore',
})
let gateFields = extractFinanceLiveFields(`${gateAsk}\n\nQ1 EBITDA ₹494 crore`, 'company', {
  valuationAsk: true,
  entityHint: 'Clean Max Enviro',
}).fields
gateFields = applyListingRegistryToFields(gateFields, listingMetaForAlias('cleanmax'))
gateFields = applyUserStatedPriceToFields(gateFields, gateAsk)
const gatePack = {
  ...gateThinStub,
  fields: gateFields,
  gaps: gateFields.filter((f) => f.status === 'not_retrieved').map((f) => f.key),
}
const badGateProse = `Cleanmax is unlisted — no live market quote. Peers like Greenko trade at 6–8x EV/EBITDA. My read is hold, but conditionally — do not add. Do you have a current market price? The company did not disclose net debt.`
const badGate = applyFinanceOutputGate({ text: badGateProse, message: gateAsk, pack: gatePack })
assert(!badGate.ok, 'Phase F: bad Cleanmax prose fails gate')
assert(
  badGate.violations.some((v) => v.code === 'false_unlisted'),
  'Phase F: false_unlisted'
)
assert(
  badGate.violations.some((v) => v.code === 'invented_ev_multiple'),
  'Phase F: invented_ev_multiple'
)
assert(
  badGate.violations.some((v) => v.code === 'invented_peer_multiple'),
  'Phase F: invented_peer_multiple'
)
assert(
  badGate.violations.some((v) => v.code === 'ask_user_price'),
  'Phase F: ask_user_price'
)
assert(
  badGate.violations.some((v) => v.code === 'decision_on_analysis'),
  'Phase F: decision_on_analysis'
)
assert(
  badGate.correctionFooter != null &&
    /CORRECTION \(finance output gate/i.test(badGate.correctionFooter),
  'Phase F: CORRECTION footer for logs'
)
assert(
  !/CORRECTION \(finance output gate/i.test(badGate.gatedText),
  'Phase F: gatedText has no CORRECTION (R3)'
)
const goodGate = applyFinanceOutputGate({
  text: `NSE:CLEANMAX is listed. At ₹1,350, EV/EBITDA is refused — market_cap and net_debt not_retrieved. Peers not_retrieved.`,
  message: gateAsk,
  pack: gatePack,
})
assert(goodGate.ok, 'Phase F: honest thin pack prose passes')

// ── Phase G: shared honesty + checklist valuation + freshness ────────────────
const gHonesty = buildSharedFinanceHonestyBlocks({
  message: gateAsk,
  pack: gatePack,
})
assert(/LISTING FACT/i.test(gHonesty), 'Phase G: shared honesty LISTING FACT')
assert(/VALUATION COMPUTE/i.test(gHonesty), 'Phase G: shared honesty VALUATION COMPUTE')
assert(
  buildFinanceChecklistSearchPrompt(gateAsk).includes('VALUATION / LISTING RETRIEVAL'),
  'Phase G: checklist asks for listing/mcap on valuation'
)
const gMapped = applyChecklistToLiveFields([], {
  market_capitalisation: { value: '₹15,550 crore', status: 'found', source_note: 'NSE' },
  ticker_or_company: 'CLEANMAX',
  debt_and_liquidity: { value: 'Net debt ₹2,100 crore', status: 'found' },
})
assert(
  gMapped.some((f) => f.key === 'market_cap' && /15,?550/.test(String(f.value))),
  'Phase G: checklist→market_cap'
)
assert(
  gMapped.some((f) => f.key === 'ticker' && /CLEANMAX/i.test(String(f.value))),
  'Phase G: checklist→ticker'
)
assert(
  buildFinanceTier3SearchHardeningAppendix().includes('all agents'),
  'Phase G: hardening is shared all-agents'
)

// ── Fix-0: closest-match entity resolve ──────────────────────────────────────
for (const ask of ['cleanmax', 'Clean Max', 'CLEANMAX', 'clean max enviro']) {
  const closest = resolveFinanceEntityClosest(ask)
  assert(
    closest.confidence === 'high' && closest.aliasKey === 'cleanmax',
    `Fix-0: closest("${ask}") locks cleanmax`
  )
  assert(
    closest.listing.nse === 'CLEANMAX' && closest.listing.bse === '544717',
    `Fix-0: closest("${ask}") → NSE:CLEANMAX BSE:544717`
  )
}
assert(
  resolveFinanceEntity('cleenmax vs peers').aliasKey === 'cleanmax',
  'Fix-0: typo cleenmax locks via closest fallback'
)
assert(
  buildFinanceListingFactBlockForMessage('cleenmax valuation').includes('CLEANMAX'),
  'Fix-0: typo ask gets listed LISTING FACT'
)
assert(
  resolveFinanceEntityClosest('NVDA').aliasKey === 'nvidia',
  'Fix-0: NVDA ticker → nvidia'
)
assert(
  resolveFinanceEntityClosest('zomato').listing.ticker === 'ETERNAL',
  'Fix-0: zomato → ETERNAL'
)
const fix0Ambiguous = resolveFinanceEntityClosest('dixon or reliance results')
assert(
  fix0Ambiguous.needsClarification === true && fix0Ambiguous.aliasKey === null,
  'Fix-0: 2+ close matches → clarify, no silent lock'
)
assert(
  /Dixon Technologies/i.test(formatFinanceEntityClarifyPrompt(fix0Ambiguous)) &&
    /Reliance Industries/i.test(formatFinanceEntityClarifyPrompt(fix0Ambiguous)),
  'Fix-0: clarify prompt lists candidates'
)
const fix0Unknown = resolveFinanceEntityClosest('flurbotron industries update')
assert(
  fix0Unknown.aliasKey === null && fix0Unknown.listing.status === 'unknown',
  'Fix-0: unknown brand never invents listing'
)
assert(
  resolveFinanceEntityClosest('CLNE quarterly numbers').aliasKey !== 'cleanmax',
  'Fix-0: CLNE does not fuzzy-lock cleanmax'
)
assert(
  financeEvidenceIsWrongEntity(
    'cleenmax valuation',
    'Clean Energy Fuels NASDAQ: CLNE Q1 revenue $117.6M'
  ) === true,
  'Fix-0: wrong-entity filter survives typo lock'
)

// ── Fix-1: claim↔pack contract rewriter (body authority, not footer-only) ────
const fix1Soft = enforceFinanceClaimContract({
  text: `Cleanmax Enviro does not have a retrievable live secondary market quote this turn.\nListing status: not_retrieved.\nYour ₹1,350 mark is the only working price anchor.`,
  message: gateAsk,
  pack: gatePack,
})
assert(
  fix1Soft.violations.some((v) => v.code === 'false_unlisted') && fix1Soft.rewritten,
  'Fix-1: soft-unlisted euphemisms caught and rewritten'
)
assert(
  !/retrievable\s+live/i.test(fix1Soft.text) &&
    !/\blisting[\s_-]?status\b[^.\n]{0,15}\bnot[_\s-]?retrieved\b/i.test(fix1Soft.text),
  'Fix-1: euphemisms gone from body'
)
assert(
  /LISTING FACT/i.test(fix1Soft.text) && /CLEANMAX/i.test(fix1Soft.text),
  'Fix-1: body carries LISTING FACT / CLEANMAX'
)
assert(
  /last_price=not_retrieved this turn — not unlisted/i.test(fix1Soft.text),
  'Fix-1: quote gap labeled not_retrieved, not unlisted'
)
const fix1Gate = applyFinanceOutputGate({ text: badGateProse, message: gateAsk, pack: gatePack })
assert(fix1Gate.rewritten === true, 'Fix-1: gate rewrites bad body')
assert(
  !/\bunlisted\b/i.test(fix1Gate.rewrittenText.replace(/\bnot\s+unlisted\b/gi, '')),
  'Fix-1: rewritten body has no unlisted-as-fact'
)
assert(
  !/6\s*[-–]\s*8\s*[x×]/i.test(fix1Gate.rewrittenText) && !/Greenko/i.test(fix1Gate.rewrittenText),
  'Fix-1: invented multiples stripped from body'
)
assert(
  !/did\s+not\s+disclose/i.test(fix1Gate.rewrittenText) &&
    /not_retrieved after search/i.test(fix1Gate.rewrittenText),
  'Fix-1: not-disclosed rewritten to not_retrieved after search'
)
assert(
  fix1Gate.gatedText === fix1Gate.rewrittenText,
  'Fix-1: gatedText === rewrittenText (R3 no footer)'
)
const fix1Idem = enforceFinanceClaimContract({
  text: fix1Gate.rewrittenText,
  message: gateAsk,
  pack: gatePack,
})
assert(
  fix1Idem.violations.length === 0 && fix1Idem.rewritten === false,
  'Fix-1: rewrite is idempotent'
)
assert(
  /LISTING FACT/i.test(
    rewriteFinanceNarrative('Cleanmax is unlisted with no live secondary quote.', {
      message: gateAsk,
      pack: gatePack,
    })
  ),
  'Fix-1: narrative helper rewrites agent fields'
)

// ── Fix-2: deterministic FINANCE HEADER + buffered valuation/verdict turns ───
const fix2Header = buildFinanceDeterministicHeader({ message: gateAsk, pack: gatePack })
assert(/^FINANCE HEADER/.test(fix2Header), 'Fix-2: header is server-authored block')
assert(
  /Listing: LISTED/.test(fix2Header) && /CLEANMAX/.test(fix2Header) && /544717/.test(fix2Header),
  'Fix-2: header carries LISTED / CLEANMAX / 544717'
)
assert(
  !/Listing:[^\n]*not_retrieved/i.test(fix2Header),
  'Fix-2: listing never not_retrieved for registry-listed name'
)
assert(
  /Mark: [^\n]*1,350[^\n]*source=user_stated/.test(fix2Header),
  'Fix-2: header mark from At ₹1,350 (user_stated)'
)
assert(
  /Independent quote: not_retrieved/.test(fix2Header),
  'Fix-2: quote status not_retrieved on thin pack (explicit, never unlisted)'
)
assert(!/\bunlisted\b/i.test(fix2Header), 'Fix-2: header never says unlisted for Cleanmax')
assert(/EV\/EBITDA: REFUSED/.test(fix2Header), 'Fix-2: header EV REFUSED on thin pack')
assert(/Peers: not_retrieved/.test(fix2Header), 'Fix-2: header peers not_retrieved')
assert(/Gaps \(not_retrieved\): [^\n]*market_cap/.test(fix2Header), 'Fix-2: header gaps list')
const fix2FullHeader = buildFinanceDeterministicHeader({ message: 'Cleanmax valuation', pack: fullPack })
assert(
  /EV\/EBITDA: ~[\d.]+×/.test(fix2FullHeader),
  'Fix-2: header shows computed EV when inputs present'
)
assert(shouldBufferFinanceTurn(gateAsk) === true, 'Fix-2: valuation ask buffers')
assert(shouldBufferFinanceTurn('Should I buy Eternal here?') === true, 'Fix-2: verdict ask buffers')
assert(
  shouldBufferFinanceTurn('Explain what EBITDA means to a beginner') === false,
  'Fix-2: concept ask streams normally'
)
const fix2Ambiguous = resolveFinanceEntityClosest('dixon or reliance results')
const fix2Clarify = formatFinanceEntityClarifyPrompt(fix2Ambiguous)
assert(
  fix2Ambiguous.needsClarification && fix2Clarify.trim().length > 0,
  'Fix-2: ambiguous ask yields non-empty clarify prompt'
)
assert(
  /will not assume a listing/i.test(fix2Clarify) && !/\bunlisted\b/i.test(fix2Clarify),
  'Fix-2: clarify prompt does not invent listing'
)

// ── Fix-3: real quote path for listed tickers (offline — pure helpers) ───────
const fix3Snapshot: FinanceQuoteSnapshot = {
  symbol: 'CLEANMAX.NS',
  last_price: 1312.15,
  currency: 'INR',
  change_pct: -0.82,
  as_of: '2026-08-03T10:00:00.000Z',
  source: 'yahoo',
  market_cap: 15_550 * 1e7,
}
const fix3Fields = applyQuoteSnapshotToFields(gatePack.fields, fix3Snapshot)
assert(
  fix3Fields.some((f) => f.key === 'last_price' && f.source === 'market' && /1,?312/.test(String(f.value))),
  'Fix-3: yahoo snapshot fills last_price source=market'
)
assert(
  fix3Fields.some((f) => f.key === 'market_cap' && /15,?550/.test(String(f.value))),
  'Fix-3: market_cap from yahoo meta'
)
const fix3Header = buildFinanceDeterministicHeader({
  message: gateAsk,
  pack: { ...gatePack, fields: fix3Fields },
})
assert(
  /Independent quote: filled/.test(fix3Header) && /Mark: [^\n]*source=market/.test(fix3Header),
  'Fix-3: header shows Independent quote: filled + mark source=market'
)
const fix3Fail: FinanceQuoteSnapshot = {
  ...fix3Snapshot,
  last_price: null,
  source: 'unavailable',
  market_cap: null,
}
const fix3FailFields = applyQuoteSnapshotToFields(gatePack.fields, fix3Fail)
assert(fix3FailFields === gatePack.fields, 'Fix-3: vendor fail leaves fields untouched')
assert(
  fix3FailFields.some(
    (f) => f.key === 'last_price' && f.source === 'user_stated' && /1,?350/.test(String(f.value))
  ),
  'Fix-3: user_stated mark preserved when vendor unavailable'
)
assert(
  fix3FailFields.some((f) => f.key === 'listing_status' && /listed/i.test(String(f.value))),
  'Fix-3: listing never wiped by vendor failure'
)
const fix3Syms = yahooSymbolCandidates({ listing: listingMetaForAlias('cleanmax') })
assert(
  fix3Syms.includes('CLEANMAX.NS') && fix3Syms.includes('544717.BO'),
  'Fix-3: NSE→.NS + BSE→.BO symbol candidates'
)
assert(
  yahooSymbolCandidates({ listing: listingMetaForAlias('nvidia') })[0] === 'NVDA',
  'Fix-3: US listing keeps plain symbol'
)
assert(
  parseYahooChartMeta({ chart: { result: [] } }, 'X') === null,
  'Fix-3: unparseable yahoo body → null, never invented'
)
assert(
  shouldAttemptQuoteVendor(listingMetaForAlias('cleanmax')) === true &&
    shouldAttemptQuoteVendor({ status: 'unknown' }) === false,
  'Fix-3: vendor auto-attempts listed tickers only'
)

// ── Fix-4: typed search miss + quote-only retry + pack listing invariant ────
const fix4Note = formatFinanceSearchMissNote(resolveFinanceEntity(gateAsk))
assert(
  /SEARCH MISS \(typed\)/.test(fix4Note) &&
    /\blisted\b/i.test(fix4Note) &&
    /CLEANMAX/i.test(fix4Note) &&
    /not_retrieved/.test(fix4Note) &&
    /not unlisted/i.test(fix4Note),
  'Fix-4: miss note = listed + CLEANMAX + not_retrieved + not unlisted'
)
assert(
  financeEvidenceHasQuoteCue(fix4Note) === false,
  'Fix-4: typed miss note never counts as a retrieved quote'
)
assert(
  /unknown/i.test(formatFinanceSearchMissNote(resolveFinanceEntity('Acme Widgets fair value?'))),
  'Fix-4: unknown-listing miss note stays unknown ≠ unlisted'
)
const fix4QuotePasses = buildFinanceQuoteOnlyPasses(gateAsk)
assert(
  fix4QuotePasses.length >= 1 &&
    fix4QuotePasses.length <= 2 &&
    fix4QuotePasses.some((q) => /CLEANMAX/i.test(q)) &&
    fix4QuotePasses.every((q) => /Trendlyne|Moneycontrol|NSE/i.test(q)),
  'Fix-4: quote-only retry passes target CLEANMAX on Trendlyne/Moneycontrol/NSE'
)
assert(
  buildFinanceQuoteOnlyPasses('Is Acme Widgets fair at ₹100?').length === 0,
  'Fix-4: no quote-only passes for unknown listing'
)
const fix4Broken: FinanceLivePack = {
  ...gatePack,
  raw_evidence: '',
  fields: gatePack.fields.map((f) =>
    f.key === 'listing_status' || f.key === 'ticker'
      ? { ...f, status: 'not_retrieved' as const, value: null }
      : f
  ),
}
const fix4Repaired = assertFinancePackListingInvariant(fix4Broken, gateAsk)
assert(
  fix4Repaired.fields.some(
    (f) =>
      f.key === 'listing_status' &&
      f.status === 'filled' &&
      /listed/i.test(String(f.value)) &&
      /CLEANMAX/i.test(String(f.value))
  ),
  'Fix-4: invariant repairs not_retrieved listing → listed from registry'
)
assert(
  !fix4Repaired.gaps.includes('listing_status'),
  'Fix-4: repaired listing_status leaves gaps'
)
assert(
  assertFinancePackListingInvariant(fix4Repaired, gateAsk) === fix4Repaired,
  'Fix-4: invariant idempotent on healthy pack'
)
const fix4Noted = attachFinanceSearchMissNote(fix4Repaired, gateAsk)
assert(
  fix4Noted.source_notes.some((n) => /SEARCH MISS \(typed\)/.test(n) && /not_retrieved/.test(n)),
  'Fix-4: thin quote path attaches typed miss note to pack source_notes'
)
assert(
  !/\bunlisted\b/i.test(
    buildFinanceDeterministicHeader({ message: gateAsk, pack: fix4Noted }).replace(
      /\bnot\s+unlisted\b/gi,
      ''
    )
  ),
  'Fix-4: header stays LISTED (never unlisted) after miss-note pack'
)

// ── Fix-5: arithmetic hard gate (prose margins vs pack) + prompt shrink ─────
const fix5Stub = buildFinanceLivePackStub({
  mode: 'company',
  entity: 'Clean Max Enviro Energy Solutions',
  rawEvidence: 'Q1 FY27 revenue ₹832 crore EBITDA ₹494 crore',
})
let fix5Fields = extractFinanceLiveFields(
  `${gateAsk}\n\nClean Max Enviro Energy Solutions Q1 FY27 revenue ₹832 crore. Q1 FY27 EBITDA ₹494 crore.`,
  'company',
  { valuationAsk: true, entityHint: 'Clean Max Enviro' }
).fields
fix5Fields = applyListingRegistryToFields(fix5Fields, listingMetaForAlias('cleanmax'))
fix5Fields = applyUserStatedPriceToFields(fix5Fields, gateAsk)
const fix5Pack: FinanceLivePack = { ...fix5Stub, fields: fix5Fields }
const fix5Implied = computeImpliedEbitdaMargin(fix5Pack)
assert(
  fix5Implied != null && Math.abs(fix5Implied.marginPct - 59.375) < 0.5,
  'Fix-5: pack revenue 832 + EBITDA 494 imply ~59.4% margin'
)
const fix5Wrong = enforceFinanceArithmeticContract({
  text: 'EBITDA margin compressed 31 percentage points from ~71% to ~40%.',
  message: gateAsk,
  pack: fix5Pack,
})
assert(
  fix5Wrong.violations.some((v) => v.code === 'margin_arithmetic_mismatch') &&
    /59\.4/.test(fix5Wrong.text) &&
    !/~40\s*%/.test(fix5Wrong.text) &&
    !/31\s*percentage/.test(fix5Wrong.text),
  'Fix-5: wrong ~40% endpoint + false pp claim rewritten to computed ~59.4%'
)
assert(
  (() => {
    const r = enforceFinanceArithmeticContract({
      text: 'EBITDA margin compressed 12 percentage points from ~71% to ~59%.',
      message: gateAsk,
      pack: fix5Pack,
    })
    return (
      r.violations.some((v) => v.code === 'margin_arithmetic_mismatch') &&
      !/12\s*percentage/.test(r.text) &&
      /prior-period margin is not in the pack/i.test(r.text)
    )
  })(),
  'Fix-5: correct current endpoint + inventable prior pp is FAIL CLOSED'
)
assert(
  enforceFinanceArithmeticContract({
    text: fix5Wrong.text,
    message: gateAsk,
    pack: fix5Pack,
  }).rewritten === false,
  'Fix-5: arithmetic rewrite idempotent'
)
const fix5Gate = applyFinanceOutputGate({
  text: 'EBITDA margin was ~40% in Q1 on these numbers.',
  message: gateAsk,
  pack: fix5Pack,
})
assert(
  !fix5Gate.ok &&
    fix5Gate.violations.some((v) => v.code === 'margin_arithmetic_mismatch') &&
    /59\.4/.test(fix5Gate.rewrittenText),
  'Fix-5: Fix-1 output gate path runs the arithmetic contract'
)
assert(
  applyFinanceOutputGate({ text: 'EBITDA margin was ~40% in Q1.', message: gateAsk, pack: gatePack })
    .violations.every((v) => v.code !== 'margin_arithmetic_mismatch'),
  'Fix-5: no revenue in pack → arithmetic gate stays open'
)
const fix5Phrase = buildExplorerFinancePhraseBlock(detectFinanceMode(gateAsk), gateAsk)
assert(
  /FINANCE HEADER/.test(fix5Phrase) &&
    /authoritative/i.test(fix5Phrase) &&
    /narrate below/i.test(fix5Phrase),
  'Fix-5: explorer phrase demotes to FINANCE HEADER / COMPUTE authority'
)
assert(
  ((fix5Phrase.split('FINANCE LIVE FIELD CHECKLIST')[0] ?? '').match(/Forbidden/g) ?? []).length <= 1,
  'Fix-5: explorer voice keeps a single Forbidden list (no essays)'
)
assert(
  /FINANCE HEADER/.test(buildFinancePrivateCompanyGateBlock()) &&
    buildFinancePrivateCompanyGateBlock().split('\n').length <= 8,
  'Fix-5: private gate compact + header-authoritative'
)

console.log('finance-domain-golden: ok (full planned coverage)')
