/**
 * PDF IR + re-resolve + graph impact filter audit.
 * Run: node --import tsx scripts/finance-full-os-deepen-audit.ts
 */

import assert from 'node:assert/strict'
import {
  scoreFinanceEvidenceUrl,
  looksLikePdfUrl,
  reResolveFinanceLivePackFromEvidence,
  financeEvidenceHasDeepenBlocks,
  extractDisclosureTableFacts,
  filterGraphContextForFinanceDecisionImpact,
  assessFinanceTableGaps,
  formatPageFetchEvidenceBlock,
  type FinanceLivePack,
} from '@/lib/agents/finance-domain'
import { extractFinanceIrPdfText } from '@/lib/agents/finance-domain/pdf-ir-extract'
import type { GraphContext } from '@/lib/agents/graph-retrieval'
import { formatGraphContextForAgent } from '@/lib/agents/graph-retrieval'

// --- PDF ranking: IR presentation outranks article snippet ---
assert(looksLikePdfUrl('https://ir.cleanmax.com/Q1FY27-presentation.pdf'), 'pdf path')
const irPdf = scoreFinanceEvidenceUrl(
  'https://ir.cleanmax.com/investors/Q1-FY27-results-presentation.pdf',
  'CleanMax Q1 FY27 investor presentation PDF'
)
const news = scoreFinanceEvidenceUrl(
  'https://www.livemint.com/market/cleanmax-q1-results/story.html',
  'CleanMax Q1 results story'
)
assert(irPdf > news, `IR PDF (${irPdf}) should rank above news (${news})`)
assert(irPdf >= 97, 'IR PDF score floor')

// --- Deepen block detection ---
const deepenedEvidence = `
Revenue ₹832 crore Adjusted EBITDA ₹494 crore PAT ₹55 crore

PAGE FETCH (1/1) [PDF]: https://ir.cleanmax.com/x.pdf — PDF IR (12 pages)
PDF IR (https://ir.cleanmax.com/x.pdf)
PAT attributable to owners ₹48.52 crore. Non-controlling interests ₹6.66 crore.
RE Power Sales EBITDA margin 83.7%. Net debt ₹11,809 crore. Finance costs ₹254.7 crore.
Depreciation ₹114.6 crore. 403 MW Power Sales commissioned. Power Sales revenue ₹528 crore.
`
assert(financeEvidenceHasDeepenBlocks(deepenedEvidence), 'deepen marker')

// --- Stage A extract from deepened evidence ---
const tableFacts = extractDisclosureTableFacts(deepenedEvidence, 'Clean Max', 'Q1 FY27')
assert(
  tableFacts.some((f) => f.metric === 'pat_owners' || /owners/i.test(f.label)),
  'NCI/owners extract after PDF block'
)

// --- Re-resolve rebuilds facts + calcs ---
const pack = reResolveFinanceLivePackFromEvidence({
  mode: 'company',
  message: 'CleanMax Q1 FY27 results margins segment and PAT bridge?',
  evidence: deepenedEvidence,
})
assert((pack.facts?.length ?? 0) >= 3, 're-resolve Stage A facts')
assert((pack.calcs?.length ?? 0) >= 1, 're-resolve Stage B calcs')
assert(/RE-RESOLVE/i.test(pack.source_notes.join(' ')), 'source note re-resolve')
assert(pack.raw_evidence.includes('PAGE FETCH'), 'keep page text in pack')

const tableAfter = assessFinanceTableGaps(pack.raw_evidence, {
  message: 'CleanMax Q1 FY27 results analysis',
})
assert(!tableAfter.needsTableDeepen || tableAfter.gaps.length < 2, 'tables filled enough after PDF text')

// Empty pdf extract fails cleanly
async function main() {
const emptyPdf = await extractFinanceIrPdfText(Buffer.alloc(0))
assert(!emptyPdf.ok && emptyPdf.error === 'pdf_empty', 'empty pdf rejected')

// Format block tags PDF
const block = formatPageFetchEvidenceBlock([
  {
    ok: true,
    url: 'https://ir.cleanmax.com/a.pdf',
    title: 'PDF IR (3 pages)',
    text: 'Net debt ₹1 crore',
    content_type: 'application/pdf',
    extract_kind: 'pdf',
  },
])
assert(/\[PDF\]/i.test(block), 'format tags PDF')

// --- Graph decision-impact hard filter ---
const mockCtx: GraphContext = {
  focal_idea: {
    id: 'f1',
    raw_content: 'CleanMax Q1 margin story and capital intensity',
    themes: ['finance'],
    status: 'active',
    idea_domain: 'finance',
    domain_field: null,
  },
  relevant_ideas: [
    {
      id: 'dixon',
      raw_content: 'Dixon Technologies EMS manufacturing capacity cycle',
      themes: ['hardware'],
      status: 'active',
      idea_domain: 'tech',
      domain_field: null,
      relevance_score: 0.9,
      relationship_type: 'related',
      hasInsight: false,
    },
    {
      id: 'tesla',
      raw_content: 'Tesla gross margin analogy for capital intensity',
      themes: ['auto'],
      status: 'active',
      idea_domain: 'auto',
      domain_field: null,
      relevance_score: 0.85,
      relationship_type: 'analogy',
      hasInsight: false,
    },
    {
      id: 'clean',
      raw_content: 'CleanMax RE services margin path and net debt watch',
      themes: ['finance'],
      status: 'active',
      idea_domain: 'finance',
      domain_field: null,
      relevance_score: 0.7,
      relationship_type: 'peer',
      hasInsight: true,
    },
  ],
  strong_edges: [],
  contradictions: [],
  cognitive_map: null,
  linguistic_profile: null,
  progression_history: [],
  feedback_history: [],
  metrics: {
    total_ideas: 3,
    total_active_edges: 0,
    focal_idea_edge_count: 0,
    focal_idea_avg_strength: 0,
  },
}

const filtered = filterGraphContextForFinanceDecisionImpact(mockCtx, {
  message: 'CleanMax Q1 FY27 hold or sell margins net debt?',
  evidenceSnippet: pack.raw_evidence,
  maxIdeas: 2,
})
assert(
  !filtered.relevant_ideas.some((i) => /Tesla/i.test(i.raw_content)),
  'Tesla decorative link removed'
)
const rendered = formatGraphContextForAgent(mockCtx, {
  narrativeConnectionFloor: 0.55,
  financeDecisionImpact: true,
  financeMessage: 'CleanMax Q1 FY27 results analysis',
  financeEvidenceSnippet: pack.raw_evidence,
})
assert(/decision-impact/i.test(rendered), 'finance filter notice in graph block')
assert(!/Tesla gross margin/i.test(rendered), 'Tesla not in agent graph block')

// Prior cache type sanity
const prior: FinanceLivePack = {
  mode: 'company',
  entity: 'Clean Max',
  as_of: new Date().toISOString(),
  source_notes: ['thin'],
  fields: [],
  raw_evidence: 'Revenue ₹832 crore only',
  search_queries: [],
  gaps: [],
}
const rebuilt = reResolveFinanceLivePackFromEvidence({
  mode: 'company',
  message: 'CleanMax Q1 analysis',
  evidence: deepenedEvidence,
  previous: prior,
})
assert(rebuilt.raw_evidence.length > prior.raw_evidence.length, 'evidence grows on re-resolve')

console.log('finance-full-os-deepen-audit: ok')
console.log('  irPdf score=', irPdf, 'facts=', pack.facts?.length, 'calcs=', pack.calcs?.length)
console.log('  kept graph ideas=', filtered.relevant_ideas.map((i) => i.id).join(','))
}

void main()