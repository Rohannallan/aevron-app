/**
 * Labelled transcript parsing for capture and Explorer attachments.
 * Speaker labels are preserved verbatim — provenance (who is the thinker, who
 * is a guest) is decided downstream, never guessed here.
 */

export type TranscriptCue = {
  speaker: string | null
  startMs?: number
  endMs?: number
  text: string
}

export type ParsedTranscript = {
  /** Unlabelled body — every cue's text in order. */
  text: string
  cues: TranscriptCue[]
}

/** A speaker prefix is a short name, not a sentence that happens to hold a colon. */
const MAX_SPEAKER_LABEL_CHARS = 48
const MAX_SPEAKER_LABEL_WORDS = 6
/** `Priya`, `Dr. Chen`, `Guest 2`, `INTERVIEWER` — but not `Note the caveat`. */
const SPEAKER_LABEL_WORD = /^[\p{Lu}\p{N}][\p{L}\p{N}'’.&-]*$/u

const EMPTY: ParsedTranscript = { text: '', cues: [] }

function splitLines(rawText: string): string[] {
  return rawText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')
}

function stripCueTags(text: string): string {
  return text
    .replace(/<v(?:\.[^\s>]+)*\s+([^>]*)>/gi, '')
    .replace(/<\/v>/gi, '')
    .replace(/<[^>]+>/g, '')
    .trim()
}

function timecodeToMs(raw: string): number | undefined {
  const match = raw.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})$/)
  if (!match) return undefined
  const [, hours, minutes, seconds, fraction] = match
  return (
    Number(hours ?? 0) * 3_600_000 +
    Number(minutes) * 60_000 +
    Number(seconds) * 1000 +
    Number(fraction.padEnd(3, '0'))
  )
}

function parseTimingLine(line: string): { startMs?: number; endMs?: number } | null {
  const match = line.match(/^\s*([\d:.,]+)\s*-->\s*([\d:.,]+)/)
  if (!match) return null
  return { startMs: timecodeToMs(match[1]), endMs: timecodeToMs(match[2]) }
}

/** `Interviewer: …` / `[00:12] Guest: …` — returns null for ordinary prose. */
function splitSpeakerPrefix(line: string): { speaker: string; text: string } | null {
  const withoutTimestamp = line.replace(/^\s*[[(]\s*[\d:.,\s-]+\s*[\])]\s*/, '')
  const match = withoutTimestamp.match(/^([^:]{1,80}):\s*(\S.*)$/)
  if (!match) return null

  const speaker = match[1].trim()
  if (!speaker || speaker.length > MAX_SPEAKER_LABEL_CHARS) return null

  const words = speaker.split(/\s+/)
  if (words.length > MAX_SPEAKER_LABEL_WORDS) return null
  // Sentences and URLs produce false positives otherwise — a wrong label would
  // attribute a claim to someone who never made it.
  if (!words.every((word) => SPEAKER_LABEL_WORD.test(word))) return null
  if (/^(?:https?|ftp|mailto|www)$/i.test(speaker)) return null

  return { speaker, text: match[2].trim() }
}

function cueFromPayload(
  lines: string[],
  timing: { startMs?: number; endMs?: number }
): TranscriptCue | null {
  const voiceTag = lines.join('\n').match(/<v(?:\.[^\s>]+)*\s+([^>]*)>/i)
  const body = stripCueTags(lines.join('\n'))
  if (!body) return null

  if (voiceTag) {
    const speaker = voiceTag[1].trim()
    return { speaker: speaker || null, text: body, ...timing }
  }

  const prefixed = splitSpeakerPrefix(body)
  if (prefixed) return { speaker: prefixed.speaker, text: prefixed.text, ...timing }

  return { speaker: null, text: body, ...timing }
}

function blocks(rawText: string): string[][] {
  const grouped: string[][] = []
  let current: string[] = []
  for (const line of splitLines(rawText)) {
    if (line.trim()) {
      current.push(line)
      continue
    }
    if (current.length > 0) grouped.push(current)
    current = []
  }
  if (current.length > 0) grouped.push(current)
  return grouped
}

function fromCues(cues: TranscriptCue[]): ParsedTranscript {
  return { text: cues.map((cue) => cue.text).join('\n'), cues }
}

/** WebVTT — `<v Speaker>` voice spans and `Speaker:` payloads both label cues. */
export function parseVtt(rawText: string): ParsedTranscript {
  if (!rawText.trim()) return EMPTY

  const cues: TranscriptCue[] = []
  for (const block of blocks(rawText)) {
    const first = block[0].trim()
    if (/^WEBVTT/i.test(first)) continue
    if (/^(?:NOTE|STYLE|REGION)\b/i.test(first)) continue

    const timingIndex = block.findIndex((line) => parseTimingLine(line) !== null)
    if (timingIndex === -1) continue

    const timing = parseTimingLine(block[timingIndex]) ?? {}
    const cue = cueFromPayload(block.slice(timingIndex + 1), timing)
    if (cue) cues.push(cue)
  }

  return fromCues(cues)
}

/** SubRip — numeric index line, comma timecodes, optional `Speaker:` payload. */
export function parseSrt(rawText: string): ParsedTranscript {
  if (!rawText.trim()) return EMPTY

  const cues: TranscriptCue[] = []
  for (const block of blocks(rawText)) {
    const timingIndex = block.findIndex((line) => parseTimingLine(line) !== null)
    if (timingIndex === -1) continue

    const timing = parseTimingLine(block[timingIndex]) ?? {}
    const cue = cueFromPayload(block.slice(timingIndex + 1), timing)
    if (cue) cues.push(cue)
  }

  return fromCues(cues)
}

/**
 * Plain interview notes: `Speaker: …` lines, continuation lines folded into the
 * speaker's turn, unlabelled paragraphs kept as `speaker: null` cues.
 */
export function parseSpeakerScript(rawText: string): ParsedTranscript {
  if (!rawText.trim()) return EMPTY

  const cues: TranscriptCue[] = []
  let current: TranscriptCue | null = null

  for (const line of splitLines(rawText)) {
    const trimmed = line.trim()
    if (!trimmed) {
      current = null
      continue
    }

    const prefixed = splitSpeakerPrefix(trimmed)
    if (prefixed) {
      current = { speaker: prefixed.speaker, text: prefixed.text }
      cues.push(current)
      continue
    }

    if (current) {
      current.text = `${current.text} ${trimmed}`.trim()
      continue
    }

    current = { speaker: null, text: trimmed }
    cues.push(current)
  }

  return fromCues(cues.filter((cue) => cue.text))
}

/** Whether anyone is named in this parse — attribution exists only if so. */
export function hasSpeakerLabels(parsed: ParsedTranscript): boolean {
  return parsed.cues.some((cue) => Boolean(cue.speaker))
}

/** Dispatch by file extension; unknown text falls back to speaker-script rules. */
export function parseTranscriptFile(fileName: string, rawText: string): ParsedTranscript {
  const ext = fileName.split('.').pop()?.toLowerCase()
  if (ext === 'vtt') return parseVtt(rawText)
  if (ext === 'srt') return parseSrt(rawText)
  return parseSpeakerScript(rawText)
}

/**
 * Labelled plain text for the decomposer and Explorer evidence blocks —
 * `Interviewer: …\n\nGuest: …`. With no speakers it stays plain prose.
 */
export function formatTranscriptForCapture(parsed: ParsedTranscript): string {
  if (parsed.cues.length === 0) return ''

  const hasSpeakers = parsed.cues.some((cue) => cue.speaker)
  if (!hasSpeakers) {
    return parsed.cues
      .map((cue) => cue.text.trim())
      .filter(Boolean)
      .join('\n\n')
      .trim()
  }

  const turns: { speaker: string | null; text: string }[] = []
  for (const cue of parsed.cues) {
    const text = cue.text.trim()
    if (!text) continue
    const previous = turns.at(-1)
    // Caption formats split one sentence across cues; merge same-speaker runs.
    if (previous && previous.speaker === cue.speaker) {
      previous.text = `${previous.text} ${text}`.trim()
      continue
    }
    turns.push({ speaker: cue.speaker, text })
  }

  return turns
    .map((turn) => (turn.speaker ? `${turn.speaker}: ${turn.text}` : turn.text))
    .join('\n\n')
    .trim()
}

/**
 * Speaker-labelled text is reformatted into turns; ordinary prose is returned
 * untouched so a generic note keeps the shape the thinker wrote it in.
 */
export function formatIfLabelledTranscript(fileName: string, rawText: string): string {
  const parsed = parseTranscriptFile(fileName, rawText)
  return hasSpeakerLabels(parsed) ? formatTranscriptForCapture(parsed) : rawText
}
