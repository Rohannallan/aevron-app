import type { CapabilityContext, CapabilityModuleResult } from '../types'

export function runResearchCapability(ctx: CapabilityContext): CapabilityModuleResult {
  const promptBlock = [
    'CAPABILITY MODULE — research_methods (peer to finance)',
    'DESIGN-VALIDITY CHECKLIST:',
    '  question clarity | design fits question | threats to validity | sample/power | measurement | confirmatory vs exploratory',
    'FORBIDDEN PRIMARY FRAME: willingness-to-pay, CAC, TAM, "market size" as research validation.',
    'CAUSAL LANGUAGE GATE: no "proves"/"causes" without design support; grade evidence strength.',
    'FALSIFIER: name the robustness check or design tweak that most threatens the claim.',
    `Agent ${ctx.pipelineAgent}: research-native criteria — novelty, method, contribution, fundability — not startup theatre.`,
  ].join('\n')

  return {
    moduleId: 'research_methods',
    promptBlock,
    artifacts: { research_gates: true },
  }
}
