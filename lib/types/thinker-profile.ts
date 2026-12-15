// Single source of truth for thinker profile types.
// Old writer-shaped fields kept for backwards compatibility during transition.

export type ThinkerPersona =
  | 'founder'
  | 'researcher'
  | 'marketer'
  | 'student'
  | 'designer'
  | 'strategist'
  | 'engineer'
  | 'educator'
  | 'other'

export type OutputType =
  | 'decisions'
  | 'written_pieces'
  | 'strategies'
  | 'research'
  | 'designs'
  | 'plans'
  | 'knowledge'
  | 'other'

export type ThinkingPhase =
  | 'exploring'
  | 'stress_testing'
  | 'executing'
  | 'reflecting'

export type ThinkingFormat = 'text' | 'visual' | 'quantitative' | 'mixed'

export type DepthPreference = 'surface' | 'medium' | 'deep'

export type EvidencePreference = 'data' | 'stories' | 'frameworks' | 'examples' | 'mixed'

export type FounderStage = 'idea' | 'pre-seed' | 'seed' | 'series-a' | 'growth'

export type FounderGoal =
  | 'validation'
  | 'product-market-fit'
  | 'fundraising'
  | 'growth'
  | 'profitability'

export type FounderConstraint = 'capital' | 'talent' | 'time' | 'market' | 'product'

export type AudienceLevel = 'adult' | 'youth'

// The complete thinker profile — new fields
export interface ThinkerProfile {
  // Identity
  persona: ThinkerPersona[] | null
  primary_domain: string | null
  /** Composition lens: whose expertise this account speaks as (e.g. football_coach). */
  domain_frame: string | null
  /** Composition lens: vocabulary/directness register. */
  audience_level: AudienceLevel | null
  output_type: OutputType[] | null
  thinking_phase: ThinkingPhase[] | null
  thinking_format: ThinkingFormat | null
  depth_preference: DepthPreference[] | null
  evidence_preference: EvidencePreference[] | null

  // Founder-specific
  founder_stage: FounderStage | null
  founder_primary_goal: FounderGoal | null
  founder_constraint: FounderConstraint | null

  // Cognitive intelligence (unchanged)
  cognitive_map: Record<string, unknown> | null
  linguistic_profile: Record<string, unknown> | null
  style_fingerprint: Record<string, string> | null

  // Writing samples kept as optional expression evidence for style fingerprinting.
  expression_samples: string[]
  fingerprint_status: string | null

  // Feedback system (unchanged)
  feedback_phase: string | null
  feedback_active: boolean
  development_feedback_yes_count: number
}

// Legacy writer profile fields — kept during transition
// These are read by old code paths that haven't been migrated yet
export interface LegacyWriterFields {
  research_depth: string | null
  evidence_type: string | null
  piece_length: string | null
  audience: string | null
  writing_goal: string | null
  topic_focus: string | null
  reader_description: string | null
  publishing_cadence: string | null
  writing_tone: string | null
  topic_domains: string[]
}

// Combined — what the database actually returns
export type UserProfile = ThinkerProfile & LegacyWriterFields

// Profile context block injected into agents
// This is what agents receive — never raw DB fields
export interface ThinkerProfileContext {
  persona: ThinkerPersona[] | null
  primary_domain: string | null
  domain_frame: string | null
  audience_level: AudienceLevel | null
  output_type: OutputType[] | null
  thinking_phase: ThinkingPhase[] | null
  depth_preference: DepthPreference[] | null
  evidence_preference: EvidencePreference[] | null
  founder_stage: FounderStage | null
  founder_primary_goal: FounderGoal | null
  founder_constraint: FounderConstraint | null
  style_fingerprint: Record<string, string> | null
}

/** Row shape from DB or explorer WriterProfile — enums may be plain strings or arrays */
export type ThinkerProfileSource = Partial<
  {
    persona: string | string[] | null
    primary_domain: string | null
    domain_frame: string | null
    audience_level: string | null
    output_type: string | string[] | null
    thinking_phase: string | string[] | null
    thinking_format: string | null
    depth_preference: string | string[] | null
    evidence_preference: string | string[] | null
    founder_stage: string | null
    founder_primary_goal: string | null
    founder_constraint: string | null
    style_fingerprint: Record<string, string> | null
  } & LegacyWriterFields & { writing_goal?: string | null }
>

// Build the agent-facing context block from a raw profile
// Falls back to legacy fields if new fields not yet set
export function buildThinkerProfileContext(
  profile: ThinkerProfileSource | Partial<UserProfile> | null | undefined
): ThinkerProfileContext {
  if (!profile) {
    return {
      persona: null,
      primary_domain: null,
      domain_frame: null,
      audience_level: null,
      output_type: null,
      thinking_phase: null,
      depth_preference: null,
      evidence_preference: null,
      founder_stage: null,
      founder_primary_goal: null,
      founder_constraint: null,
      style_fingerprint: null,
    }
  }

  const toArray = <T>(val: T[] | T | null | undefined): T[] | null => {
    if (val == null) return null
    if (Array.isArray(val)) return val.length > 0 ? val : null
    return [val]
  }

  const depth =
    toArray(profile.depth_preference as DepthPreference[] | DepthPreference | null) ??
    (profile.research_depth
      ? ([legacyDepthMap(profile.research_depth)].filter(Boolean) as DepthPreference[])
      : null)

  const evidence =
    toArray(profile.evidence_preference as EvidencePreference[] | EvidencePreference | null) ??
    (profile.evidence_type
      ? ([legacyEvidenceMap(profile.evidence_type)].filter(Boolean) as EvidencePreference[])
      : null)

  const outputType =
    toArray(profile.output_type as OutputType[] | OutputType | null) ??
    (profile.writing_goal
      ? ([legacyOutputTypeMap(profile.writing_goal)].filter(Boolean) as OutputType[])
      : null)

  const audienceRaw =
    typeof profile.audience_level === 'string' ? profile.audience_level.trim().toLowerCase() : ''
  const audience_level: AudienceLevel | null =
    audienceRaw === 'adult' || audienceRaw === 'youth' ? audienceRaw : null

  const domain_frame =
    typeof profile.domain_frame === 'string' && profile.domain_frame.trim()
      ? profile.domain_frame.trim()
      : null

  return {
    persona: toArray(profile.persona as ThinkerPersona[] | ThinkerPersona | null),
    primary_domain: profile.primary_domain ?? null,
    domain_frame,
    audience_level,
    output_type: outputType,
    thinking_phase: toArray(profile.thinking_phase as ThinkingPhase[] | ThinkingPhase | null),
    depth_preference: depth,
    evidence_preference: evidence,
    founder_stage: (profile.founder_stage as FounderStage | null | undefined) ?? null,
    founder_primary_goal:
      (profile.founder_primary_goal as FounderGoal | null | undefined) ?? null,
    founder_constraint:
      (profile.founder_constraint as FounderConstraint | null | undefined) ?? null,
    style_fingerprint:
      profile.style_fingerprint &&
      typeof profile.style_fingerprint === 'object' &&
      !Array.isArray(profile.style_fingerprint)
        ? (profile.style_fingerprint as Record<string, string>)
        : null,
  }
}

// Format the profile context for injection into agent prompts
export function formatThinkerProfileForAgent(ctx: ThinkerProfileContext): string {
  if (
    !ctx.persona?.length &&
    !ctx.primary_domain &&
    !ctx.domain_frame &&
    !ctx.output_type?.length &&
    !ctx.depth_preference?.length
  ) {
    return `THINKER PROFILE — Not yet set.
Infer the domain and purpose from the idea and its connections.
Adapt output accordingly — be concrete, specific to this exact idea, never generic.`
  }

  const parts: string[] = ['THINKER PROFILE — use this to calibrate every output:']

  if (ctx.persona?.length) parts.push(`- Who they are: ${ctx.persona.join(', ')}`)
  if (ctx.primary_domain) parts.push(`- Domain: ${ctx.primary_domain}`)
  // domain_frame / audience_level are authoritative in compositionLens — do not duplicate here
  if (ctx.output_type?.length) {
    parts.push(`- Working toward: ${ctx.output_type.map(formatOutputType).join(', ')}`)
  }
  if (ctx.thinking_phase?.length) {
    parts.push(`- Current phase: ${ctx.thinking_phase.map(formatThinkingPhase).join(', ')}`)
  }
  if (ctx.depth_preference?.length) {
    parts.push(`- Depth preference: ${ctx.depth_preference.map(formatDepth).join(', ')}`)
  }
  if (ctx.evidence_preference?.length) {
    parts.push(`- Thinking style: ${ctx.evidence_preference.map(formatEvidence).join(', ')}`)
  }

  const isFounder = ctx.persona?.includes('founder')
  if (isFounder) {
    if (ctx.founder_stage) parts.push(`- Startup stage: ${ctx.founder_stage}`)
    if (ctx.founder_primary_goal) parts.push(`- Primary goal: ${ctx.founder_primary_goal}`)
    if (ctx.founder_constraint) parts.push(`- Biggest constraint: ${ctx.founder_constraint}`)
  }

  if (ctx.style_fingerprint) {
    const fp = ctx.style_fingerprint
    const fpLines = [
      fp.tone ? `  tone: ${fp.tone}` : null,
      fp.sentence_length ? `  sentence length: ${fp.sentence_length}` : null,
      fp.argument_structure ? `  argument structure: ${fp.argument_structure}` : null,
      fp.vocabulary_level ? `  vocabulary: ${fp.vocabulary_level}` : null,
    ].filter(Boolean)
    if (fpLines.length) {
      parts.push('- Style fingerprint:')
      parts.push(...(fpLines as string[]))
    }
  }

  parts.push('Calibrate every output to this profile exactly.')
  return parts.join('\n')
}

// Legacy field mapping helpers
function legacyDepthMap(research_depth: string | null | undefined): DepthPreference | null {
  if (!research_depth) return null
  if (research_depth === 'comprehensive') return 'deep'
  if (research_depth === 'high_impact') return 'surface'
  return 'medium'
}

function legacyEvidenceMap(evidence_type: string | null | undefined): EvidencePreference | null {
  if (!evidence_type) return null
  if (evidence_type === 'data_statistics') return 'data'
  if (evidence_type === 'stories') return 'stories'
  if (evidence_type === 'philosophical') return 'frameworks'
  if (evidence_type === 'perspectives') return 'frameworks'
  return null
}

function legacyOutputTypeMap(writing_goal: string | null | undefined): OutputType | null {
  if (!writing_goal) return null
  if (writing_goal === 'newsletter' || writing_goal === 'longform' || writing_goal === 'threads') {
    return 'written_pieces'
  }
  return null
}

function formatOutputType(t: OutputType): string {
  const map: Record<OutputType, string> = {
    decisions: 'Decisions — needs output framed as specific calls to make',
    written_pieces: 'Written pieces — needs output framed for publishing',
    strategies: 'Strategies — needs output framed as actionable plans',
    research: 'Research — needs output framed for academic or analytical work',
    designs: 'Designs — needs output framed for spatial or visual production',
    plans: 'Plans — needs output framed as structured sequences of actions',
    knowledge: 'Knowledge — needs output framed for understanding and application',
    other: 'Other — infer from domain and idea content',
  }
  return map[t]
}

function formatThinkingPhase(p: ThinkingPhase): string {
  const map: Record<ThinkingPhase, string> = {
    exploring: 'Exploring — push thinking further, do not rush to execution',
    stress_testing: 'Stress testing — find the flaws, challenge the assumptions',
    executing: 'Executing — produce actionable output, skip the exploration',
    reflecting: 'Reflecting — surface patterns and evolution, not next actions',
  }
  return map[p]
}

function formatDepth(d: DepthPreference): string {
  const map: Record<DepthPreference, string> = {
    surface: 'Surface — concise, high-signal, no padding',
    medium: 'Medium — balanced depth and clarity',
    deep: 'Deep — thorough, multiple angles, do not cut corners',
  }
  return map[d]
}

function formatEvidence(e: EvidencePreference): string {
  const map: Record<EvidencePreference, string> = {
    data: 'Data-driven — ground everything in numbers and evidence',
    stories: 'Story-driven — make it human and concrete',
    frameworks: 'Framework-driven — engage with ideas at structural depth',
    examples: 'Example-driven — make abstract ideas specific and tangible',
    mixed: 'Mixed — balance evidence types to serve the idea',
  }
  return map[e]
}
