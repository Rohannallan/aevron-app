/**
 * Structured Tier-3 finance / filings checklist.
 * Retrieval alone is not enough — force extraction of capital-allocation and concentration fields.
 */

import { getAnthropic } from '@/lib/anthropic/client'
import { cleanModelJsonText, extractModelText } from '@/lib/agents/model-json'
import { isFilingsOrEarningsIntent } from '@/lib/agents/tier3-force'
import {
  detectFinanceMode,
  financeEvidenceLooksThin,
  formatFinanceMultiPassEvidenceBlock,
  buildFinanceTier3SearchHardeningAppendix,
  messageNeedsValuationSearch,
} from '@/lib/agents/finance-domain'
import { runSplitFinanceSearch } from '@/lib/agents/finance-domain/split-finance-search'

const MODEL = 'claude-sonnet-4-6'

export type FinanceChecklistField = {
  value: string | null
  status: 'found' | 'not_disclosed' | 'not_retrieved' | 'unclear'
  source_note?: string | null
}

export type FinanceFilingChecklist = {
  ticker_or_company: string | null
  period: string | null
  buyback_authorization: FinanceChecklistField
  buyback_executed_period: FinanceChecklistField
  buyback_executed_ytd: FinanceChecklistField
  debt_and_liquidity: FinanceChecklistField
  operating_cash_flow: FinanceChecklistField
  rd_expense: FinanceChecklistField
  major_commitments: FinanceChecklistField
  customer_concentration: FinanceChecklistField
  one_time_items_in_earnings: FinanceChecklistField
  segment_reporting_notes: FinanceChecklistField
  /** Phase G — valuation-ish captures */
  listing_or_exchange?: FinanceChecklistField
  share_price?: FinanceChecklistField
  market_capitalisation?: FinanceChecklistField
  shares_outstanding?: FinanceChecklistField
  missing_from_retrieval: string[]
  narrative_facts: string
}

const EMPTY_FIELD = (): FinanceChecklistField => ({
  value: null,
  status: 'not_retrieved',
  source_note: null,
})

export function isFinanceTier3ChecklistCapture(captureContent: string): boolean {
  if (isFilingsOrEarningsIntent(captureContent)) return true
  return /\b(nvidia|tesla|apple|microsoft|amazon|meta|google|alphabet|eternal|blinkit|zomato|revenue|\$[\d,.]+ ?b|operating\s+income|share\s+repurchase|capital\s+return|valuation|p\/e|market\s+cap|ebitda|₹|crore)\b/i.test(
    captureContent
  )
}

function fieldFromUnknown(raw: unknown): FinanceChecklistField {
  if (!raw || typeof raw !== 'object') return EMPTY_FIELD()
  const o = raw as Record<string, unknown>
  const statusRaw = String(o.status ?? 'not_retrieved')
  const status =
    statusRaw === 'found' ||
    statusRaw === 'not_disclosed' ||
    statusRaw === 'not_retrieved' ||
    statusRaw === 'unclear'
      ? statusRaw
      : 'not_retrieved'
  return {
    value: o.value != null ? String(o.value).slice(0, 500) : null,
    status,
    source_note: o.source_note != null ? String(o.source_note).slice(0, 200) : null,
  }
}

export function parseFinanceFilingChecklist(text: string): FinanceFilingChecklist | null {
  try {
    const parsed = JSON.parse(cleanModelJsonText(text)) as Record<string, unknown>
    return {
      ticker_or_company:
        parsed.ticker_or_company != null ? String(parsed.ticker_or_company).slice(0, 80) : null,
      period: parsed.period != null ? String(parsed.period).slice(0, 80) : null,
      buyback_authorization: fieldFromUnknown(parsed.buyback_authorization),
      buyback_executed_period: fieldFromUnknown(parsed.buyback_executed_period),
      buyback_executed_ytd: fieldFromUnknown(parsed.buyback_executed_ytd),
      debt_and_liquidity: fieldFromUnknown(parsed.debt_and_liquidity),
      operating_cash_flow: fieldFromUnknown(parsed.operating_cash_flow),
      rd_expense: fieldFromUnknown(parsed.rd_expense),
      major_commitments: fieldFromUnknown(parsed.major_commitments),
      customer_concentration: fieldFromUnknown(parsed.customer_concentration),
      one_time_items_in_earnings: fieldFromUnknown(parsed.one_time_items_in_earnings),
      segment_reporting_notes: fieldFromUnknown(parsed.segment_reporting_notes),
      listing_or_exchange: fieldFromUnknown(parsed.listing_or_exchange),
      share_price: fieldFromUnknown(parsed.share_price),
      market_capitalisation: fieldFromUnknown(parsed.market_capitalisation),
      shares_outstanding: fieldFromUnknown(parsed.shares_outstanding),
      missing_from_retrieval: Array.isArray(parsed.missing_from_retrieval)
        ? parsed.missing_from_retrieval.map(String).slice(0, 12)
        : [],
      narrative_facts: String(parsed.narrative_facts ?? '').slice(0, 4000),
    }
  } catch {
    return null
  }
}

function formatField(label: string, f: FinanceChecklistField): string {
  const v = f.value?.trim() || '—'
  const src = f.source_note ? ` (${f.source_note})` : ''
  return `- ${label}: [${f.status}] ${v}${src}`
}

/** Inject into Analyst EXTERNAL REFERENCES for finance captures. */
export function formatFinanceChecklistBlock(c: FinanceFilingChecklist): string {
  const valuationRows = [
    c.listing_or_exchange
      ? formatField('Listing / exchange', c.listing_or_exchange)
      : null,
    c.share_price ? formatField('Share price', c.share_price) : null,
    c.market_capitalisation
      ? formatField('Market capitalisation', c.market_capitalisation)
      : null,
    c.shares_outstanding
      ? formatField('Shares outstanding', c.shares_outstanding)
      : null,
  ].filter(Boolean)

  return `STRUCTURED FILING / CAPITAL CHECKLIST (Tier 3 extract — authoritative for these fields)
Company: ${c.ticker_or_company ?? 'unknown'} | Period: ${c.period ?? 'unknown'}

${formatField('Buyback AUTHORIZATION (board capacity, not spend)', c.buyback_authorization)}
${formatField('Buyback EXECUTED this period', c.buyback_executed_period)}
${formatField('Buyback EXECUTED YTD (if disclosed)', c.buyback_executed_ytd)}
${formatField('Debt / liquidity / commercial paper', c.debt_and_liquidity)}
${formatField('Operating cash flow', c.operating_cash_flow)}
${formatField('R&D expense', c.rd_expense)}
${formatField('Major commitments (cloud/lease/supply/investment)', c.major_commitments)}
${formatField('Customer concentration (direct customers % of revenue/AR)', c.customer_concentration)}
${formatField('One-time / unrealized items in earnings', c.one_time_items_in_earnings)}
${formatField('Segment / reporting reclassification notes', c.segment_reporting_notes)}
${valuationRows.length ? `\nVALUATION / LISTING FIELDS:\n${valuationRows.join('\n')}\n` : ''}
Missing from retrieval (do NOT invent; do NOT claim "missing from filings" if status is not_retrieved): ${(c.missing_from_retrieval.length ? c.missing_from_retrieval.join('; ') : 'none listed')}

NARRATIVE FACTS FROM RETRIEVAL:
${c.narrative_facts || '(none)'}

CHECKLIST RULES FOR ANALYST:
- Authorization ≠ irreversible cash allocation. Never say an authorization "forecloses reinvestment" without executed spend + evidence investment was cut.
- If customer_concentration status=found, you MUST use those figures — never say concentration is undisclosed.
- If buyback_authorization and buyback_executed_period differ, treat them as separate facts.
- Fields with status=not_retrieved are retrieval gaps, not company non-disclosure.
- If operating_cash_flow status=found, you MUST use that figure — never say OCF was unavailable or undisclosed.
- Distinguish P&L inventory/shrinkage from balance-sheet working-capital / inventory build — do not conflate into structural cash failure from one quarter.
- Listing/ticker/mcap: follow retrieved status; unknown ≠ unlisted; never invent EV/peer multiples.`
}

export function buildFinanceChecklistSearchPrompt(
  captureContent: string,
  priorEvidence?: string | null
): string {
  const prior = priorEvidence?.trim()
    ? `

PRIOR MULTI-PASS SEARCH EVIDENCE (extract checklist fields from this first; web_search only to fill gaps):
"""
${priorEvidence!.slice(0, 6000)}
"""
`
    : ''

  const valuationAsk = messageNeedsValuationSearch(captureContent)
  const valuationBlock = valuationAsk
    ? `

VALUATION / LISTING RETRIEVAL (required for this capture — do not skip):
- Search NSE/BSE/NASDAQ/NYSE listing status + ticker FIRST (e.g. CLEANMAX / 544717).
- Retrieve share price / last close and market capitalisation.
- Retrieve shares outstanding (or equity capital as proxy) and net debt / debt+cash if disclosed.
- Fill listing_or_exchange, share_price, market_capitalisation, shares_outstanding checklist fields.
- Put the same figures in narrative_facts with labels. Gaps = not_retrieved, never "unlisted" from memory.
`
    : ''

  return `You have web_search. Retrieve the latest company filing / earnings release / 10-Q / press release relevant to this capture and extract a STRUCTURED CHECKLIST.

CAPTURE:
"""
${captureContent.slice(0, 2500)}
"""
${prior}
Search priority: company 10-Q / 10-K / earnings release / official IR / company press statement, then reputable financial press (PTI, Economic Times) that cites figures.
Explicitly retrieve operating cash flow / cash from operations (and FCF if disclosed) — do not skip the cash flow statement.
${buildFinanceTier3SearchHardeningAppendix()}
${valuationBlock}
For EACH checklist field return JSON with:
{ "value": string|null, "status": "found"|"not_disclosed"|"not_retrieved"|"unclear", "source_note": string|null }

CRITICAL SEPARATIONS:
- buyback_authorization = board-authorized capacity (e.g. "additional $80B authorized, no expiration") — NOT cash spent.
- buyback_executed_period = actual shares repurchased / $ spent in the quarter (or stated period).
- customer_concentration = % of revenue (and AR if disclosed) for largest direct customers — look explicitly in 10-Q notes.
- major_commitments = R&D is separate; list cloud, lease, supply, investment commitments if disclosed.
- one_time_items_in_earnings = unrealized investment gains or other items that inflate GAAP net income.

Return ONLY valid JSON (no markdown):
{
  "ticker_or_company": "string|null",
  "period": "string|null",
  "buyback_authorization": { "value", "status", "source_note" },
  "buyback_executed_period": { "value", "status", "source_note" },
  "buyback_executed_ytd": { "value", "status", "source_note" },
  "debt_and_liquidity": { "value", "status", "source_note" },
  "operating_cash_flow": { "value", "status", "source_note" },
  "rd_expense": { "value", "status", "source_note" },
  "major_commitments": { "value", "status", "source_note" },
  "customer_concentration": { "value", "status", "source_note" },
  "one_time_items_in_earnings": { "value", "status", "source_note" },
  "segment_reporting_notes": { "value", "status", "source_note" },
  "listing_or_exchange": { "value", "status", "source_note" },
  "share_price": { "value", "status", "source_note" },
  "market_capitalisation": { "value", "status", "source_note" },
  "shares_outstanding": { "value", "status", "source_note" },
  "missing_from_retrieval": ["field keys you could not find"],
  "narrative_facts": "short prose of other material figures from retrieval only"
}

Do not invent numbers. If search fails, set status not_retrieved and explain in narrative_facts.`
}

export async function fetchFinanceFilingChecklist(
  captureContent: string,
  options?: { priorEvidence?: string | null }
): Promise<{ checklist: FinanceFilingChecklist; block: string } | null> {
  try {
    const t0 = performance.now()
    const searchMsg = await getAnthropic().messages.create({
      model: MODEL,
      max_tokens: 4500,
      tools: [{ type: 'web_search_20250305' as const, name: 'web_search' }],
      messages: [
        {
          role: 'user',
          content: buildFinanceChecklistSearchPrompt(
            captureContent,
            options?.priorEvidence
          ),
        },
      ],
    })
    console.log(
      '[tier3-finance-checklist] search_ms=%d',
      Math.round(performance.now() - t0)
    )

    const { text } = extractModelText(searchMsg)
    const checklist = parseFinanceFilingChecklist(text)
    if (!checklist) {
      // Fall back: use raw text as narrative if JSON parse failed
      const raw = text.trim()
      if (!raw) return null
      const fallback: FinanceFilingChecklist = {
        ticker_or_company: null,
        period: null,
        buyback_authorization: EMPTY_FIELD(),
        buyback_executed_period: EMPTY_FIELD(),
        buyback_executed_ytd: EMPTY_FIELD(),
        debt_and_liquidity: EMPTY_FIELD(),
        operating_cash_flow: EMPTY_FIELD(),
        rd_expense: EMPTY_FIELD(),
        major_commitments: EMPTY_FIELD(),
        customer_concentration: EMPTY_FIELD(),
        one_time_items_in_earnings: EMPTY_FIELD(),
        segment_reporting_notes: EMPTY_FIELD(),
        missing_from_retrieval: ['structured_parse_failed'],
        narrative_facts: raw.slice(0, 4000),
      }
      return { checklist: fallback, block: formatFinanceChecklistBlock(fallback) }
    }
    return { checklist, block: formatFinanceChecklistBlock(checklist) }
  } catch (err) {
    console.error('[tier3-finance-checklist] failed:', err)
    return null
  }
}

function mergeTier3Texts(...parts: Array<string | null | undefined>): string | null {
  const cleaned = parts
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter(Boolean)
  if (cleaned.length === 0) return null
  return cleaned.join('\n\n')
}

/**
 * Shared Tier-3 resolver for Analyst / Advisor / Validator / Explainer / Executor.
 * Finance asks: multi-pass search first; checklist when filings-like; general tool search
 * only when multi-pass (and checklist) still look thin.
 */
export async function resolveTier3ExternalMaterial(
  captureContent: string,
  generalFetch: () => Promise<string | null>
): Promise<{
  text: string | null
  financeChecklist: FinanceFilingChecklist | null
  multiPass?: {
    passes_run: number
    queries: string[]
    retrieval_diagnostics?: import('./finance-domain/retrieval-diagnostics').FinanceRetrievalDiagnostics
  }
}> {
  const finance = detectFinanceMode(captureContent)
  const checklistCapture = isFinanceTier3ChecklistCapture(captureContent)
  const financeAsk = finance.isFinanceDomainAsk || checklistCapture

  let multiPassBlock: string | null = null
  let multiPassMeta:
    | {
        passes_run: number
        queries: string[]
        retrieval_diagnostics?: import('./finance-domain/retrieval-diagnostics').FinanceRetrievalDiagnostics
      }
    | undefined

  if (financeAsk) {
    try {
      const mp = await runSplitFinanceSearch({
        message: captureContent,
        mode: finance.mode,
      })
      multiPassMeta = {
        passes_run: mp.passes_run,
        queries: mp.queries,
        retrieval_diagnostics: mp.retrieval_diagnostics,
      }
      const formatted = formatFinanceMultiPassEvidenceBlock({
        evidence: mp.evidence,
        queries: mp.queries,
        passes_run: mp.passes_run,
      })
      multiPassBlock = formatted.trim() || null
      console.log(
        '[tier3-multi-pass] agent-shared split passes=%d quote=%d results=%d miss=%s retrieval=%s unresolved=%s thin=%s hits_chars=%d',
        mp.passes_run,
        mp.quote_passes,
        mp.results_passes,
        mp.results_miss,
        mp.retrieval_diagnostics.status,
        mp.retrieval_diagnostics.fields_unresolved.join(','),
        financeEvidenceLooksThin(mp.evidence),
        mp.evidence.length
      )
    } catch (err) {
      console.error('[tier3-multi-pass] failed:', err)
    }
  }

  if (checklistCapture) {
    const structured = await fetchFinanceFilingChecklist(captureContent, {
      priorEvidence: multiPassBlock,
    })
    if (structured) {
      const thinAfterStructured =
        financeEvidenceLooksThin(structured.block) &&
        financeEvidenceLooksThin(multiPassBlock ?? '')
      const general = thinAfterStructured ? await generalFetch() : null
      const text = mergeTier3Texts(
        structured.block,
        multiPassBlock,
        general ? `ADDITIONAL CONTEXT\n${general}` : null
      )
      return { text, financeChecklist: structured.checklist, multiPass: multiPassMeta }
    }
  }

  if (multiPassBlock && !financeEvidenceLooksThin(multiPassBlock)) {
    return { text: multiPassBlock, financeChecklist: null, multiPass: multiPassMeta }
  }

  const general = await generalFetch()
  return {
    text: mergeTier3Texts(multiPassBlock, general),
    financeChecklist: null,
    multiPass: multiPassMeta,
  }
}
