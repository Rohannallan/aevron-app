/**
 * Who said what in an uploaded transcript, recorded when the capture is
 * confirmed. An interview an hour long is not an hour of the thinker's beliefs:
 * a guest turn is quoted material, and downstream challenge selection only ever
 * treats `authorRole: 'user'` + `stance: 'asserted'` refs as the thinker's own.
 */
import { evidenceContentHash, type EvidenceRef } from '@/lib/exploration/evidence-provenance'
import { hasSpeakerLabels, parseSpeakerScript, type TranscriptCue } from '@/lib/transcript/parse-captions'

/**
 * The only labels that mean the thinker. `Interviewer` is deliberately absent —
 * in a transcript the thinker may be either side of the table, and guessing
 * wrong would file someone else's claim as a belief they hold.
 */
const THINKER_SPEAKER_ALIASES = new Set(['me', 'i', 'user', 'thinker'])

/** Bounds one provenance row: transcripts are long, evidence rows are not. */
const MAX_REFS_PER_IDEA = 8
const MAX_QUOTE_CHARS = 600
/** A shared run this long is quotation rather than coincidental phrasing. */
const MATCH_WINDOW_WORDS = 8

export type CaptureTranscriptSource = {
  /** Stable id for the uploaded text — no source row exists for a file. */
  key: string
  cues: TranscriptCue[]
}

export function isThinkerSpeaker(speaker: string | null): boolean {
  if (!speaker) return false
  return THINKER_SPEAKER_ALIASES.has(speaker.trim().toLowerCase().replace(/[.:]+$/, ''))
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
}

/** The decomposer rewrites as it splits, so match on shared runs of words. */
function cueIsQuotedBy(cueText: string, paddedContent: string): boolean {
  const cueTokens = tokenize(cueText)
  if (cueTokens.length === 0) return false

  const window = Math.min(MATCH_WINDOW_WORDS, cueTokens.length)
  for (let start = 0; start + window <= cueTokens.length; start++) {
    if (paddedContent.includes(` ${cueTokens.slice(start, start + window).join(' ')} `)) return true
  }
  return false
}

/**
 * A capture source carries attribution only when someone is named in it.
 * Unlabelled documents return null: absent provenance already reads as "not the
 * thinker's assertion" everywhere it is consumed, and writing a user ref for a
 * file someone merely uploaded is exactly the mint this plan forbids.
 */
export function labelledCaptureSource(sourceText: string): CaptureTranscriptSource | null {
  const parsed = parseSpeakerScript(sourceText)
  if (!hasSpeakerLabels(parsed)) return null
  return { key: `upload:${evidenceContentHash(sourceText).slice(0, 16)}`, cues: parsed.cues }
}

/**
 * Evidence for one idea minted out of a labelled transcript. A turn the thinker
 * spoke is theirs; a guest turn, an unlabelled paragraph, or an idea that
 * blends both stays quoted — the blended case downgrades every ref because the
 * minted sentence is no longer any single speaker's claim.
 */
export function captureEvidenceRefs(
  source: CaptureTranscriptSource,
  content: string
): EvidenceRef[] {
  const paddedContent = ` ${tokenize(content).join(' ')} `
  const matched = source.cues
    .map((cue, index) => ({ cue, index }))
    .filter(({ cue }) => cueIsQuotedBy(cue.text, paddedContent))

  if (matched.length === 0) return []

  const thinkerOnly = matched.every(({ cue }) => isThinkerSpeaker(cue.speaker))

  return matched.slice(0, MAX_REFS_PER_IDEA).map(({ cue, index }) => ({
    sourceType: 'uploaded_file' as const,
    sourceId: source.key,
    authorRole: isThinkerSpeaker(cue.speaker)
      ? ('user' as const)
      : cue.speaker
        ? ('external' as const)
        : ('unknown' as const),
    stance: thinkerOnly ? ('asserted' as const) : ('quoted' as const),
    quote: cue.text.slice(0, MAX_QUOTE_CHARS),
    contentHash: evidenceContentHash(cue.text),
    locator: { speakerLabel: cue.speaker, cueIndex: index },
  }))
}
