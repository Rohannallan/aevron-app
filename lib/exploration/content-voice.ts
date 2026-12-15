import type { LinguisticProfile } from '@/lib/agents/cognitive-map-context'
import {
  buildReplyLanguageInstruction,
  normalizePreferredLanguage,
  type PreferredLanguage,
} from '@/lib/language/reply-language'

/**
 * Content-only gate. Explore/agent language injection stays at 0.5.
 * 0.4 matches linguistic thin-data cap so early profiles can shape publish voice
 * without lowering the rest of Aevron.
 */
const CONTENT_FIELD_GATE = 0.4
/** Above this, fields are treated as firm; between CONTENT_FIELD_GATE and this = provisional. */
const CONTENT_FIELD_FIRM = 0.5

function formatStyleFingerprint(fp: Record<string, string>): string[] {
  const lines: string[] = []
  const keys: Array<keyof Record<string, string>> = [
    'sentence_length',
    'argument_structure',
    'evidence_preference',
    'tone',
    'paragraph_density',
    'vocabulary_level',
    'typical_opening',
  ]
  for (const key of keys) {
    const value = fp[key]
    if (typeof value === 'string' && value.trim()) {
      lines.push(`- ${key.replace(/_/g, ' ')}: ${value.trim()}`)
    }
  }
  return lines
}

function fieldSuffix(confidence: number): string {
  return confidence < CONTENT_FIELD_FIRM ? ' (provisional — prefer when compatible, do not force)' : ''
}

function formatLinguisticVoice(profile: LinguisticProfile): string[] {
  const lines: string[] = []

  const vocab = profile.vocabulary_signature
  if (vocab && vocab.confidence >= CONTENT_FIELD_GATE && vocab.value?.length) {
    lines.push(
      `- Signature vocabulary: ${vocab.value.slice(0, 12).join(', ')}${fieldSuffix(vocab.confidence)}`
    )
  }

  const metaphors = profile.metaphor_domains
  if (metaphors && metaphors.confidence >= CONTENT_FIELD_GATE && metaphors.value?.length) {
    lines.push(
      `- Metaphor domains: ${metaphors.value.join(', ')}${fieldSuffix(metaphors.confidence)}`
    )
  }

  const argument = profile.argument_structure
  if (argument && argument.confidence >= CONTENT_FIELD_GATE && argument.value?.trim()) {
    lines.push(
      `- Argument structure: ${argument.value.trim()}${fieldSuffix(argument.confidence)}`
    )
  }

  const reasoning = profile.reasoning_pattern
  if (reasoning && reasoning.confidence >= CONTENT_FIELD_GATE && reasoning.value) {
    lines.push(`- Reasoning pattern: ${reasoning.value}${fieldSuffix(reasoning.confidence)}`)
  }

  const direction = profile.reasoning_direction
  if (direction && direction.confidence >= CONTENT_FIELD_GATE && direction.value) {
    lines.push(`- Reasoning direction: ${direction.value}${fieldSuffix(direction.confidence)}`)
  }

  const stance = profile.epistemic_stance
  if (stance && stance.confidence >= CONTENT_FIELD_GATE && stance.value) {
    lines.push(`- Epistemic stance: ${stance.value}${fieldSuffix(stance.confidence)}`)
  }

  const prose = profile.prose_habits
  if (prose && prose.confidence >= CONTENT_FIELD_GATE && prose.value?.trim()) {
    lines.push(`- Prose habits: ${prose.value.trim()}${fieldSuffix(prose.confidence)}`)
  }

  const elevation = profile.elevation_notes
  if (elevation && elevation.confidence >= CONTENT_FIELD_GATE && elevation.value?.trim()) {
    lines.push(
      `- Elevation notes (mirror + elevate): ${elevation.value.trim()}${fieldSuffix(elevation.confidence)}`
    )
  }

  return lines
}

function hasVoiceSignal(
  styleFingerprint: Record<string, string> | null,
  expressionSamples: string[],
  linguisticProfile: LinguisticProfile | null,
  cognitiveMapInjection: string | null
): boolean {
  if (cognitiveMapInjection && cognitiveMapInjection.trim().length > 0) return true
  if (styleFingerprint && Object.keys(styleFingerprint).length > 0) return true
  if (expressionSamples.some((s) => s.trim().length > 40)) return true
  if (linguisticProfile && formatLinguisticVoice(linguisticProfile).length >= 1) return true
  return false
}

/**
 * Publish-ready content voice for Explorer content turns only.
 * Overrides exploration LANGUAGE CALIBRATION ("never mirror phrasing") for this turn.
 * Contract: mirror the thinker's voice/reasoning shape, then elevate (published them, not raw transcript).
 */
export function buildContentVoiceInjection(
  linguisticProfile: LinguisticProfile | null,
  styleFingerprint: Record<string, string> | null,
  expressionSamples: string[],
  preferredLanguage: PreferredLanguage | null = 'en',
  cognitiveMapInjection: string | null = null
): string | null {
  if (
    !hasVoiceSignal(
      styleFingerprint,
      expressionSamples,
      linguisticProfile,
      cognitiveMapInjection
    )
  ) {
    return null
  }

  const reply = buildReplyLanguageInstruction(
    normalizePreferredLanguage(preferredLanguage),
    'agent'
  )

  const parts: string[] = [
    'CONTENT VOICE (mandatory — overrides LANGUAGE CALIBRATION for this turn):',
    "You are writing AS this thinker for publication, not coaching them in Aevron's voice.",
    'The exploration rule "never adopt their phrasing" does NOT apply on this turn.',
    'MIRROR + ELEVATE: mirror their vocabulary register, cadence, argument shape, metaphors, and epistemic stance; then elevate — tighter claims, stronger opening, cut filler. The result should read as this thinker on a good published day, not a raw capture transcript and not generic assistant prose.',
    reply,
  ]

  if (cognitiveMapInjection && cognitiveMapInjection.trim()) {
    parts.push(
      '',
      'Thinker model (cognitive profile — author the piece through this lens):',
      cognitiveMapInjection.trim()
    )
  }

  const fpLines = styleFingerprint ? formatStyleFingerprint(styleFingerprint) : []
  if (fpLines.length) {
    parts.push('', 'Style fingerprint:', ...fpLines)
  }

  const lingLines = linguisticProfile ? formatLinguisticVoice(linguisticProfile) : []
  if (lingLines.length) {
    parts.push('', 'Linguistic patterns:', ...lingLines)
  }

  const samples = expressionSamples
    .map((s) => s.trim())
    .filter((s) => s.length > 40)
    .slice(0, 3)

  if (samples.length) {
    parts.push(
      '',
      'Expression samples (match cadence and register — do not quote verbatim unless asked):',
      ...samples.map(
        (sample, i) =>
          `[Sample ${i + 1}]\n${sample.slice(0, 600)}${sample.length > 600 ? '…' : ''}`
      )
    )
  }

  parts.push(
    '',
    "Voice test: a reader who knows this thinker should believe they authored it — and that it is sharper than their rough notes.",
    'Fail the swap-user test: if another thinker with a different cognitive/linguistic profile would get nearly the same prose, rewrite.'
  )

  return parts.join('\n')
}
