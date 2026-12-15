import type { CapabilityContext, CapabilityModuleResult } from '../types'

/**
 * Shared quality gates — every agent, every domain.
 * Addresses Tesla-class failures that are not finance-specific:
 * mixed evidence voice, premature adjudication, ungrounded confidence, one-sided measure-next.
 */
export function runSharedCapability(ctx: CapabilityContext): CapabilityModuleResult {
  const promptBlock = [
    'CAPABILITY MODULE — shared (mandatory)',
    'Evidence categories: when asserting empirics, label as one of:',
    '  company_disclosure | management_claim | third_party_reporting | analyst_estimate | aevron_inference | speculative_scenario',
    'Do not present speculation or media rumor in the same voice as verified disclosure.',
    'Steelmanning: before high-confidence conclusions, state the strongest opposing case in 1–3 sentences.',
    'Confidence basis: cite why (source quality, tier coverage, assumption sensitivity) — never vibes-only "high confidence".',
    'Contradiction protocol: (1) detect incompatibility under a shared definition, (2) clarify definitions/timeframe/scope, (3) only then adjudicate. Do not pick a winner in the detect step.',
    'Dual-track Measure-next when relevant:',
    '  Track A — present-tense object metrics for the live domain',
    '  Track B — future/narrative bets only if the thesis depends on them',
    'Delta / thread continuity: if prior agent outputs exist on this thread, lead with what is NEW, CHANGED, CONTRADICTED, or STRENGTHENED — do not re-essay established facts.',
    'Arithmetic: any computed number (percentage change, growth, ratio, compound, unit conversion, date math) must go through the calculate tool — never inline.',
    `Pipeline agent this turn: ${ctx.pipelineAgent}. Obey these gates in your role's output shape.`,
  ].join('\n')

  return {
    moduleId: 'shared',
    promptBlock,
    artifacts: { shared_gates: true },
  }
}
