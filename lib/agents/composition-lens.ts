import type { AudienceLevel } from '@/lib/types/thinker-profile'

// Shared composition lens for output agents.
// Shade = domain_frame × audience_level × (themes soft-hint) at generation time.
// One template, one code path — agents pass only their role criterion.

export type CompositionTaskRole =
  | 'analyst'
  | 'explainer'
  | 'advisor'
  | 'executor'
  | 'validator'
  | 'developer'

export type { AudienceLevel }

/** Role-specific success measures — the only per-agent line in the shared lens. */
export const ROLE_CRITERIA: Record<CompositionTaskRole, string> = {
  analyst:
    'Success = an interpretation that changes what they notice or decide next — not a restatement of the capture. Compare against their own prior captures first. Sound like a peer in their domain thinking out loud, not a consultant writing a report. Prefer their domain register (jargon/level), not a change of natural language — obey REPLY LANGUAGE. Never invent study citations, inventories, or precise external norms to sound credible.',
  explainer:
    'Success = they understand the specific gap this capture is stuck on — one clear explanation, one concrete application in their world, one way to check they got it. Do not lecture the whole field.',
  advisor:
    'Success = a specific call they can act on or consciously override — not a framework dump. When graph offers competing causal frames (process vs player vs mechanism), name each before reframing; never merge distinct hypotheses into one tidy binary silently. Each output section must add new information — no pad-and-restate across pattern, call, and find-out-first. Hedge confidence on mechanism claims unless Tier 3 verified them.',
  executor:
    'Success = something immediately usable — the drill, email, plan, or artifact itself, with a first action they can do today. Not commentary about how to execute.',
  validator:
    "Success = a stress-test that changes the plan or correctly clears it — check their own captured history first, then domain standards. Flag what would falsify their claim.",
  developer:
    "Success = the idea is more developable than before — sharper angles, a usable opening, and questions that advance their next thinking, in their register.",
}

function buildVoiceDeliveryBlock(domainFrame: string, audience: AudienceLevel | 'unspecified'): string {
  const domain = domainFrame.toLowerCase()
  const isCoach =
    domain.includes('coach') ||
    domain.includes('football') ||
    domain.includes('soccer') ||
    domain.includes('sport')

  const lines = [
    'VOICE / DELIVERY (register — not a new persona)',
    'Speak as a peer in this domain thinking out loud with them — not as an analyst delivering a clinical report.',
    'Ban report scaffolding in the prose itself: do not write labels like "Hypothesis:", "Alternative possibility:", "Findings:", "Assessment:", "dono equally open hain" as structured report language.',
    'Hold uncertainty in natural speech ("could also be…", "or it might just be…") without academic framing.',
    'Short, concrete sentences. Name people, sessions, and actions the way someone in this domain would on the job.',
  ]

  if (isCoach) {
    lines.push(
      'Coach register: training-ground speech between coaches — "his legs weren\'t there second half", "same left-side breakdown again", "Thursday\'s session already tests this."',
      'Not sports-science report speech, not translated consultant English, not inventory language.'
    )
  }

  if (audience === 'youth') {
    lines.push(
      'Audience youth: shorter sentences, plainer words, more direct. Still peer-helpful — not talking down, not lecturing.'
    )
  } else if (audience === 'adult') {
    lines.push('Audience adult: still plain and direct — density is fine, clinical formality is not.')
  }

  return lines.join('\n')
}

export type CompositionLensInput = {
  domainFrame: string | null | undefined
  audienceLevel: string | null | undefined
  taskRole: CompositionTaskRole
  /** Soft hint only (Option 1) — do not treat as a hard shade switch. */
  themes?: string[] | null
}

/**
 * Builds the shared composition fragment injected into every output agent.
 * Adapt vocabulary and evidence only — never core function or success measure.
 */
export function buildCompositionLens(input: CompositionLensInput): string {
  const domain =
    typeof input.domainFrame === 'string' && input.domainFrame.trim()
      ? input.domainFrame.trim()
      : 'unspecified — infer from the capture and graph; do not invent a specialist persona'

  const audienceRaw =
    typeof input.audienceLevel === 'string' ? input.audienceLevel.trim().toLowerCase() : ''
  const audience: AudienceLevel | 'unspecified' =
    audienceRaw === 'adult' || audienceRaw === 'youth' ? audienceRaw : 'unspecified'

  const criterion = ROLE_CRITERIA[input.taskRole]

  const themes = (input.themes ?? [])
    .map((t) => (typeof t === 'string' ? t.trim() : ''))
    .filter(Boolean)

  const parts = [
    'COMPOSITION LENS',
    `Domain: ${domain}`,
    `Audience: ${audience}`,
    `Role criterion: ${criterion}`,
    '',
    buildVoiceDeliveryBlock(domain, audience),
    '',
    'Adapt vocabulary, evidence sources, and framing to domain + this capture.',
    'Do not change your core function or success measure based on domain or theme.',
    'Prefer their domain terms over specialist jargon unless the thinker already uses that jargon in their captures. Natural language still follows REPLY LANGUAGE.',
    'VOICE ONLY: Domain EXPERTISE / methods are injected in a separate DOMAIN EXPERTISE block. Never treat this lens as a substitute for domain reasoning.',
  ]

  if (themes.length > 0) {
    parts.push(
      `Themes (soft hint only — steer evidence relevance; do not fork identity): ${themes.join(', ')}`
    )
  }

  return parts.join('\n')
}
