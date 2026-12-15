import { rejectClaimLanguage } from './language'
import { isRenderableClaim } from './render'
import { relationshipLabel, type ClaimStory } from './types'

const MAX_QUOTE_CHARS = 180

export function firstSentence(text: string, max = MAX_QUOTE_CHARS): string {
  const trimmed = text.trim().replace(/\s+/g, ' ')
  if (!trimmed) return ''
  const match = trimmed.match(/^[^.?!]+[.?!]?/)
  const sentence = (match ? match[0] : trimmed).trim()
  if (sentence.length <= max) return sentence
  const slice = sentence.slice(0, max)
  const lastSpace = slice.lastIndexOf(' ')
  return `${lastSpace > max * 0.5 ? slice.slice(0, lastSpace) : slice}…`
}

function gatedClaim(insight?: string | null): string | null {
  const claim = insight?.trim() || null
  if (!claim) return null
  return rejectClaimLanguage(claim).ok ? claim : null
}

export function formatClaimStory(args: {
  textA: string
  textB: string
  relationshipType?: string | null
  insight?: string | null
  contradiction?: boolean | null
  wrongIf?: string | null
}): ClaimStory {
  const relationshipType = args.relationshipType ?? (args.contradiction ? 'contradicts' : null)
  const renderable = isRenderableClaim({
    relationship_type: relationshipType,
    insight: args.insight,
    contradiction: args.contradiction,
  })
  const claim = renderable ? gatedClaim(args.insight) : null

  return {
    quoteA: firstSentence(args.textA),
    quoteB: firstSentence(args.textB),
    relationLabel: relationshipLabel(relationshipType),
    relationshipType,
    claim,
    wrongIf: claim ? args.wrongIf?.trim() || null : null,
  }
}

/** Implication / synthesis C — already language-gated by the caller. */
export function formatDerivedClaimStory(args: {
  textA: string
  textB: string
  claim: string | null
  wrongIf?: string | null
}): ClaimStory {
  const claim = args.claim?.trim() || null
  return {
    quoteA: firstSentence(args.textA),
    quoteB: firstSentence(args.textB),
    relationLabel: 'entails',
    relationshipType: null,
    claim,
    wrongIf: claim ? args.wrongIf?.trim() || null : null,
  }
}

export function formatClaimStoryProse(story: ClaimStory): string {
  const lines: string[] = []
  if (story.quoteA) lines.push(`You wrote "${story.quoteA}"`)
  if (story.quoteB) lines.push(`You wrote "${story.quoteB}"`)
  if (story.claim) lines.push(story.claim)
  if (story.wrongIf) {
    const kill = story.wrongIf.replace(/\.$/, '')
    lines.push(`Would be wrong if ${kill}.`)
  }
  return lines.join(' ')
}
