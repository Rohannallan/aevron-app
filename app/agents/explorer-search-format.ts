import { getAnthropic } from '@/lib/anthropic/client'
import type { SearchResult } from '@/app/agents/explorer-types'
import { collectTextBlocks, extractJsonArray, stripJsonFences } from '@/app/agents/explorer-json-parse'

const HAIKU_MODEL = 'claude-haiku-4-5-20251001'
const MAX_EXCERPT_CHARS = 250 * 4

function isValidSearchResult(item: unknown): item is SearchResult {
  if (!item || typeof item !== 'object') return false
  const row = item as Record<string, unknown>
  return (
    typeof row.title === 'string' &&
    row.title.length > 0 &&
    typeof row.url === 'string' &&
    row.url.length > 0 &&
    typeof row.excerpt === 'string' &&
    row.excerpt.length > 0
  )
}

function normalizeResults(raw: unknown[], maxResults: number): SearchResult[] {
  return raw
    .filter(isValidSearchResult)
    .slice(0, maxResults)
    .map((result) => ({
      title: result.title.trim(),
      url: result.url.trim(),
      excerpt: result.excerpt.trim().slice(0, MAX_EXCERPT_CHARS),
    }))
}

function parseResultsFromText(text: string, maxResults: number): SearchResult[] {
  const trimmed = stripJsonFences(text)
  try {
    return normalizeResults(extractJsonArray(trimmed), maxResults)
  } catch {
    return []
  }
}

const SEARCH_FORMAT_SYSTEM = `You convert web search notes into structured results. Output ONLY a raw JSON array — no markdown, no prose.

[{"title":"...", "url":"https://...", "excerpt":"one paragraph of the most relevant passage"}]

Rules:
- Include at most the requested number of results
- excerpt must be a single paragraph grounded in the source notes
- url must be a full https URL when present; omit entries without a usable url
- Do not invent sources not present in the input notes`

async function formatSearchResultsWithHaiku(
  rawNotes: string,
  query: string,
  maxResults: number,
  strict: boolean
): Promise<SearchResult[]> {
  const response = await getAnthropic().messages.create({
    model: HAIKU_MODEL,
    max_tokens: 1200,
    system: strict
      ? `${SEARCH_FORMAT_SYSTEM}\n\nCRITICAL: Your prior output was not valid JSON. Output ONLY the JSON array.`
      : SEARCH_FORMAT_SYSTEM,
    messages: [
      {
        role: 'user',
        content: `QUERY: ${query}\nMAX RESULTS: ${maxResults}\n\nSEARCH NOTES:\n${rawNotes.slice(0, 6000)}`,
      },
    ],
  })

  const text = collectTextBlocks(response.content as Array<{ type: string; text?: string }>)
  return parseResultsFromText(text, maxResults)
}

/** Parse search hits from model text, with one Haiku retry to coerce JSON when needed. */
export async function parseSearchResultsFromNotes(
  rawNotes: string,
  query: string,
  maxResults: number
): Promise<SearchResult[]> {
  if (!rawNotes.trim()) return []

  const direct = parseResultsFromText(rawNotes, maxResults)
  if (direct.length > 0) return direct

  try {
    const formatted = await formatSearchResultsWithHaiku(rawNotes, query, maxResults, false)
    if (formatted.length > 0) return formatted
  } catch (error) {
    console.warn('[explorer-search] search format pass failed:', error)
  }

  try {
    return await formatSearchResultsWithHaiku(rawNotes, query, maxResults, true)
  } catch (error) {
    console.warn('[explorer-search] strict search format retry failed:', error)
    return []
  }
}
