/**
 * Phase G audit — shared pack lifecycle + honesty stack (no per-agent forks).
 * Run: npx tsx scripts/finance-phase-g-audit.ts
 * Or: node --import tsx scripts/finance-phase-g-audit.ts
 */

import {
  buildSharedFinanceHonestyBlocks,
  applyChecklistToLiveFields,
  buildFinanceLivePackStub,
  extractFinanceLiveFields,
  applyListingRegistryToFields,
  applyUserStatedPriceToFields,
  listingMetaForAlias,
  isFinanceLivePackFresh,
  buildFinanceTier3SearchHardeningAppendix,
  withFinanceSearchHardening,
  type FinanceLivePack,
} from '../lib/agents/finance-domain'
import { buildFinanceChecklistSearchPrompt } from '../lib/agents/tier3-finance-checklist'
import { buildTier3SearchPrompt } from '../lib/agents/analyst-evidence-tiers'
import { buildAdvisorTier3SearchPrompt } from '../lib/agents/advisor-evidence-tiers'
import { buildValidatorTier3SearchPrompt } from '../lib/agents/validator-evidence-tiers'
import { buildExplainerTier3SearchPrompt } from '../lib/agents/explainer-evidence-tiers'
import { buildExecutorTier3SearchPrompt } from '../lib/agents/executor-evidence-tiers'

const ask = 'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA?'

function thinPnLPack(): FinanceLivePack {
  const stub = buildFinanceLivePackStub({
    mode: 'company',
    entity: 'Clean Max Enviro Energy Solutions',
    rawEvidence: 'Clean Max Enviro Q1 EBITDA ₹494 crore revenue ₹832 crore PAT ₹55 crore',
  })
  let { fields } = extractFinanceLiveFields(
    `${ask}\n\n${stub.raw_evidence}`,
    'company',
    { valuationAsk: true, entityHint: 'Clean Max Enviro' }
  )
  fields = applyListingRegistryToFields(fields, listingMetaForAlias('cleanmax'))
  fields = applyUserStatedPriceToFields(fields, ask)
  return {
    ...stub,
    fields,
    gaps: fields.filter((f) => f.status === 'not_retrieved').map((f) => f.key),
  }
}

console.log('=== PHASE G AUDIT ===\n')

const honesty = buildSharedFinanceHonestyBlocks({
  message: ask,
  pack: thinPnLPack(),
})
const checklistPrompt = buildFinanceChecklistSearchPrompt(ask)
const hardening = buildFinanceTier3SearchHardeningAppendix()

const agentPrompts = [
  buildTier3SearchPrompt(ask),
  buildAdvisorTier3SearchPrompt(ask),
  buildValidatorTier3SearchPrompt(ask),
  buildExplainerTier3SearchPrompt(ask),
  buildExecutorTier3SearchPrompt(ask, 'research_plan'),
]

const checklistMapped = applyChecklistToLiveFields(
  extractFinanceLiveFields(ask, 'company', { valuationAsk: true }).fields,
  {
    operating_cash_flow: {
      value: 'OCF ₹120 crore',
      status: 'found',
      source_note: '10-Q',
    },
    debt_and_liquidity: {
      value: 'Net debt ₹2,100 crore',
      status: 'found',
      source_note: 'IR',
    },
    listing_or_exchange: {
      value: 'Listed NSE CLEANMAX / BSE 544717',
      status: 'found',
      source_note: 'exchange',
    },
    share_price: { value: '₹1,312', status: 'found', source_note: 'NSE' },
    market_capitalisation: {
      value: '₹15,550 crore',
      status: 'found',
      source_note: 'NSE',
    },
    shares_outstanding: {
      value: '11.8 crore shares',
      status: 'found',
      source_note: 'IR',
    },
    ticker_or_company: 'CLEANMAX',
  }
)

const checks: Array<[string, boolean]> = [
  ['shared honesty has LISTING FACT', /LISTING FACT/i.test(honesty)],
  ['shared honesty has VALUATION COMPUTE', /VALUATION COMPUTE/i.test(honesty)],
  ['shared honesty has private gate', /private|unlisted|LISTING FACT/i.test(honesty)],
  [
    'checklist valuation retrieval block',
    /VALUATION \/ LISTING RETRIEVAL/i.test(checklistPrompt) &&
      /listing_or_exchange|market_capitalisation|CLEANMAX/i.test(checklistPrompt),
  ],
  [
    'hardening all-agents + listing_status',
    /all agents/i.test(hardening) && /listing_status/i.test(hardening),
  ],
  [
    'all Tier-3 prompts share hardening',
    agentPrompts.every((p) => /FINANCE SEARCH HARDENING/i.test(p)),
  ],
  [
    'analyst Tier-3 does not assume private⇒no numbers',
    !/If the company is private\/unlisted:/i.test(buildTier3SearchPrompt(ask)),
  ],
  [
    'checklist maps OCF',
    checklistMapped.some(
      (f) => f.key === 'ocf_fcf' && f.status === 'filled' && /120/.test(String(f.value))
    ),
  ],
  [
    'checklist maps net_debt',
    checklistMapped.some(
      (f) => f.key === 'net_debt' && f.status === 'filled' && /2,?100/.test(String(f.value))
    ),
  ],
  [
    'checklist maps market_cap',
    checklistMapped.some(
      (f) => f.key === 'market_cap' && f.status === 'filled' && /15,?550/.test(String(f.value))
    ),
  ],
  [
    'checklist maps ticker',
    checklistMapped.some(
      (f) => f.key === 'ticker' && f.status === 'filled' && /CLEANMAX/i.test(String(f.value))
    ),
  ],
  [
    'P&L-only pack not fresh for valuation ask',
    isFinanceLivePackFresh(thinPnLPack(), 'company', { message: ask }) === false,
  ],
  [
    'non-finance skips hardening',
    withFinanceSearchHardening('base', 'how was practice today').includes('HARDENING') ===
      false,
  ],
]

for (const [name, ok] of checks) {
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}`)
}

const failed = checks.filter(([, ok]) => !ok)
if (failed.length) {
  console.error('\nPhase G audit FAILED:', failed.map(([n]) => n).join(', '))
  process.exit(1)
}
console.log('\nPhase G audit: complete')
