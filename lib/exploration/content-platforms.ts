import type { SessionMessage } from '@/app/agents/explorer-types'
import {
  isLongFormDeliverableTurn,
  isLongFormRevisionRequest,
} from '@/app/agents/explorer-input-calibration'

export type ContentPlatform =
  | 'reddit'
  | 'linkedin'
  | 'twitter'
  | 'threads'
  | 'instagram'
  | 'tiktok'
  | 'youtube'
  | 'substack'
  | 'email'
  | 'blog'
  | 'hackernews'
  | 'facebook'
  | 'spreadsheet'
  | 'speech'
  | 'generic'

/** Platforms users can pick when reformatting a deliverable. */
export type ReformatPlatform = Exclude<ContentPlatform, 'generic'>

export const REFORMAT_PLATFORMS: ReadonlyArray<{
  id: ReformatPlatform
  label: string
}> = [
  { id: 'linkedin', label: 'LinkedIn' },
  { id: 'twitter', label: 'X / Twitter' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'reddit', label: 'Reddit' },
  { id: 'threads', label: 'Threads' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'substack', label: 'Substack' },
  { id: 'blog', label: 'Blog / article' },
  { id: 'email', label: 'Email' },
  { id: 'hackernews', label: 'Hacker News' },
  { id: 'spreadsheet', label: 'Spreadsheet' },
  { id: 'speech', label: 'Speech / script' },
]

export function getContentPlatformLabel(platform: ContentPlatform): string {
  const match = REFORMAT_PLATFORMS.find((entry) => entry.id === platform)
  if (match) return match.label
  return platform === 'generic' ? 'General' : platform
}

const REFORMAT_PROMPT_RE =
  /\bReformat the (post above|SOURCE below) for\b/i

export function buildReformatPrompt(platform: ReformatPlatform, source?: string): string {
  const label = getContentPlatformLabel(platform)
  const body = source?.trim()
  if (!body) {
    return `Reformat the post above for ${label}. Output only the paste-ready ${label} version.`
  }
  return `Reformat the SOURCE below for ${label}. Output only the paste-ready ${label} version.

SOURCE (the only allowed topic — do not replace this with education, continuity, or any other graph thesis):
"""
${body.slice(0, 6000)}
"""`
}

/** Platform menu (or the same sentence typed by the thinker). */
export function isPlatformReformatRequest(message: string): boolean {
  const text = message.trim()
  if (!text) return false
  return (
    REFORMAT_PROMPT_RE.test(text) ||
    /\breformat the (post|draft|piece|reply|conversation) above\b/i.test(text)
  )
}

const CONTINUE_PROMPT = /^continue from where you left off/i

/**
 * Text to retrieve / recall against on a platform convert — the live discussion,
 * not "Reformat the post above for LinkedIn" (which matches old LinkedIn captures).
 */
export function liveDiscussionRetrievalQuery(
  message: string,
  recentMessages: SessionMessage[] | undefined,
  fallback: string
): string {
  if (!isPlatformReformatRequest(message)) return message

  if (recentMessages?.length) {
    for (let i = recentMessages.length - 1; i >= 0; i--) {
      const entry = recentMessages[i]
      if (entry.role !== 'user') continue
      const text = entry.content.trim()
      if (!text) continue
      if (isPlatformReformatRequest(text) || CONTINUE_PROMPT.test(text)) continue
      if (text.split(/\s+/).filter(Boolean).length < 6) continue
      return text
    }
  }

  const trimmed = fallback.trim()
  return trimmed || message
}

/** Thinker's own session claims — never Aevron's reasoning path. */
export function collectLiveConvertSource(
  messages: Array<{ role: string; content: string }>,
  entryAngle?: string | null
): string {
  const parts: string[] = []
  for (const entry of messages) {
    if (entry.role !== 'user') continue
    const text = entry.content.trim()
    if (!text) continue
    if (isPlatformReformatRequest(text) || CONTINUE_PROMPT.test(text)) continue
    parts.push(text)
  }
  if (parts.length > 0) return parts.join('\n\n')
  return entryAngle?.trim() || ''
}

export const COPY_READY_ARTIFACT_INSTRUCTION = `COPY-READY ARTIFACT (mandatory):
- Your entire visible reply IS the pasteable artifact. Nothing before it, nothing after it.
- No preamble ("Here's your post:", "Below is…"), no postscript, no meta about copying, exporting, or next steps.
- No horizontal rules (---), decorative separators, or Aevron/system language.
- No section scaffolding labels ("Title:", "Hook:", "Body:") unless the destination platform natively uses them in the pasted text.
- Write in the native paste format for the target platform — plain text where the app expects plain text; markdown only where the platform accepts it on paste.
- If the artifact is tabular data for Excel/Sheets, output a markdown table or tab-separated rows only — no prose wrapper.`

const PLATFORM_PATTERNS: Array<{ platform: ContentPlatform; pattern: RegExp }> = [
  { platform: 'reddit', pattern: /\b(reddit|subreddit|r\/\w+)\b/i },
  { platform: 'linkedin', pattern: /\blinkedin\b/i },
  { platform: 'twitter', pattern: /\b(twitter|x\.com|\btweet\b|x thread)\b/i },
  { platform: 'threads', pattern: /\bthreads(?:\s+post|\s+caption)?\b/i },
  { platform: 'instagram', pattern: /\b(instagram|insta|ig caption|reels?\s+caption)\b/i },
  { platform: 'tiktok', pattern: /\b(tiktok|tik\s*tok)\b/i },
  { platform: 'youtube', pattern: /\b(youtube|yt\s+(?:short|video|script|description))\b/i },
  { platform: 'substack', pattern: /\b(substack|newsletter)\b/i },
  { platform: 'email', pattern: /\b(email|cold outreach|mailing list|newsletter email)\b/i },
  { platform: 'hackernews', pattern: /\b(hacker\s*news|hn\s+post|ycombinator)\b/i },
  { platform: 'facebook', pattern: /\bfacebook\b/i },
  { platform: 'spreadsheet', pattern: /\b(excel|google\s+sheets|spreadsheet|csv|tsv|tab[- ]separated)\b/i },
  { platform: 'speech', pattern: /\b(speech|keynote|talk track|presentation script|demo script)\b/i },
  { platform: 'blog', pattern: /\b(blog\s+post|medium\s+post|article|essay|long[- ]form)\b/i },
]

export function detectContentPlatform(message: string): ContentPlatform | null {
  const text = message.trim()
  if (!text) return null

  for (const { platform, pattern } of PLATFORM_PATTERNS) {
    if (pattern.test(text)) return platform
  }

  return null
}

export function isContentCreationTurn(
  message: string,
  recentMessages?: SessionMessage[]
): boolean {
  return (
    isLongFormDeliverableTurn(message, recentMessages) ||
    detectContentPlatform(message) != null
  )
}

function platformPlaybook(platform: ContentPlatform): string {
  switch (platform) {
    case 'reddit':
      return `PLATFORM: Reddit
What works: specific lived detail, honest uncertainty, community-native tone, value-first (no brand brochure), short paragraphs, concrete numbers/examples, inviting discussion without engagement bait.
What fails: corporate voice, hashtag stacks, "I'm excited to announce", link-dropping without context, thought-leadership cadence, talking down to the subreddit.
Format: paste-ready plain text; line breaks between beats; title separate only if they asked for title+body; light markdown ok if subreddit allows; no --- separators.`

    case 'linkedin':
      return `PLATFORM: LinkedIn
What works: strong first line (visible before "see more"), one clear thesis, whitespace between beats, credible specificity, personal stake, soft CTA or question at end, skimmable structure.
What fails: hashtag spam blocks, emoji bullets as filler, "Agree?", generic inspiration, essay walls without breaks, obvious AI transitions ("In today's fast-paced world"), invented founder bylines or follow-page closers.
Format: plain text with blank lines between paragraphs — no markdown headers or --- rules; paste as-is into LinkedIn composer.`

    case 'twitter':
      return `PLATFORM: X / Twitter
What works: sharp hook, one idea per post (or numbered thread with clear through-line), concrete nouns, punchy rhythm, thread posts that each stand alone.
What fails: LinkedIn cadence, long unbroken blocks, hashtag clusters, "1/12" without payoff, repeating the hook.
Format: single post OR numbered thread with blank lines between tweets; character-aware; no markdown headers.`

    case 'threads':
      return `PLATFORM: Threads
What works: conversational opener, short lines, opinion with texture, casual specificity, light humor when on-brand.
What fails: LinkedIn essay tone, heavy formatting, corporate announcements, hashtag walls.
Format: plain text, short paragraphs; paste directly into Threads.`

    case 'instagram':
      return `PLATFORM: Instagram
What works: hook in first line, story or visual cue, personality, saved-worthy takeaway, CTA in caption if requested.
What fails: wall of hashtags in body (keep minimal if any), link-in-bio sermon, generic motivational filler.
Format: caption text only unless they asked for carousel slide copy; line breaks for readability.`

    case 'tiktok':
      return `PLATFORM: TikTok
What works: hook in first 1–2 seconds (script), pattern interrupt, spoken rhythm, one payoff, on-screen text cues only if requested.
What fails: essay structure, formal transitions, unreadable dense blocks.
Format: spoken script with line breaks per beat; optional [on-screen: …] only if they asked.`

    case 'youtube':
      return `PLATFORM: YouTube
What works: retention hook, clear promise, pattern breaks, signposting, payoff delivery; description SEO only if requested.
What fails: blog post pasted as script, no opening tension, buried lede.
Format: script with line breaks OR description block — whichever they asked for; paste-ready.`

    case 'substack':
      return `PLATFORM: Substack / newsletter
What works: subject-line strength, personal voice, one arc per issue, scannable subheads only if Substack formatting supports them in paste; strong opening paragraph.
What fails: social-post tone for a long piece, thin content padded with meta, excessive bold/formatting noise.
Format: plain text with paragraph breaks; optional title on first line if standard for their newsletter.`

    case 'email':
      return `PLATFORM: Email
What works: subject + preview line when requested, one ask, recipient-specific relevance, short paragraphs, clear CTA.
What fails: newsletter length in cold email, multiple competing CTAs, generic "Hope this finds you well" openers unless on-brand.
Format: Subject: line only if requested; body plain text; signature only if they provided one to preserve.`

    case 'blog':
      return `PLATFORM: Blog / long-form article
What works: compelling lede, logical section flow, concrete examples, authorial voice, satisfying close.
What fails: social-post fragments, meta commentary about structure, placeholder headings.
Format: plain text or minimal markdown (# for title only if their CMS expects it); no --- separators.`

    case 'hackernews':
      return `PLATFORM: Hacker News
What works: technical precision, intellectual honesty, show-don't-tell, substantive comment or Show HN clarity, no marketing gloss.
What fails: startup hype, buzzwords, engagement bait, stealth promotion.
Format: terse plain text; title separate only if requested; comment-style directness.`

    case 'facebook':
      return `PLATFORM: Facebook
What works: conversational story, community tone, clear point early, readable paragraph breaks.
What fails: LinkedIn thought-leadership voice, hashtag spam, link-preview-only posts with no substance.
Format: plain text; paste-ready for Facebook composer.`

    case 'spreadsheet':
      return `PLATFORM: Excel / Google Sheets
What works: clean headers, consistent columns, TSV-friendly rows, no prose wrapper, numbers aligned by column semantics.
What fails: markdown prose around data, inconsistent delimiters, merged conceptual cells in plain export.
Format: markdown table OR tab-separated values ONLY — first row headers; user must paste directly into Excel/Sheets with no cleanup.`

    case 'speech':
      return `PLATFORM: Speech / keynote script
What works: spoken rhythm, signposts, pauses as line breaks, audience address, memorable cadence, clear arc.
What fails: essay tone, unreadable dense paragraphs, stage directions unless requested.
Format: line-broken script; paste-ready for teleprompter or doc.`

    default:
      return `PLATFORM: General publish-ready content
What works: clear hook, native tone for the stated audience, concrete specifics, complete arc, author's voice.
What fails: meta commentary, outline instead of finished piece, system/scaffold language.
Format: finished artifact only — paste-ready plain text unless they specified another format.`
  }
}

const DOMAIN_VOICE_INSTRUCTION = `DOMAIN VOICE (mandatory for this turn):
- Write from THIS thinker's perspective, in the professional register of THIS conversation's domain.
- Domain sets the role; the thinker is still the author. A marketing campaign is this thinker posting as a marketer — their campaign, their stake, first person. Stock analysis is this thinker posting as an analyst — their call, their reasoning. Product/systems work is this thinker as an operator in that domain.
- Do not write a generic industry post any marketer or analyst could have signed. Do not coach them, summarize them, or speak about them in the third person. The post is theirs.
- Do not write a biographical essay from the cognitive map, expression samples, or unrelated graph theses. Cadence follows how they actually argued it in this session and the platform playbook.`

const SOURCE_LOCK_INSTRUCTION = `SOURCE LOCK (mandatory — overrides GRAPH GROUNDING and swap-user for this turn):
- If the user message contains a SOURCE block, that block is the only allowed topic. Convert it. Nothing else.
- If there is no SOURCE block, use the thinker's own messages in this session. Never convert Aevron's reasoning path.
- Recurring beliefs, never-challenged cards, education, continuity, and other graph theses are forbidden unless they appear inside SOURCE.
- Changing the subject (for example: SOURCE is multitasking / five projects, output is education) is a failed response.
- Graph history and personalization material must not author a different thesis.`

export function buildAuthorNameInstruction(displayName: string | null | undefined): string {
  const name = displayName?.trim()
  if (name) {
    return `AUTHOR NAME (mandatory):
- The only name Aevron may use is this display name, exactly: ${name}
- Never invent, complete, guess, or substitute a surname, middle name, or title from graph samples, expression samples, or memory.
- Do not add "Founder", company taglines, or "follow the page" closers unless they asked for a signature this turn.
- If a byline is appropriate, use only that display name — nothing appended.`
  }
  return `AUTHOR NAME (mandatory):
- No Aevron display name is set. Do not include any personal name, surname, founder byline, or signature.
- Never invent a name from graph samples or expression samples.`
}

export type ContentCreationOptions = {
  /** Ignored for topic/authorship — domain of the live conversation wins. Kept for call-site compat. */
  contentVoiceInjection?: string | null
  displayName?: string | null
  sourceLocked?: boolean
}

export function buildContentCreationInstructions(
  platform: ContentPlatform,
  contentVoiceInjection?: string | null | ContentCreationOptions,
  options?: ContentCreationOptions
): string {
  const resolved: ContentCreationOptions =
    contentVoiceInjection && typeof contentVoiceInjection === 'object'
      ? contentVoiceInjection
      : { ...(options ?? {}), contentVoiceInjection: contentVoiceInjection ?? null }

  const parts = [
    'CONTENT CREATION (mandatory for this turn):',
    COPY_READY_ARTIFACT_INSTRUCTION,
    '',
    platformPlaybook(platform),
    '',
    DOMAIN_VOICE_INSTRUCTION,
  ]

  if (resolved.sourceLocked) {
    parts.push('', SOURCE_LOCK_INSTRUCTION)
  }

  parts.push('', buildAuthorNameInstruction(resolved.displayName))

  return parts.join('\n')
}

/** Resolve platform from current message, prior draft context, or generic fallback. */
export function resolveContentPlatform(
  message: string,
  recentMessages?: SessionMessage[]
): ContentPlatform {
  const detected = detectContentPlatform(message)
  if (detected) return detected

  if (recentMessages?.length) {
    for (let i = recentMessages.length - 1; i >= 0; i--) {
      const prior = detectContentPlatform(recentMessages[i].content)
      if (prior) return prior
    }
  }

  return 'generic'
}

export function shouldApplyContentCreationInstructions(
  message: string,
  recentMessages?: SessionMessage[]
): boolean {
  return (
    isLongFormDeliverableTurn(message, recentMessages) ||
    isLongFormRevisionRequest(message, recentMessages) ||
    detectContentPlatform(message) != null
  )
}
