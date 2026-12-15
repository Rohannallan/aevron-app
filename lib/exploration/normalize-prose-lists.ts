/**
 * Convert prose "One. … / Two. …" sequences into markdown numbered lists
 * so Explorer renders them like ordered lists instead of plain paragraphs.
 */

const ORDINAL_TO_NUMBER: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  sixth: 6,
  seventh: 7,
  eighth: 8,
  ninth: 9,
  tenth: 10,
  eleventh: 11,
  twelfth: 12,
}

const ORDINAL_LINE =
  /^(One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Eleven|Twelve|First|Second|Third|Fourth|Fifth|Sixth|Seventh|Eighth|Ninth|Tenth|Eleventh|Twelfth)\.\s+(.+)$/i

function parseOrdinalText(text: string): { n: number; body: string } | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  const match = trimmed.match(ORDINAL_LINE)
  if (!match) return null
  const n = ORDINAL_TO_NUMBER[match[1].toLowerCase()]
  if (!n) return null
  return { n, body: match[2].trim() }
}

function toMarkdownList(items: Array<{ body: string }>): string {
  return items.map((item, index) => `${index + 1}. ${item.body}`).join('\n')
}

/** Within one paragraph block, convert consecutive One./Two. lines into a list. */
function normalizeInlineOrdinalLines(block: string): string {
  const lines = block.split('\n')
  if (lines.length < 2) return block

  const out: string[] = []
  let i = 0

  while (i < lines.length) {
    const first = parseOrdinalText(lines[i])
    if (!first) {
      out.push(lines[i])
      i += 1
      continue
    }

    const run = [first]
    let j = i + 1
    while (j < lines.length) {
      const next = parseOrdinalText(lines[j])
      if (!next) break
      run.push(next)
      j += 1
    }

    if (run.length >= 2) {
      out.push(toMarkdownList(run))
      i = j
    } else {
      out.push(lines[i])
      i += 1
    }
  }

  return out.join('\n')
}

/** Rewrite spelled-out step sequences into markdown `1.` / `2.` lists. */
export function normalizeProseNumberedSteps(markdown: string): string {
  if (!markdown.trim()) return markdown

  const blocks = markdown.split(/\n{2,}/)
  const out: string[] = []
  let i = 0

  while (i < blocks.length) {
    const first = parseOrdinalText(blocks[i])
    if (!first) {
      out.push(normalizeInlineOrdinalLines(blocks[i]))
      i += 1
      continue
    }

    const run = [first]
    let j = i + 1
    while (j < blocks.length) {
      const next = parseOrdinalText(blocks[j])
      if (!next) break
      run.push(next)
      j += 1
    }

    if (run.length >= 2) {
      out.push(toMarkdownList(run))
      i = j
    } else {
      out.push(normalizeInlineOrdinalLines(blocks[i]))
      i += 1
    }
  }

  return out.join('\n\n')
}
