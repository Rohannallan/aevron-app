const MAX_CLAIM_WORDS = 25

const BANNED_PHRASES = [
  'may function as',
  'what becomes thinkable',
  'the real work is',
  'structurally identical',
  'reveals that',
  'suggesting that',
  'suggests that',
  'meaning the',
  'in other words',
  'at its core',
  'the deeper',
  'points to a',
]

const STOPWORDS = new Set([
  'the',
  'a',
  'an',
  'and',
  'or',
  'but',
  'if',
  'then',
  'when',
  'than',
  'that',
  'this',
  'these',
  'those',
  'it',
  'its',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'to',
  'of',
  'in',
  'on',
  'for',
  'with',
  'from',
  'as',
  'at',
  'by',
  'not',
  'no',
  'nor',
  'so',
  'do',
  'does',
  'did',
  'you',
  'your',
  'they',
  'their',
  'we',
  'our',
  'i',
  'me',
  'my',
  'can',
  'could',
  'would',
  'should',
  'will',
  'may',
  'might',
  'must',
  'both',
  'cannot',
  'also',
  'into',
  'about',
  'over',
  'after',
  'before',
  'between',
  'because',
  'while',
  'where',
  'what',
  'which',
  'who',
  'how',
  'why',
])

const ABSTRACT_SUFFIX = /(ity|tion|sion|ism|ness|ment|ology|ography)$/i

export type ClaimLanguageRejectReason =
  | 'empty'
  | 'em_dash'
  | 'banned_phrase'
  | 'too_long'
  | 'paraphrase'
  | 'invented_noun'

export type ClaimLanguageResult =
  | { ok: true }
  | { ok: false; reason: ClaimLanguageRejectReason }

function normalize(text: string): string {
  return text.toLowerCase().replace(/['’]/g, '')
}

export function countWords(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean).length
}

function contentTokens(text: string): string[] {
  return normalize(text)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 3 && !STOPWORDS.has(t))
}

function tokenSet(text: string): Set<string> {
  return new Set(contentTokens(text))
}

function isSubsetHeavy(claim: Set<string>, source: Set<string>): boolean {
  if (claim.size < 3) return false
  let overlap = 0
  for (const token of claim) {
    if (source.has(token)) overlap++
  }
  return overlap / claim.size >= 0.8
}

export function rejectClaimLanguage(
  insight: string | null | undefined,
  sourceA = '',
  sourceB = '',
  vocabulary: string[] = [],
  maxWords = MAX_CLAIM_WORDS
): ClaimLanguageResult {
  const claim = insight?.trim() ?? ''
  if (!claim) return { ok: false, reason: 'empty' }

  if (/[—–]/.test(claim) || /\s--\s/.test(claim)) {
    return { ok: false, reason: 'em_dash' }
  }

  const lower = normalize(claim)
  if (BANNED_PHRASES.some((phrase) => lower.includes(phrase))) {
    return { ok: false, reason: 'banned_phrase' }
  }

  if (countWords(claim) > maxWords) {
    return { ok: false, reason: 'too_long' }
  }

  const claimTokens = tokenSet(claim)
  const aTokens = tokenSet(sourceA)
  const bTokens = tokenSet(sourceB)
  if (isSubsetHeavy(claimTokens, aTokens) || isSubsetHeavy(claimTokens, bTokens)) {
    return { ok: false, reason: 'paraphrase' }
  }

  const allowed = new Set<string>([
    ...aTokens,
    ...bTokens,
    ...vocabulary.flatMap((term) => contentTokens(term)),
  ])

  for (const token of claimTokens) {
    if (token.length < 7 || allowed.has(token)) continue
    if (ABSTRACT_SUFFIX.test(token)) {
      return { ok: false, reason: 'invented_noun' }
    }
  }

  return { ok: true }
}

export function sanitizeClaimInsight(
  insight: string | null | undefined,
  sourceA = '',
  sourceB = '',
  vocabulary: string[] = [],
  maxWords = MAX_CLAIM_WORDS
): string | null {
  const trimmed = insight?.trim() || null
  if (!trimmed) return null
  const result = rejectClaimLanguage(trimmed, sourceA, sourceB, vocabulary, maxWords)
  return result.ok ? trimmed : null
}

const RELATIONSHIP_WHY_MAX_WORDS = 30

/** Why this typed link applies to this pair — must touch both captures, not paraphrase one alone. */
export function sanitizeRelationshipWhy(
  why: string | null | undefined,
  sourceA = '',
  sourceB = '',
  maxWords = RELATIONSHIP_WHY_MAX_WORDS
): string | null {
  const trimmed = why?.trim() || null
  if (!trimmed) return null

  const result = rejectClaimLanguage(trimmed, sourceA, sourceB, [], maxWords)
  if (!result.ok) return null

  const whyTokens = tokenSet(trimmed)
  const aTokens = tokenSet(sourceA)
  const bTokens = tokenSet(sourceB)
  if (whyTokens.size < 2) return null

  let touchesA = false
  let touchesB = false
  for (const token of whyTokens) {
    if (aTokens.has(token)) touchesA = true
    if (bTokens.has(token)) touchesB = true
  }
  if (!touchesA || !touchesB) return null

  const heavyA = isSubsetHeavy(whyTokens, aTokens)
  const heavyB = isSubsetHeavy(whyTokens, bTokens)
  if (heavyA && !heavyB) return null
  if (heavyB && !heavyA) return null

  return trimmed
}
