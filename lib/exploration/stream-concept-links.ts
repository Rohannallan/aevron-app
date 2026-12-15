type IdeaRef = {
  id: string
  raw_content: string
  themes?: string[] | null
}

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with',
  'by', 'from', 'as', 'is', 'was', 'are', 'were', 'be', 'been', 'being', 'have', 'has',
  'had', 'do', 'does', 'did', 'will', 'would', 'could', 'should', 'may', 'might', 'must',
  'that', 'this', 'these', 'those', 'it', 'its', 'you', 'your', 'we', 'they', 'their',
  'what', 'when', 'where', 'which', 'who', 'how', 'why', 'not', 'no', 'yes', 'if', 'then',
  'than', 'so', 'just', 'also', 'about', 'into', 'over', 'after', 'before', 'between',
  'through', 'during', 'without', 'within', 'along', 'while', 'because', 'since', 'until',
  'can', 'all', 'any', 'each', 'few', 'more', 'most', 'other', 'some', 'such', 'only',
  'own', 'same', 'too', 'very', 'here', 'there', 'now', 'out', 'up', 'down',
])

function tokenize(text: string): Set<string> {
  const tokens = new Set<string>()
  const normalized = text.toLowerCase().replace(/[^\w\s'-]/g, ' ')
  for (const raw of normalized.split(/\s+/)) {
    const word = raw.replace(/^['-]+|['-]+$/g, '')
    if (word.length >= 3 && !STOPWORDS.has(word)) {
      tokens.add(word)
    }
  }
  return tokens
}

function significantPhrases(idea: IdeaRef): string[] {
  const phrases: string[] = []
  for (const theme of idea.themes ?? []) {
    const t = theme.trim()
    if (t.length >= 3) phrases.push(t.toLowerCase())
  }
  const content = idea.raw_content.trim()
  if (content.length >= 4 && content.length <= 48) {
    phrases.push(content.toLowerCase())
  }
  for (const word of content.split(/\s+/).slice(0, 6)) {
    const w = word.toLowerCase().replace(/[^\w]/g, '')
    if (w.length >= 5 && !STOPWORDS.has(w)) phrases.push(w)
  }
  return phrases
}

function textIncludesPhrase(text: string, phrase: string): boolean {
  const p = phrase.trim().toLowerCase()
  if (!p) return false
  if (p.includes(' ')) {
    return text.toLowerCase().includes(p)
  }
  const re = new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')
  return re.test(text)
}

/** Match streaming reasoning text to graph ideas — returns newly linked idea IDs in discovery order. */
export function extractStreamConceptLinks(
  streamText: string,
  ideas: IdeaRef[],
  alreadyLinked: ReadonlySet<string>
): string[] {
  if (!streamText.trim() || !ideas.length) return []

  const tokens = tokenize(streamText)
  const discovered: string[] = []

  for (const idea of ideas) {
    if (alreadyLinked.has(idea.id)) continue

    const phrases = significantPhrases(idea)
    let matched = false

    for (const phrase of phrases) {
      if (phrase.includes(' ')) {
        if (textIncludesPhrase(streamText, phrase)) {
          matched = true
          break
        }
        continue
      }
      if (tokens.has(phrase) || textIncludesPhrase(streamText, phrase)) {
        matched = true
        break
      }
    }

    if (matched) {
      discovered.push(idea.id)
    }
  }

  return discovered
}

export function buildStreamLinkEdges(
  orderedIds: string[],
  previousCount: number
): Array<{ source: string; target: string }> {
  const edges: Array<{ source: string; target: string }> = []
  for (let i = Math.max(1, previousCount); i < orderedIds.length; i++) {
    edges.push({ source: orderedIds[i - 1], target: orderedIds[i] })
  }
  return edges
}
