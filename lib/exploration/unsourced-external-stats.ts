/**
 * Live Validator post-generation scan: numeric claims that lack an adjacent
 * named source. Conservative — cadence ("3x/week") and years are ignored.
 *
 * Graph-attributed figures and already-labeled estimates are not external
 * stats. The rewrite pass itself is gated separately on this-turn research.
 */

const SOURCE_NEARBY =
  /\b(according to|reported by|survey|study|report|benchmark|analysis of|substack|hootsuite|buffer|hubspot|sprout social|sprout|socialinsider|goldman|patreon|pew|nielsen|gartner|mckinsey|statista|orbit media|institute|journal|harvard|stanford|company disclosure|third[- ]party|analyst estimate|management claim|unsourced estimate)\b/i

const GRAPH_BEFORE =
  /\b(your (own )?graph|this thread|prior capture|captured (note|thought|position|idea)|from the graph|graph (says|said|shows|claimed))\b/i

const GRAPH_AFTER = /^\s*(connection|similarity|relevance)\b/i

const ALREADY_LABELED = /^\s*\((unsourced estimate|unsourced)\)/i

const GRAPH_LOOKBEHIND = 80

const WINDOW = 400

const PATTERNS: RegExp[] = [
  /\d+(?:\.\d+)?\s*[–-]\s*\d+(?:\.\d+)?%/g,
  /\d+(?:\.\d+)?%/g,
  /\d+(?:\.\d+)?x\b/gi,
  /\b\d+(?:\.\d+)?\s*billion\b/gi,
  /\b\d{1,3}(?:,\d{3})+(?:\s*[–-]\s*\d{1,3}(?:,\d{3})+)?\b/g,
]

export type UnsourcedStatsResearch = {
  searchRan?: boolean
  webSearchToolUseCount?: number
  fetchPageToolUseCount?: number
  capturedWebSearchCount?: number
  webGroundingCount?: number
}

/** True when this turn actually fetched or cited external research. */
export function hadExternalResearchThisTurn(research: UnsourcedStatsResearch): boolean {
  return Boolean(
    research.searchRan ||
      (research.webSearchToolUseCount ?? 0) > 0 ||
      (research.fetchPageToolUseCount ?? 0) > 0 ||
      (research.capturedWebSearchCount ?? 0) > 0 ||
      (research.webGroundingCount ?? 0) > 0
  )
}

function isYear(token: string): boolean {
  return (
    /^(?:19|20)\d{2}$/.test(token.replace(/[^\d]/g, '').slice(0, 4)) &&
    /^(?:19|20)\d{2}$/.test(token.trim())
  )
}

function isCadenceMultiple(text: string, index: number, match: string): boolean {
  if (!/x$/i.test(match.trim())) return false
  const after = text.slice(index + match.length, index + match.length + 12)
  return /^[\s]*(\/|weekly|\s+per\s+|\s+a\s+|\s+times\s+)/i.test(after)
}

function isGraphAttributed(text: string, index: number, token: string): boolean {
  const after = text.slice(index + token.length, index + token.length + 24)
  if (GRAPH_AFTER.test(after)) return true
  const before = text.slice(Math.max(0, index - GRAPH_LOOKBEHIND), index)
  return GRAPH_BEFORE.test(before)
}

function isLabeledEstimate(text: string, index: number, token: string): boolean {
  const after = text.slice(index + token.length, index + token.length + 40)
  return ALREADY_LABELED.test(after)
}

function isSourcedNearby(text: string, index: number, token: string): boolean {
  const start = Math.max(0, index - WINDOW)
  const end = Math.min(text.length, index + token.length + WINDOW)
  return SOURCE_NEARBY.test(text.slice(start, end))
}

function isExternalUnsourcedHit(text: string, index: number, token: string): boolean {
  if (isYear(token)) return false
  if (isCadenceMultiple(text, index, token)) return false
  if (isGraphAttributed(text, index, token)) return false
  if (isLabeledEstimate(text, index, token)) return false
  if (isSourcedNearby(text, index, token)) return false
  return true
}

export function findUnsourcedExternalStats(text: string): string[] {
  const found: { index: number; token: string }[] = []
  for (const pattern of PATTERNS) {
    pattern.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = pattern.exec(text))) {
      const token = m[0]
      if (!isExternalUnsourcedHit(text, m.index, token)) continue
      found.push({ index: m.index, token })
    }
  }

  const unique: string[] = []
  const seen = new Set<string>()
  for (const hit of found.sort((a, b) => a.index - b.index)) {
    const key = hit.token.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(hit.token)
  }
  return unique
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Low-severity correction: label the first still-unsourced occurrence of each
 * token as an unsourced estimate. Does not regenerate the reply.
 */
export function applyUnsourcedStatsDropOrLabel(text: string, stats: string[]): string {
  let out = text
  for (const stat of stats) {
    const re = new RegExp(escapeRegExp(stat), 'gi')
    let m: RegExpExecArray | null
    while ((m = re.exec(out))) {
      if (!isExternalUnsourcedHit(out, m.index, m[0])) continue
      const insertAt = m.index + m[0].length
      out = `${out.slice(0, insertAt)} (unsourced estimate)${out.slice(insertAt)}`
      break
    }
  }
  return out
}

export function buildUnsourcedStatsRewriteInstruction(stats: string[]): string {
  const list = stats.map((s) => `- ${s}`).join('\n')
  return `ATTRIBUTION FAILURE — REWRITE (mandatory):
The prior draft stated external statistics with no named source next to them:
${list}

Rewrite the full reply. For every external statistic, rate, multiple, percentage, or headcount: either attach a real named source from this turn's search in the same sentence, or drop the number (or label it an unsourced estimate). Training memory and earlier conversation are not sources. Do not invent sources. Keep the falsifier paragraph that begins "What would prove this wrong:".`
}
