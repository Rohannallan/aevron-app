import type { CapabilityContext, CapabilityModuleResult } from '../types'

export function runStartupSaasCapability(ctx: CapabilityContext): CapabilityModuleResult {
  const promptBlock = [
    'CAPABILITY MODULE — startup_saas (peer to finance)',
    'UNIT-ECON / PRODUCT CHECKLIST (use what fits the capture):',
    '  retention/churn | activation | CAC payback | LTV | burn/runway | expansion | willingness to pay',
    'GATE: Narrative TAM ≠ paid demand. State evidence type for any "validated" claim.',
    'GATE: Separate consumer-brand story from B2B/OS optionality — sequence, do not conflate.',
    'FALSIFIER: cheapest test that reverses the thesis (pilot, cohort, pop-up, paid commit).',
    `Agent ${ctx.pipelineAgent}: stage-calibrated founder/SaaS/marketing judgment; no framework dump without a call.`,
  ].join('\n')

  return {
    moduleId: 'startup_saas',
    promptBlock,
    artifacts: { startup_saas_gates: true },
  }
}
