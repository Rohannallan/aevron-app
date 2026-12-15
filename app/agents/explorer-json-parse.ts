/** Robust JSON extraction from Haiku / Sonnet outputs that may include fences or prose. */

export function stripJsonFences(text: string): string {
  return text
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim()
}

function tryParseJson(slice: string): unknown {
  return JSON.parse(slice)
}

function scanBalancedJson(text: string, openChar: '{' | '[', closeChar: '}' | ']'): unknown {
  const start = text.indexOf(openChar)
  if (start < 0) throw new Error(`No JSON ${openChar} found`)

  let depth = 0
  let inString = false
  let escaped = false

  for (let i = start; i < text.length; i++) {
    const ch = text[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === openChar) depth++
    else if (ch === closeChar) {
      depth--
      if (depth === 0) return tryParseJson(text.slice(start, i + 1))
    }
  }

  throw new Error('Unbalanced JSON')
}

/** Close truncated JSON when Haiku output is cut off mid-object. */
function repairTruncatedJson(text: string): unknown | null {
  const trimmed = stripJsonFences(text)
  const objectStart = trimmed.indexOf('{')
  const arrayStart = trimmed.indexOf('[')
  const useObject = objectStart >= 0 && (arrayStart < 0 || objectStart <= arrayStart)
  const openChar = useObject ? '{' : '['
  const closeChar = useObject ? '}' : ']'
  const start = useObject ? objectStart : arrayStart
  if (start < 0) return null

  const slice = trimmed.slice(start)
  let depth = 0
  let inString = false
  let escaped = false

  for (let i = 0; i < slice.length; i++) {
    const ch = slice[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === openChar) depth++
    else if (ch === closeChar) depth--
  }

  if (depth <= 0 && !inString) return null

  let repaired = slice
  if (inString) repaired += '"'
  repaired += closeChar.repeat(Math.max(depth, 0))

  try {
    return tryParseJson(repaired)
  } catch {
    return null
  }
}

/** Extract the first JSON object or array from model output. */
export function extractJsonValue(text: string): unknown {
  const trimmed = stripJsonFences(text)
  if (!trimmed) throw new Error('Empty JSON input')

  try {
    return tryParseJson(trimmed)
  } catch {
    const repaired = repairTruncatedJson(trimmed)
    if (repaired != null) return repaired

    // Prefer object when both appear — briefs/classifiers use objects.
    const objectStart = trimmed.indexOf('{')
    const arrayStart = trimmed.indexOf('[')
    if (objectStart >= 0 && (arrayStart < 0 || objectStart <= arrayStart)) {
      return scanBalancedJson(trimmed, '{', '}')
    }
    if (arrayStart >= 0) {
      return scanBalancedJson(trimmed, '[', ']')
    }
    throw new Error('No JSON value found')
  }
}

export function extractJsonObject(text: string): Record<string, unknown> {
  const value = extractJsonValue(text)
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Expected JSON object')
  }
  return value as Record<string, unknown>
}

export function extractJsonArray(text: string): unknown[] {
  const value = extractJsonValue(text)
  if (!Array.isArray(value)) throw new Error('Expected JSON array')
  return value
}

export function collectTextBlocks(
  content: Array<{ type: string; text?: string }>
): string {
  return content
    .filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('\n')
    .trim()
}
