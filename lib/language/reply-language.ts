/** Natural-language preference for captures, Explorer, agents, and voice. */

export const PREFERRED_LANGUAGE_VALUES = [
  'auto',
  'en',
  'hi',
  'hinglish',
  'es',
  'fr',
  'de',
  'pt',
  'ar',
  'zh',
  'ja',
  'ko',
  'other',
] as const

export type PreferredLanguage = (typeof PREFERRED_LANGUAGE_VALUES)[number]

export const PREFERRED_LANGUAGE_OPTIONS: { value: PreferredLanguage; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'auto', label: 'Auto — match whatever I write' },
  { value: 'hi', label: 'Hindi (हिन्दी)' },
  { value: 'hinglish', label: 'Hinglish' },
  { value: 'es', label: 'Spanish' },
  { value: 'fr', label: 'French' },
  { value: 'de', label: 'German' },
  { value: 'pt', label: 'Portuguese' },
  { value: 'ar', label: 'Arabic' },
  { value: 'zh', label: 'Chinese' },
  { value: 'ja', label: 'Japanese' },
  { value: 'ko', label: 'Korean' },
  { value: 'other', label: 'Other — follow my latest message' },
]

const PREFERRED_SET = new Set<string>(PREFERRED_LANGUAGE_VALUES)

export function normalizePreferredLanguage(raw: unknown): PreferredLanguage {
  if (typeof raw !== 'string') return 'en'
  const trimmed = raw.trim().toLowerCase()
  if (PREFERRED_SET.has(trimmed)) return trimmed as PreferredLanguage
  // Common aliases
  if (trimmed === 'hi-latn' || trimmed === 'hi_en' || trimmed === 'en-hi') return 'hinglish'
  if (trimmed === 'zh-cn' || trimmed === 'zh-tw' || trimmed === 'zh-hans' || trimmed === 'zh-hant') {
    return 'zh'
  }
  return 'en'
}

function languageLabel(preferred: PreferredLanguage): string {
  switch (preferred) {
    case 'en':
      return 'English'
    case 'hi':
      return 'Hindi (Devanagari)'
    case 'hinglish':
      return 'Hinglish (Hindi–English code-switching, typically Roman script)'
    case 'es':
      return 'Spanish'
    case 'fr':
      return 'French'
    case 'de':
      return 'German'
    case 'pt':
      return 'Portuguese'
    case 'ar':
      return 'Arabic'
    case 'zh':
      return 'Chinese'
    case 'ja':
      return 'Japanese'
    case 'ko':
      return 'Korean'
    case 'other':
      return 'the language of their latest message'
    default:
      return 'the language of their latest message'
  }
}

/**
 * Instructs models to reply in the thinker's preferred natural language.
 * Separate from style/register calibration (vocabulary sophistication).
 *
 * Explicit preferences (en, hi, hinglish, …) always win over the source idea's
 * language. Only `auto` / `other` follow the capture or latest message.
 */
export function buildReplyLanguageInstruction(
  preferred: PreferredLanguage = 'en',
  surface: 'exploration' | 'agent' = 'exploration'
): string {
  const normalized = normalizePreferredLanguage(preferred)
  const styleBoundary =
    'Natural language matching is separate from style calibration: elevate their thinking; never copy their phrasing or sentence patterns.'

  if (normalized === 'auto') {
    if (surface === 'agent') {
      return `REPLY LANGUAGE: Match the primary natural language of this thinker's idea content — including Hindi, Hinglish, code-switching, or any other language. Do not force English unless that is the idea's language. JSON field names stay in English; human-readable string values follow their language. ${styleBoundary}`
    }
    return `REPLY LANGUAGE: Match the natural language of the thinker's latest message — including Hindi, Hinglish, code-switching, or any other language they use. Do not translate into English unless they ask. If they mix languages (e.g. Hinglish), reply in the same mix. ${styleBoundary}`
  }

  if (normalized === 'other') {
    if (surface === 'agent') {
      return `REPLY LANGUAGE: Follow the language of the source idea for human-readable string values. JSON field names stay in English. ${styleBoundary}`
    }
    return `REPLY LANGUAGE: Follow the language of the thinker's latest message. If they mix languages (e.g. Hinglish), reply in the same mix. ${styleBoundary}`
  }

  const label = languageLabel(normalized)
  if (surface === 'agent') {
    return `REPLY LANGUAGE: Preferred language is ${label}. Write ALL human-readable output in ${label} — including analysis, angles, questions, theses, and explanations. Do NOT follow the source idea's language when it differs. Translate ideas from other languages into ${label} for output. JSON field names stay in English. ${styleBoundary}`
  }
  return `REPLY LANGUAGE: Preferred language is ${label}. Reply in ${label} for the whole turn. Do NOT switch to the thinker's message language unless they explicitly ask you to. If they write in another language, still reply in ${label} (you may quote short phrases). ${styleBoundary}`
}

/** Whisper `language` ISO-639-1 code, or null to let Whisper auto-detect. */
export function toWhisperLanguageCode(preferred: PreferredLanguage | null | undefined): string | null {
  const normalized = normalizePreferredLanguage(preferred)
  switch (normalized) {
    case 'en':
      return 'en'
    case 'hi':
    case 'hinglish':
      return 'hi'
    case 'es':
      return 'es'
    case 'fr':
      return 'fr'
    case 'de':
      return 'de'
    case 'pt':
      return 'pt'
    case 'ar':
      return 'ar'
    case 'zh':
      return 'zh'
    case 'ja':
      return 'ja'
    case 'ko':
      return 'ko'
    default:
      return null
  }
}
