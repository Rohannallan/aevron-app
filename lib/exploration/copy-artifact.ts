import { looksLikeLongFormDraft } from '@/app/agents/explorer-input-calibration'

const PREAMBLE_PATTERN =
  /^(?:here(?:'s| is)|below is|i(?:'ve| have) (?:written|drafted|prepared)|this is)(?:\s+(?:your|the|a|my))?\s[\s\S]{0,120}?:\s*\n+/i

/** Strip internal state blocks if they leak into the visible stream. */
function stripStateDelta(text: string): string {
  return text.replace(/<state_delta>[\s\S]*?<\/state_delta>/gi, '').trim()
}

/** If the message is mostly one fenced code block, return its inner content. */
function extractDominantCodeBlock(text: string): string | null {
  const match = text.match(/^```(?:[\w-]+)?\n([\s\S]*?)```\s*$/m)
  if (!match) return null

  const inner = match[1].trim()
  const innerWords = inner.split(/\s+/).filter(Boolean).length
  const outerWords = text.split(/\s+/).filter(Boolean).length
  if (innerWords >= 8 && innerWords >= outerWords * 0.65) {
    return inner
  }
  return null
}

/** Convert markdown table to tab-separated rows for Excel paste. */
export function markdownTableToTsv(text: string): string | null {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('|') && line.endsWith('|'))

  if (lines.length < 2) return null

  const rows = lines
    .filter((line) => !/^\|[\s\-:|]+\|$/.test(line))
    .map((line) =>
      line
        .slice(1, -1)
        .split('|')
        .map((cell) => cell.trim().replace(/\s+/g, ' '))
    )

  if (rows.length === 0) return null
  return rows.map((row) => row.join('\t')).join('\n')
}

/**
 * Strip markdown formatting so copied text is platform-native plain text.
 * Handles bold (**x** / __x__), italic (*x* / _x_), headers (##), and
 * inline code (`x`) — preserves paragraph breaks and list structure.
 */
function stripMarkdownFormatting(text: string): string {
  return (
    text
      // fenced code blocks → keep inner content
      .replace(/```(?:[\w-]+)?\n([\s\S]*?)```/g, '$1')
      // inline code
      .replace(/`([^`]+)`/g, '$1')
      // bold+italic ***x*** or ___x___
      .replace(/\*{3}([^*]+)\*{3}/g, '$1')
      .replace(/_{3}([^_]+)_{3}/g, '$1')
      // bold **x** or __x__
      .replace(/\*{2}([^*]+)\*{2}/g, '$1')
      .replace(/_{2}([^_]+)_{2}/g, '$1')
      // italic *x* or _x_ (not inside words)
      .replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1$2')
      .replace(/(^|[\s(])_([^_\n]+)_/g, '$1$2')
      // ATX headers (## Title → Title)
      .replace(/^#{1,6}\s+/gm, '')
      // horizontal rules
      .replace(/^[-*_]{3,}\s*$/gm, '')
      // blockquote markers
      .replace(/^>\s?/gm, '')
      .trim()
  )
}

/**
 * Best-effort extraction of paste-ready content from an assistant message.
 * Used by the Copy button so users get platform-native text, not chat scaffolding.
 */
export function extractCopyableArtifact(text: string, preferTsv = false): string {
  let cleaned = stripStateDelta(text.trim())
  if (!cleaned) return ''

  const codeBlock = extractDominantCodeBlock(cleaned)
  if (codeBlock) return codeBlock

  if (preferTsv) {
    const tsv = markdownTableToTsv(cleaned)
    if (tsv) return tsv
  }

  cleaned = cleaned.replace(PREAMBLE_PATTERN, '')
  cleaned = cleaned.replace(/^---+\s*$/gm, '')
  cleaned = cleaned.replace(/^\*\*title:\*\*\s*/im, '')
  cleaned = cleaned.replace(/^title:\s*/im, '')
  cleaned = stripMarkdownFormatting(cleaned)

  return cleaned
}

export function looksLikeCopyableArtifact(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return false
  if (looksLikeLongFormDraft(trimmed)) return true
  if (markdownTableToTsv(trimmed)) return true
  if (/^\|[\s\S]+\|\s*$/.test(trimmed) && trimmed.includes('\n')) return true
  return false
}

export function copyButtonLabel(text: string): string {
  if (markdownTableToTsv(text)) return 'Copy for Excel'
  return 'Copy'
}
