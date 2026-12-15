import { detectContentPlatform } from '@/lib/exploration/content-platforms'

export type RecallSignals = {
  /** Normalized platform slug when the ask is about a specific channel. */
  platform: string | null
  /** User wants the most recent matching item ("last post", "you were writing"). */
  wantsLatest: boolean
  /** Terms for fuzzy search — platform-first when the ask is platform-specific. */
  searchTerms: string
}

function normalizePlatform(raw: string): string {
  const lower = raw.toLowerCase()
  if (lower === 'x') return 'twitter'
  return lower
}

function extractPlatformHint(message: string): string | null {
  const detected = detectContentPlatform(message)
  if (detected && detected !== 'generic') return detected

  const match = message.match(
    /\b(reddit|linkedin|twitter|x|substack|instagram|tiktok|youtube|threads|facebook|hackernews|newsletter)\b/i
  )
  return match ? normalizePlatform(match[1]) : null
}

/** Derive recall-oriented search signals from natural language. */
export function extractRecallSignals(message: string): RecallSignals {
  const text = message.trim()
  const platform = extractPlatformHint(text)

  const wantsLatest =
    /\b(last|latest|most recent|recent|previous|you were writing|i was writing|we were writing|you were working on|that you wrote|that i wrote|were you writing|still writing)\b/i.test(
      text
    )

  const stripped = text
    .replace(
      /\b(what was|what were|what is|what's|where is|where's|where were|bring (up|back)|find|show me|pull up|recall|look up|open|get|please|can you|tell me|remind me)\b/gi,
      ' '
    )
    .replace(
      /\b(the|my|a|an|that|this|about|from|for|using|with|in|on|at|to|of|and|or|you|i|we|were|was|writing|written|working|draft|drafting)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim()

  let searchTerms: string
  if (platform && (wantsLatest || stripped.length < 4)) {
    searchTerms = platform
  } else if (platform && stripped.length >= 3) {
    searchTerms = `${platform} ${stripped}`.slice(0, 120)
  } else if (stripped.length >= 3) {
    searchTerms = stripped.slice(0, 120)
  } else if (platform) {
    searchTerms = platform
  } else {
    searchTerms = text.slice(0, 80)
  }

  return { platform, wantsLatest, searchTerms }
}
