const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'of',
  'for',
  'to',
  'and',
  'through',
  'with',
  'in',
  'on',
  'that',
  'this',
  'we',
  'our',
  'are',
  'is',
  'be',
  'by',
  'at',
  'as',
  'it',
  'from',
])

export function artifactPlanLabel(artifactType: string): string {
  const labels: Record<string, string> = {
    gtm_outreach_sequence: 'GTM plan',
    study_plan: 'Study plan',
    research_plan: 'Research plan',
    pitch_narrative: 'Pitch plan',
    campaign_brief: 'Campaign plan',
    product_roadmap: 'Roadmap plan',
    hiring_brief: 'Hiring plan',
    generic_execution_plan: 'Execution plan',
  }
  return labels[artifactType] ?? 'Execution plan'
}

function cleanupKeywordPhrase(phrase: string, maxWords = 4): string {
  const words = phrase
    .replace(/[^\w\s'’-]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 1 && !STOP_WORDS.has(w.toLowerCase()))
  if (!words.length) return ''
  return words
    .slice(0, maxWords)
    .map(w => (w.length <= 3 ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
    .join(' ')
}

/** Pull a short business descriptor from the capture text (not the full sentence). */
export function extractBusinessKeywords(rawContent: string): string {
  const text = rawContent.trim()
  if (!text) return ''

  const buildingMatch = text.match(
    /(?:building|creating|launching|starting)\s+(.{8,70}?)(?:\s+through|\s+by|\s+for|\s+using|\.|,|$)/i
  )
  if (buildingMatch?.[1]) {
    const phrase = cleanupKeywordPhrase(buildingMatch[1], 5)
    if (phrase) return phrase
  }

  const brandMatch = text.match(
    /([\w\s'’-]{2,50}\bbrand\b[\w\s'’-]{0,24}?)(?:\s+through|\s+by|\.|,|$)/i
  )
  if (brandMatch?.[1]) {
    const phrase = cleanupKeywordPhrase(brandMatch[1], 5)
    if (phrase) return phrase
  }

  const firstSentence = (text.split(/[.!?]/)[0] ?? text).trim()
  const stripped = firstSentence
    .replace(/^(we are|we're|i am|i'm|our (?:goal|mission|vision) is to)\s+/i, '')
    .replace(/^(building|creating|launching)\s+/i, '')

  return cleanupKeywordPhrase(stripped, 4)
}

export function buildArtifactNavTitle(params: {
  themes: string[] | null | undefined
  rawContent: string
  planLabel: string
}): string {
  const themeLabels = (params.themes ?? [])
    .map(t => t.trim())
    .filter(Boolean)
    .slice(0, 2)

  const fromContent = extractBusinessKeywords(params.rawContent)

  let keywords = fromContent
  if (themeLabels.length > 0) {
    const themeStr = themeLabels.join(' · ')
    if (fromContent && !themeLabels.some(t => fromContent.toLowerCase().includes(t.toLowerCase()))) {
      keywords = `${fromContent} · ${themeStr}`
    } else if (!fromContent) {
      keywords = themeStr
    }
  }

  if (!keywords) return params.planLabel
  return `${keywords} · ${params.planLabel}`
}
