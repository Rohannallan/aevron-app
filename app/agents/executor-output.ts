/**
 * Client-safe executor types + pure artifact helpers.
 * Never import the full executor agent module from client components —
 * it pulls pdf-parse via tier3 finance search.
 */

export type ArtifactType =
  | 'gtm_outreach_sequence'
  | 'pitch_narrative'
  | 'campaign_brief'
  | 'product_roadmap'
  | 'hiring_brief'
  | 'research_plan'
  | 'study_plan'
  | 'generic_execution_plan'

export interface GTMArtifact {
  artifact_type: 'gtm_outreach_sequence'

  leverage_point: {
    label: string
    what_it_is: string
    strong_example: string
    weak_example: string
    quality_bar: string
    how_to_generate: string
  }

  channel: {
    status: 'validated' | 'unvalidated'
    primary_channel: string
    audience_channel_fit: string
    alternatives: Array<{ channel: string; fit: string }>
    validation_test: string
  }

  quality_throughput: {
    craft_approach: string
    time_budget: string
    scale_ceiling: string
    when_to_shift: string
    scale_path: string
  }

  minimum_sequence: Array<{
    step: number
    label: string
    action: string
    message_template?: string
  }>

  success_signal: {
    metric: string
    validation_floor: string
    ambitious_target: string
    timeframe: string
  }

  first_action: string
  graph_grounding: string
  external_grounding: string
}

export type NonGtmArtifactType = Exclude<ArtifactType, 'gtm_outreach_sequence'>

export interface GenericExecutionPlan {
  artifact_type: NonGtmArtifactType

  fast_track?: string | null
  objective: string
  context: string

  phases: Array<{
    phase: number
    label: string
    duration: string
    actions: Array<{
      action: string
      why: string
      output: string
    }>
    success_criteria: string
  }>

  primary_risk: string
  risk_mitigation: string
  first_action: string

  graph_grounding: string
  external_grounding: string
}

export interface PitchNarrativeArtifact {
  artifact_type: 'pitch_narrative'
  elevator_pitch: string
  problem: {
    statement: string
    who_feels_it: string
    why_now: string
    evidence: string
  }
  solution: {
    what_it_does: string
    key_insight: string
    differentiation: string
  }
  traction: {
    strongest_signal: string
    metric: string
    context: string
  }
  ask: {
    what: string
    amount: string | null
    use_of_funds: string
    milestone: string
  }
  narrative_arc: string
  first_action: string
  graph_grounding: string
  external_grounding: string
}

export interface CampaignBriefArtifact {
  artifact_type: 'campaign_brief'
  objective: {
    goal: string
    metric: string
    target: string
    timeframe: string
  }
  audience: {
    primary: string
    insight: string
    where_to_reach: string
    message_that_moves_them: string
  }
  core_message: {
    headline: string
    proof_point: string
    call_to_action: string
  }
  channels: Array<{
    channel: string
    why: string
    format: string
    budget_allocation: string
  }>
  creative_brief: {
    tone: string
    what_to_avoid: string
    reference_point: string
  }
  success_metrics: Array<{
    metric: string
    baseline: string
    target: string
  }>
  first_action: string
  graph_grounding: string
  external_grounding: string
}

export interface ProductRoadmapArtifact {
  artifact_type: 'product_roadmap'
  north_star: {
    outcome: string
    metric: string
    current_baseline: string
    target: string
  }
  now: {
    label: string
    duration: string
    focus: string
    features: Array<{
      feature: string
      why_now: string
      success_signal: string
    }>
    gate: string
  }
  next: {
    label: string
    duration: string
    focus: string
    features: Array<{
      feature: string
      depends_on: string
      success_signal: string
    }>
    gate: string
  }
  later: {
    label: string
    items: string[]
    unlock_condition: string
  }
  sequencing_rationale: string
  biggest_sequencing_risk: string
  first_action: string
  graph_grounding: string
  external_grounding: string
}

export interface HiringBriefArtifact {
  artifact_type: 'hiring_brief'
  role: {
    title: string
    why_now: string
    reports_to: string
    scope: string
  }
  success_profile: {
    what_great_looks_like: string
    must_haves: string[]
    nice_to_haves: string[]
    red_flags: string[]
  }
  sourcing: {
    where_to_find_them: string
    referral_ask: string
    outreach_hook: string
  }
  evaluation: {
    screen: string
    work_sample: string
    final_signal: string
  }
  compensation: {
    range: string
    equity: string | null
    rationale: string
  }
  first_action: string
  graph_grounding: string
  external_grounding: string
}

export type ExecutorArtifact =
  | GTMArtifact
  | GenericExecutionPlan
  | PitchNarrativeArtifact
  | CampaignBriefArtifact
  | ProductRoadmapArtifact
  | HiringBriefArtifact

export interface ExecutorOutput {
  artifact_type: ArtifactType
  artifact: ExecutorArtifact
  graph_references: string[]
  external_sources_used: boolean
  tiers_used?: number[]
  evidence_basis?: string
}

export function normalizeGTMArtifact(raw: unknown): GTMArtifact | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  if (obj.leverage_point && obj.minimum_sequence && obj.success_signal) {
    const base = obj as unknown as GTMArtifact
    return {
      ...base,
      channel: base.channel?.primary_channel ? base.channel : parseChannel(obj),
      quality_throughput: base.quality_throughput?.craft_approach
        ? base.quality_throughput
        : parseQualityThroughput(obj),
      success_signal: {
        ...base.success_signal,
        validation_floor:
          base.success_signal.validation_floor ??
          (base.success_signal as { working_looks_like?: string }).working_looks_like ??
          '',
        ambitious_target: base.success_signal.ambitious_target ?? '',
      },
    }
  }
  return parseGTMArtifact('legacy', JSON.stringify(obj))
}

// ---------------------------------------------------------------------------
// Output parsing
// ---------------------------------------------------------------------------

function parseLeveragePoint(raw: Record<string, unknown>): GTMArtifact['leverage_point'] | null {
  const lp = (raw.leverage_point ?? raw.insight_hook) as Record<string, unknown> | undefined
  if (!lp) return null
  const whatItIs = String(lp.what_it_is ?? '').trim()
  const strongExample = String(lp.strong_example ?? '').trim()
  if (!whatItIs || !strongExample) return null
  return {
    label: String(lp.label ?? 'Insight hook'),
    what_it_is: whatItIs,
    strong_example: strongExample,
    weak_example: String(lp.weak_example ?? ''),
    quality_bar: String(lp.quality_bar ?? lp.what_it_is ?? ''),
    how_to_generate: String(lp.how_to_generate ?? ''),
  }
}

function parseMinimumSequence(raw: Record<string, unknown>): GTMArtifact['minimum_sequence'] | null {
  const seq = (raw.minimum_sequence ?? raw.outreach_sequence) as unknown[] | undefined
  if (!seq?.length) return null
  const steps = seq.map((step) => {
    const s = step as Record<string, unknown>
    const messageTemplate = s.message_template ? String(s.message_template) : undefined
    const action =
      String(s.action ?? '').trim() ||
      [s.goal, s.channel, s.timing].filter(Boolean).map(String).join(' — ')
    return {
      step: Number(s.step ?? 0),
      label: String(s.label ?? ''),
      action,
      ...(messageTemplate ? { message_template: messageTemplate } : {}),
    }
  })
  return steps.length >= 4 ? steps.slice(0, 4) : steps.length >= 3 ? steps.slice(0, 3) : steps.length > 0 ? steps : null
}

function parseChannel(raw: Record<string, unknown>): GTMArtifact['channel'] {
  const c = raw.channel as Record<string, unknown> | undefined
  if (c) {
    const alternatives = (c.alternatives as unknown[] | undefined) ?? []
    return {
      status: c.status === 'validated' ? 'validated' : 'unvalidated',
      primary_channel: String(c.primary_channel ?? ''),
      audience_channel_fit: String(c.audience_channel_fit ?? ''),
      alternatives: alternatives.map((alt) => {
        const a = alt as Record<string, unknown>
        return {
          channel: String(a.channel ?? ''),
          fit: String(a.fit ?? ''),
        }
      }),
      validation_test: String(c.validation_test ?? ''),
    }
  }

  const seq = (raw.minimum_sequence ?? raw.outreach_sequence) as unknown[] | undefined
  const sendStep = seq?.find((s) => {
    const step = s as Record<string, unknown>
    return step.message_template || String(step.label ?? '').toLowerCase().includes('send')
  }) as Record<string, unknown> | undefined

  return {
    status: 'unvalidated',
    primary_channel: String(sendStep?.channel ?? 'Not specified — validate before scaling'),
    audience_channel_fit: 'Channel fit not assessed in this artifact — run validation before optimizing copy.',
    alternatives: [],
    validation_test: 'Send 3 low-effort probes on your top 2 candidate channels; compare response within 48 hours before committing.',
  }
}

function parseQualityThroughput(raw: Record<string, unknown>): GTMArtifact['quality_throughput'] {
  const qt = raw.quality_throughput as Record<string, unknown> | undefined
  if (qt) {
    return {
      craft_approach: String(qt.craft_approach ?? ''),
      time_budget: String(qt.time_budget ?? ''),
      scale_ceiling: String(qt.scale_ceiling ?? ''),
      when_to_shift: String(qt.when_to_shift ?? ''),
      scale_path: String(qt.scale_path ?? ''),
    }
  }

  return {
    craft_approach: 'High-craft validation batch — personalize each hook before sending.',
    time_budget: 'Cap validation batch at 5–10 targets; budget ~10–15 minutes per target.',
    scale_ceiling: 'Handcrafted outreach above ~10/week becomes unsustainable for a solo founder.',
    when_to_shift: 'Shift when validation floor is hit twice, or when weekly volume exceeds 10.',
    scale_path: 'Reduce personalization tier, batch hook generation, or move to a higher-throughput channel.',
  }
}

function parseSuccessSignal(raw: Record<string, unknown>): GTMArtifact['success_signal'] | null {
  const signal = raw.success_signal as Record<string, unknown> | undefined
  if (signal) {
    const metric = String(signal.metric ?? '').trim()
    if (!metric) return null
    const validationFloor =
      String(signal.validation_floor ?? signal.working_looks_like ?? '').trim()
    return {
      metric,
      validation_floor: validationFloor,
      ambitious_target: String(signal.ambitious_target ?? '').trim(),
      timeframe: String(signal.timeframe ?? '2 weeks'),
    }
  }
  const metrics = raw.success_metrics as unknown[] | undefined
  if (metrics?.length) {
    const m = metrics[0] as Record<string, unknown>
    const metric = String(m.metric ?? '').trim()
    if (!metric) return null
    return {
      metric,
      validation_floor: String(m.good_signal ?? ''),
      ambitious_target: '',
      timeframe: String(m.timeframe ?? '2 weeks'),
    }
  }
  return null
}

function parseGTMArtifact(ideaId: string, text: string): GTMArtifact | null {
  const clean = text.replace(/```json\n?|\n?```/g, '').trim()
  let parsed: unknown
  try {
    parsed = JSON.parse(clean)
  } catch {
    console.error('[executor] failed to parse GTM JSON for idea=%s. Raw:\n', ideaId, text)
    return null
  }

  const raw = parsed as Record<string, unknown>

  if (raw.artifact_type !== 'gtm_outreach_sequence') {
    console.error('[executor] wrong artifact_type in GTM response for idea=%s', ideaId)
    return null
  }

  const leveragePoint = parseLeveragePoint(raw)
  const minimumSequence = parseMinimumSequence(raw)
  const successSignal = parseSuccessSignal(raw)
  const channel = parseChannel(raw)
  const qualityThroughput = parseQualityThroughput(raw)
  const firstAction = String(raw.first_action ?? '').trim()

  if (!leveragePoint || !minimumSequence?.length || !successSignal || !firstAction) {
    console.error('[executor] missing required GTM fields for idea=%s', ideaId)
    return null
  }

  return {
    artifact_type: 'gtm_outreach_sequence',
    leverage_point: leveragePoint,
    channel,
    quality_throughput: qualityThroughput,
    minimum_sequence: minimumSequence,
    success_signal: successSignal,
    first_action: firstAction,
    graph_grounding: String(raw.graph_grounding ?? ''),
    external_grounding: String(raw.external_grounding ?? ''),
  }
}


export function artifactToMarkdown(output: ExecutorOutput): string {
  const artifact = output.artifact

  if (artifact.artifact_type === 'gtm_outreach_sequence') {
    const a = artifact as GTMArtifact
    const lines: string[] = [
      '# GTM Outreach Sequence',
      '',
      '## Channel',
      `**Status:** ${a.channel.status}`,
      `**Primary channel:** ${a.channel.primary_channel}`,
      '',
      a.channel.audience_channel_fit,
      '',
      '**Validation test:**',
      a.channel.validation_test,
      '',
    ]

    if (a.channel.alternatives.length > 0) {
      lines.push('**Alternatives:**')
      for (const alt of a.channel.alternatives) {
        lines.push(`- ${alt.channel}: ${alt.fit}`)
      }
      lines.push('')
    }

    lines.push(
      `## ${a.leverage_point.label}`,
      a.leverage_point.what_it_is,
      '',
      '**Strong example:**',
      `> ${a.leverage_point.strong_example}`,
      '',
      '**Weak example (avoid this):**',
      `> ${a.leverage_point.weak_example}`,
      '',
      '**Quality bar:**',
      a.leverage_point.quality_bar,
      '',
      '**How to generate it:**',
      a.leverage_point.how_to_generate,
      '',
      '## Quality vs Throughput',
      `**Craft approach:** ${a.quality_throughput.craft_approach}`,
      `**Time budget:** ${a.quality_throughput.time_budget}`,
      `**Scale ceiling:** ${a.quality_throughput.scale_ceiling}`,
      `**When to shift:** ${a.quality_throughput.when_to_shift}`,
      `**Scale path:** ${a.quality_throughput.scale_path}`,
      '',
      '## Minimum Viable Sequence',
    )

    for (const step of a.minimum_sequence) {
      lines.push(`### Step ${step.step} — ${step.label}`)
      lines.push(step.action)
      if (step.message_template) {
        lines.push('')
        lines.push('**Message:**')
        lines.push('```')
        lines.push(step.message_template)
        lines.push('```')
      }
      lines.push('')
    }

    lines.push('## Success Signal')
    lines.push(`**${a.success_signal.metric}** (${a.success_signal.timeframe})`)
    lines.push(`Validation floor: ${a.success_signal.validation_floor}`)
    if (a.success_signal.ambitious_target) {
      lines.push(`Ambitious target: ${a.success_signal.ambitious_target}`)
    }
    lines.push('')
    lines.push('## First Action — Do This Today')
    lines.push(a.first_action)
    lines.push('')
    lines.push('---')
    lines.push(`*Grounded in your thinking: ${a.graph_grounding}*`)

    return lines.join('\n')
  }

  if (artifact.artifact_type === 'pitch_narrative') {
    const a = artifact as PitchNarrativeArtifact
    return [
      '# Pitch Narrative',
      '',
      a.elevator_pitch,
      '',
      '## Problem',
      `**Statement:** ${a.problem.statement}`,
      `**Who feels it:** ${a.problem.who_feels_it}`,
      `**Why now:** ${a.problem.why_now}`,
      `**Evidence:** ${a.problem.evidence}`,
      '',
      '## Solution',
      `**What it does:** ${a.solution.what_it_does}`,
      `**Key insight:** ${a.solution.key_insight}`,
      `**Differentiation:** ${a.solution.differentiation}`,
      '',
      '## Traction',
      `**Strongest signal:** ${a.traction.strongest_signal}`,
      `**Metric:** ${a.traction.metric}`,
      `**Context:** ${a.traction.context}`,
      '',
      '## Ask',
      `**What:** ${a.ask.what}`,
      ...(a.ask.amount ? [`**Amount:** ${a.ask.amount}`] : []),
      `**Use of funds:** ${a.ask.use_of_funds}`,
      `**Milestone:** ${a.ask.milestone}`,
      '',
      '## Narrative Arc',
      `> ${a.narrative_arc}`,
      '',
      '## First Action — Do This Today',
      a.first_action,
      '',
      '---',
      `*Grounded in your thinking: ${a.graph_grounding}*`,
    ].join('\n')
  }

  if (artifact.artifact_type === 'campaign_brief') {
    const a = artifact as CampaignBriefArtifact
    const lines: string[] = [
      '# Campaign Brief',
      '',
      '## Objective',
      `**Goal:** ${a.objective.goal}`,
      `**Metric:** ${a.objective.metric}`,
      `**Target:** ${a.objective.target}`,
      `**Timeframe:** ${a.objective.timeframe}`,
      '',
      '## Audience',
      `**Primary:** ${a.audience.primary}`,
      `**Insight:** ${a.audience.insight}`,
      `**Where to reach:** ${a.audience.where_to_reach}`,
      `**Message that moves them:** ${a.audience.message_that_moves_them}`,
      '',
      '## Core Message',
      `**Headline:** ${a.core_message.headline}`,
      `**Proof point:** ${a.core_message.proof_point}`,
      `**Call to action:** ${a.core_message.call_to_action}`,
      '',
      '## Channels',
    ]
    for (const ch of a.channels) {
      lines.push(`### ${ch.channel}`)
      lines.push(`**Why:** ${ch.why}`)
      lines.push(`**Format:** ${ch.format}`)
      lines.push(`**Budget:** ${ch.budget_allocation}`)
      lines.push('')
    }
    lines.push(
      '## Creative Brief',
      `**Tone:** ${a.creative_brief.tone}`,
      `**What to avoid:** ${a.creative_brief.what_to_avoid}`,
      `**Reference point:** ${a.creative_brief.reference_point}`,
      '',
      '## Success Metrics',
    )
    for (const m of a.success_metrics) {
      lines.push(`- ${m.metric}: baseline ${m.baseline} → target ${m.target}`)
    }
    lines.push(
      '',
      '## First Action — Do This Today',
      a.first_action,
      '',
      '---',
      `*Grounded in your thinking: ${a.graph_grounding}*`,
    )
    return lines.join('\n')
  }

  if (artifact.artifact_type === 'product_roadmap') {
    const a = artifact as ProductRoadmapArtifact
    const lines: string[] = [
      '# Product Roadmap',
      '',
      '## North Star',
      `**Outcome:** ${a.north_star.outcome}`,
      `**Metric:** ${a.north_star.metric}`,
      `**Baseline → Target:** ${a.north_star.current_baseline} → ${a.north_star.target}`,
      '',
      `## Now — ${a.now.label} (${a.now.duration})`,
      `**Focus:** ${a.now.focus}`,
      '',
    ]
    for (const f of a.now.features) {
      lines.push(`### ${f.feature}`)
      lines.push(`**Why now:** ${f.why_now}`)
      lines.push(`**Success signal:** ${f.success_signal}`)
      lines.push('')
    }
    lines.push(`**Gate:** ${a.now.gate}`, '')
    lines.push(`## Next — ${a.next.label} (${a.next.duration})`, `**Focus:** ${a.next.focus}`, '')
    for (const f of a.next.features) {
      lines.push(`### ${f.feature}`)
      lines.push(`**Depends on:** ${f.depends_on}`)
      lines.push(`**Success signal:** ${f.success_signal}`)
      lines.push('')
    }
    lines.push(
      `**Gate:** ${a.next.gate}`,
      '',
      `## Later — ${a.later.label}`,
      `**Unlock condition:** ${a.later.unlock_condition}`,
    )
    for (const item of a.later.items) {
      lines.push(`- ${item}`)
    }
    lines.push(
      '',
      '## Sequencing Rationale',
      a.sequencing_rationale,
      '',
      `**Biggest sequencing risk:** ${a.biggest_sequencing_risk}`,
      '',
      '## First Action — Do This Today',
      a.first_action,
      '',
      '---',
      `*Grounded in your thinking: ${a.graph_grounding}*`,
    )
    return lines.join('\n')
  }

  if (artifact.artifact_type === 'hiring_brief') {
    const a = artifact as HiringBriefArtifact
    const lines: string[] = [
      '# Hiring Brief',
      '',
      '## Role',
      `**Title:** ${a.role.title}`,
      `**Why now:** ${a.role.why_now}`,
      `**Reports to:** ${a.role.reports_to}`,
      `**Scope:** ${a.role.scope}`,
      '',
      '## Success Profile',
      `**What great looks like:** ${a.success_profile.what_great_looks_like}`,
      '',
      '**Must haves:**',
    ]
    for (const m of a.success_profile.must_haves) lines.push(`- ${m}`)
    lines.push('', '**Nice to haves:**')
    for (const m of a.success_profile.nice_to_haves) lines.push(`- ${m}`)
    lines.push('', '**Red flags:**')
    for (const m of a.success_profile.red_flags) lines.push(`- ${m}`)
    lines.push(
      '',
      '## Sourcing',
      `**Where to find them:** ${a.sourcing.where_to_find_them}`,
      `**Referral ask:** ${a.sourcing.referral_ask}`,
      `**Outreach hook:** ${a.sourcing.outreach_hook}`,
      '',
      '## Evaluation',
      `**Screen:** ${a.evaluation.screen}`,
      `**Work sample:** ${a.evaluation.work_sample}`,
      `**Final signal:** ${a.evaluation.final_signal}`,
      '',
      '## Compensation',
      `**Range:** ${a.compensation.range}`,
      ...(a.compensation.equity ? [`**Equity:** ${a.compensation.equity}`] : []),
      `**Rationale:** ${a.compensation.rationale}`,
      '',
      '## First Action — Do This Today',
      a.first_action,
      '',
      '---',
      `*Grounded in your thinking: ${a.graph_grounding}*`,
    )
    return lines.join('\n')
  }

  const a = artifact as GenericExecutionPlan
  const lines: string[] = [
    '# Execution Plan',
    '',
    `**Objective:** ${a.objective}`,
    '',
    `**Context:** ${a.context}`,
    '',
  ]

  if (a.fast_track) {
    lines.push('## Fast Track — 20 minutes')
    lines.push(a.fast_track)
    lines.push('')
  }

  for (const phase of a.phases) {
    lines.push(`## Phase ${phase.phase} — ${phase.label} (${phase.duration})`)
    lines.push('')
    for (const action of phase.actions) {
      lines.push(`### ${action.action}`)
      lines.push(`**Why:** ${action.why}`)
      lines.push(`**Output:** ${action.output}`)
      lines.push('')
    }
    lines.push(`**Done when:** ${phase.success_criteria}`)
    lines.push('')
  }

  lines.push(`**Primary risk:** ${a.primary_risk}`)
  lines.push(`**Mitigation:** ${a.risk_mitigation}`)
  lines.push('')
  lines.push('## First Action — Do This Today')
  lines.push(a.first_action)
  lines.push('')
  lines.push('---')
  lines.push(`*Grounded in your thinking: ${a.graph_grounding}*`)

  return lines.join('\n')
}
