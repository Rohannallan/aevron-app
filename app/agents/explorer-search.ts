import { getAnthropic } from '@/lib/anthropic/client'
import type { SearchResult } from '@/app/agents/explorer-types'
import { collectTextBlocks } from '@/app/agents/explorer-json-parse'
import { parseSearchResultsFromNotes } from '@/app/agents/explorer-search-format'

const HAIKU_MODEL = 'claude-haiku-4-5-20251001'

const FINANCE_SEARCH_NOTES_SYSTEM = `Run a web search for company / earnings / valuation facts and return concise research notes.

For each useful source include:
- title
- full URL
- one paragraph excerpt with the most relevant figures (revenue, EBITDA, PAT, capacity, guidance) including currency amounts and period tags when present

Prefer: company investor page / IR PDF / press release, PTI, Economic Times, Hindu Business Line, Reuters, Bloomberg, CNBC-TV18, Moneycontrol, Business Standard, SaurEnergy, SolarQuarter, Energetica, SEC/exchange filings.
Private/unlisted does NOT mean no numbers — look for company statements and trade-press reprints of the release.

ENTITY LOCK (critical):
- Stay on the company named in the query (legal / full name when provided).
- Discard similarly named but different entities (ticker collisions, US vs India peers, unrelated brands).
- If results look off-entity, search again with the quoted legal name + period + "Economic Times" OR "press release" OR "investor presentation".
- Quote exact figures from the article when available.

Do NOT output JSON. Plain text notes only.`

function financeSearchUserPrompt(
  query: string,
  maxResults: number,
  entityLock?: string
): string {
  const lock = entityLock?.trim()
    ? `\nENTITY LOCK: Only keep sources about "${entityLock.trim()}". Discard ticker collisions and similarly named unrelated companies.`
    : ''
  return `Search for: ${query}${lock}\nReturn up to ${maxResults} relevant sources with title, URL, and excerpt for each. If first results are off-entity or thin on figures, try alternate queries (legal name, press release, investor presentation, Economic Times / Reuters) before giving up.`
}

/**
 * Web search execution — finance-only as of Phase 1 (Decision 1: the general
 * explorer path no longer pre-fetches search results; Sonnet calls
 * `web_search` natively mid-stream instead, see app/agents/explorer.ts).
 * Default model is Haiku; pass options.model (e.g. Sonnet from the finance
 * results track) for extensive research.
 */
export async function executeSearch(
  query: string,
  maxResults: number,
  options: { finance: true; entityLock?: string; model?: string }
): Promise<SearchResult[]> {
  try {
    const response = await getAnthropic().messages.create({
      model: options.model?.trim() || HAIKU_MODEL,
      max_tokens: 2200,
      system: FINANCE_SEARCH_NOTES_SYSTEM,
      tools: [{ type: 'web_search_20250305', name: 'web_search' }],
      messages: [
        {
          role: 'user',
          content: financeSearchUserPrompt(query, maxResults, options.entityLock),
        },
      ],
    })

    const notes = collectTextBlocks(
      response.content as Array<{ type: string; text?: string }>
    )
    if (!notes) return []

    return await parseSearchResultsFromNotes(notes, query, maxResults)
  } catch (error) {
    console.error('[explorer-search] search execution failed:', error)
    return []
  }
}

export function serializeSearchResults(results: SearchResult[], query: string): string {
  if (results.length === 0) return ''

  const lines: string[] = [`WEB SEARCH RESULTS (query: "${query}")`]

  results.forEach((result, i) => {
    lines.push(`${i + 1}. ${result.title}`)
    lines.push(`   Source: ${result.url}`)
    lines.push(`   "${result.excerpt}"`)
    if (i < results.length - 1) lines.push('')
  })

  return lines.join('\n')
}
